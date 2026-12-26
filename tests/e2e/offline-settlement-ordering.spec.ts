import { test, expect } from '@playwright/test';

test('offline settlements wait for unresolved table orders while unrelated tables can settle', async ({ page, context }) => {
  test.setTimeout(120000);
  let orderMode: 'transient' | 'permanent' | 'success' = 'transient';
  let releaseHeld!: () => void;
  let orderStarted!: () => void;
  const held = new Promise<void>(resolve => { releaseHeld = resolve; });
  const started = new Promise<void>(resolve => { orderStarted = resolve; });
  const settlements: string[] = [];
  const submitted: any[] = [];
  await context.route('**/api/v1/auth/staff/me', route => route.fulfill({ json: { success: true, data: {
    id: 'owner-offline', name: 'Owner', email: 'owner@example.test', role: 'OWNER',
    restaurantId: 'restaurant-offline', setupCompleted: true,
  } } }));
  await context.route('**/api/v1/auth/customer/me', route => route.fulfill({ json: { success: false, data: null } }));
  await context.route('**/api/v1/auth/sse-ticket', route => route.fulfill({ status: 503, json: { success: false } }));
  await context.route('**/api/v1/menus/restaurant-offline/menu', route => route.fulfill({ json: { success: true, data: {
    categories: [{ id: 'cat', name: 'Meals', items: [{ id: 'item', name: 'Idli', price: 100, isAvailable: true, isVeg: true }] }],
  } } }));
  await context.route('**/api/v1/owner/branches', route => route.fulfill({ json: { success: true, data: [] } }));
  await context.route('**/api/v1/owner/tax', route => route.fulfill({ json: { success: true, data: {
    gstPercent: 5, cgstPercent: 2.5, sgstPercent: 2.5, serviceChargePercent: 0, isActive: true,
  } } }));
  await context.route('**/api/v1/orders/counter', async route => {
    const body = route.request().postDataJSON();
    submitted.push(body);
    if (body.clientIdempotencyKey === 'order-key-c') {
      orderStarted();
      await held;
      return route.fulfill({ json: { success: true, data: { id: 'server-order-c', sessionId: 'session-c' } } });
    }
    if (orderMode === 'transient') return route.fulfill({ status: 503, json: { success: false, message: 'Temporary outage' } });
    if (orderMode === 'permanent') return route.fulfill({ status: 400, json: { success: false, message: 'Menu item unavailable' } });
    return route.fulfill({ json: { success: true, data: { id: 'server-order-a', sessionId: 'session-a' } } });
  });
  await context.route('**/api/v1/sessions/*/confirm-payment', route => {
    settlements.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: { success: true, data: {} } });
  });
  const records = (store: string) => page.evaluate(async store => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('foodmart_pos_offline');
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    try { return await new Promise<any[]>((resolve, reject) => {
      const req = db.transaction(store).objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    }); } finally { db.close(); }
  }, store);

  await page.goto('/pos');
  await expect(page.getByRole('button', { name: /Idli/ })).toBeVisible();
  await context.setOffline(true);
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('foodmart_pos_offline');
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['localSessions', 'pendingOrders', 'pendingSettlements'], 'readwrite');
      tx.objectStore('localSessions').put({ localSessionId: 'local-a', tableId: 'table-a', serverSessionId: 'session-a',
        status: 'CLOSED', updatedAt: Date.now(), orders: [{ clientIdempotencyKey: 'order-key-a', syncState: 'PENDING',
          items: [], subtotal: 100, createdAt: 1 }] });
      tx.objectStore('pendingOrders').add({ localSessionId: 'local-a', clientIdempotencyKey: 'order-key-a',
        payload: { restaurantId: 'restaurant-offline', orderType: 'DINE_IN', tableId: 'table-a',
          clientIdempotencyKey: 'order-key-a', items: [{ menuItemId: 'item', quantity: 1 }] }, createdAt: 1 });
      tx.objectStore('pendingSettlements').add({ localSessionId: 'local-a', tableId: 'table-a', sessionId: 'session-a',
        clientIdempotencyKey: 'settle-key-a', payload: { clientIdempotencyKey: 'settle-key-a' }, createdAt: 2 });
      tx.objectStore('pendingSettlements').add({ tableId: 'table-b', sessionId: 'session-b',
        clientIdempotencyKey: 'settle-key-b', payload: { clientIdempotencyKey: 'settle-key-b' }, createdAt: 3 });
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    }); db.close();
  });
  await context.setOffline(false);
  await expect.poll(() => submitted.length, { timeout: 15000 }).toBeGreaterThan(0);
  await expect.poll(() => settlements.length, { timeout: 15000 }).toBe(1);
  expect(settlements[0]).toContain('/session-b/');
  expect((await records('pendingSettlements')).map(row => row.sessionId)).toEqual(['session-a']);

  orderMode = 'permanent';
  await page.reload();
  await expect.poll(async () => (await records('failedSyncItems')).length, { timeout: 15000 }).toBe(1);
  expect(settlements.some(url => url.includes('/session-a/'))).toBe(false);
  await expect(page.getByRole('button', { name: /Resolve Failed Syncs/ })).toBeVisible();
  await page.getByRole('button', { name: /Resolve Failed Syncs/ }).click();
  await expect(page.getByRole('button', { name: 'Dismiss (Handled Manually)' })).toBeDisabled();

  orderMode = 'success';
  await page.getByRole('button', { name: 'Retry Sync' }).click();
  await expect.poll(() => settlements.some(url => url.includes('/session-a/')), { timeout: 15000 }).toBe(true);
  expect((await records('pendingSettlements')).length).toBe(0);
  expect((await records('failedSyncItems')).length).toBe(0);
  expect(submitted.every(payload => payload.clientIdempotencyKey === 'order-key-a')).toBe(true);

  const otherTab = await context.newPage();
  await otherTab.goto('/pos');
  await expect(otherTab.getByRole('button', { name: /Idli/ })).toBeVisible();
  await context.setOffline(true);
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('foodmart_pos_offline'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['localSessions', 'pendingOrders', 'pendingSettlements'], 'readwrite');
      tx.objectStore('localSessions').put({ localSessionId: 'local-c', tableId: 'table-c', serverSessionId: 'session-c', status: 'CLOSED', updatedAt: Date.now(),
        orders: [{ clientIdempotencyKey: 'order-key-c', syncState: 'PENDING', items: [], subtotal: 100, createdAt: 5 }] });
      tx.objectStore('pendingOrders').add({ localSessionId: 'local-c', clientIdempotencyKey: 'order-key-c',
        payload: { restaurantId: 'restaurant-offline', orderType: 'DINE_IN', tableId: 'table-c', clientIdempotencyKey: 'order-key-c', items: [{ menuItemId: 'item', quantity: 1 }] }, createdAt: 5 });
      tx.objectStore('pendingSettlements').add({ localSessionId: 'local-c', tableId: 'table-c', sessionId: 'session-c', clientIdempotencyKey: 'settle-c', payload: { clientIdempotencyKey: 'settle-c' }, createdAt: 6 });
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    }); db.close();
  });
  await context.setOffline(false);
  await Promise.race([started, new Promise((_, reject) => setTimeout(() => reject(new Error('Order replay did not start')), 15000))]);
  await page.waitForTimeout(500);
  expect(settlements.some(url => url.includes('/session-c/'))).toBe(false);
  expect(submitted.filter(payload => payload.clientIdempotencyKey === 'order-key-c')).toHaveLength(1);
  releaseHeld();
  await expect.poll(() => settlements.some(url => url.includes('/session-c/')), { timeout: 15000 }).toBe(true);
  expect(submitted.filter(payload => payload.clientIdempotencyKey === 'order-key-c')).toHaveLength(1);
  await otherTab.close();

  // Unknown order linkage blocks all potentially related bills. A legacy local
  // session without sync confirmation stays blocked even after the unknown order clears.
  orderMode = 'transient';
  await context.setOffline(true);
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('foodmart_pos_offline'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['localSessions', 'pendingOrders', 'pendingSettlements'], 'readwrite');
      tx.objectStore('pendingOrders').add({ clientIdempotencyKey: 'unknown-order',
        payload: { orderType: 'DINE_IN', clientIdempotencyKey: 'unknown-order' }, createdAt: 7 });
      tx.objectStore('localSessions').put({ localSessionId: 'legacy-e', tableId: 'table-e', serverSessionId: 'session-e', status: 'CLOSED', updatedAt: Date.now(),
        orders: [{ clientIdempotencyKey: 'legacy-order', items: [], subtotal: 100, createdAt: 7 }] });
      tx.objectStore('pendingSettlements').add({ tableId: 'table-d', sessionId: 'session-d', clientIdempotencyKey: 'settle-d', payload: { clientIdempotencyKey: 'settle-d' }, createdAt: 8 });
      tx.objectStore('pendingSettlements').add({ localSessionId: 'legacy-e', tableId: 'table-e', sessionId: 'session-e', clientIdempotencyKey: 'settle-e', payload: { clientIdempotencyKey: 'settle-e' }, createdAt: 9 });
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    }); db.close();
  });
  await context.setOffline(false);
  await expect.poll(() => submitted.some(payload => payload.clientIdempotencyKey === 'unknown-order'), { timeout: 15000 }).toBe(true);
  await page.waitForTimeout(500);
  expect(settlements.some(url => /session-[de]/.test(url))).toBe(false);
  orderMode = 'success';
  await page.reload();
  await expect.poll(() => settlements.some(url => url.includes('/session-d/')), { timeout: 15000 }).toBe(true);
  expect(settlements.some(url => url.includes('/session-e/'))).toBe(false);
  expect((await records('pendingSettlements')).map(row => row.sessionId)).toEqual(['session-e']);
});
