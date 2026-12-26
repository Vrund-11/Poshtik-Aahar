import { test, expect } from '@playwright/test';

async function mockPos(page: import('@playwright/test').Page) {
  await page.route('**/api/v1/auth/staff/me', route => route.fulfill({ json: { success: true, data: {
    id: 'owner-offline', name: 'Owner', email: 'owner@example.test', role: 'OWNER',
    restaurantId: 'restaurant-offline', setupCompleted: true,
  } } }));
  await page.route('**/api/v1/auth/customer/me', route => route.fulfill({ json: { success: false, data: null } }));
  await page.route('**/api/v1/auth/staff/refresh', route => route.fulfill({ status: 503, json: { success: false } }));
  await page.route('**/api/v1/auth/sse-ticket', route => route.fulfill({ status: 503, json: { success: false } }));
  await page.route('**/api/v1/menus/restaurant-offline/menu', route => route.fulfill({ json: { success: true, data: {
    categories: [{ id: 'category', name: 'Meals', items: [{ id: 'item', name: 'Idli', price: 100, isAvailable: true, isVeg: true }] }],
  } } }));
  await page.route('**/api/v1/owner/branches', route => route.fulfill({ json: { success: true, data: [] } }));
  await page.route('**/api/v1/owner/tax', route => route.fulfill({ json: { success: true, data: {
    gstPercent: 5, cgstPercent: 2.5, sgstPercent: 2.5, serviceChargePercent: 0, isActive: true,
  } } }));
}

test('failed IndexedDB order save does not report success or leave a ghost local session', async ({ page, context }) => {
  await mockPos(page);
  await page.goto('/pos?tableId=table-a');
  await expect(page.getByRole('button', { name: /Idli/ })).toBeVisible();
  await page.getByRole('button', { name: /Auto-Print KOT: ON/ }).click();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function(value: any, key?: IDBValidKey) {
      if (this.name === 'pendingOrders') throw new DOMException('Test storage quota exceeded', 'QuotaExceededError');
      return key === undefined ? original.call(this, value) : original.call(this, value, key);
    };
  });
  await context.setOffline(true);
  await page.getByRole('button', { name: /Idli/ }).click();
  await page.getByRole('button', { name: /Send KOT to Kitchen/ }).click();
  await expect(page.getByText(/Test storage quota exceeded/)).toBeVisible();
  await expect(page.getByText(/Saved offline/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Send KOT to Kitchen/ })).toBeEnabled();
  const counts = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('foodmart_pos_offline'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    const values = await Promise.all(['localSessions', 'pendingOrders'].map(store => new Promise<number>((resolve, reject) => {
      const req = db.transaction(store).objectStore(store).count(); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    })));
    db.close(); return values;
  });
  expect(counts).toEqual([0, 0]);
});

test('without browser-wide locks a saved settlement remains on this profile', async ({ page, context }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }));
  await mockPos(page);
  const posted: string[] = [];
  await page.route('**/api/v1/sessions/*/confirm-payment', route => {
    posted.push(route.request().url()); return route.fulfill({ json: { success: true, data: {} } });
  });
  await page.goto('/pos');
  await expect(page.getByRole('button', { name: /Idli/ })).toBeVisible();
  await context.setOffline(true);
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('foodmart_pos_offline'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('pendingSettlements', 'readwrite');
      tx.objectStore('pendingSettlements').add({ sessionId: 'session-no-lock', tableId: 'table-no-lock',
        clientIdempotencyKey: 'settle-no-lock', payload: { clientIdempotencyKey: 'settle-no-lock' }, createdAt: 1 });
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    }); db.close();
  });
  await context.setOffline(false);
  await expect(page.getByText(/Offline bills remain in this browser profile/)).toBeVisible({ timeout: 15000 });
  expect(posted).toEqual([]);
  const count = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('foodmart_pos_offline'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    const n = await new Promise<number>((resolve, reject) => {
      const req = db.transaction('pendingSettlements').objectStore('pendingSettlements').count();
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    }); db.close(); return n;
  });
  expect(count).toBe(1);
});
