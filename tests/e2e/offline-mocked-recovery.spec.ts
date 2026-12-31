import { test, expect } from '@playwright/test';

test('POS respects required, optional and multi-select modifiers', async ({ page }) => {
  await page.route('**/api/v1/auth/staff/me', route => route.fulfill({ json: { success: true, data: {
    id: 'owner-offline', name: 'Owner', role: 'OWNER', restaurantId: 'restaurant-offline', setupCompleted: true,
  } } }));
  await page.route('**/api/v1/auth/customer/me', route => route.fulfill({ json: { success: false } }));
  await page.route('**/api/v1/auth/sse-ticket', route => route.fulfill({ status: 503, json: { success: false } }));
  await page.route('**/api/v1/menus/restaurant-offline/menu', route => route.fulfill({ json: { success: true, data: {
    categories: [{ id: 'category-1', name: 'Meals', items: [{ id: 'item-1', name: 'Idli', price: 100, isVeg: true, isAvailable: true,
      modifiers: JSON.stringify([
        { name: 'Size', required: true, minSelections: 1, maxSelections: 1, options: [{ name: 'Regular', price: 0 }, { name: 'Large', price: 20 }] },
        { name: 'Extras', required: false, minSelections: 0, maxSelections: 2, options: [{ name: 'Cheese', price: 10 }, { name: 'Chilli', price: 5 }, { name: 'Sauce', price: 5 }] },
      ]) },
      { id: 'legacy-flat', name: 'Legacy Meal', price: 50, isVeg: true, isAvailable: true, modifiers: JSON.stringify([{ name: 'Butter', price: 5 }, { name: 'Jam', price: 5 }]) },
      { id: 'bad-json', name: 'Broken JSON', price: 50, isVeg: true, isAvailable: true, modifiers: '{invalid' },
      { id: 'bad-limits', name: 'Broken Limits', price: 50, isVeg: true, isAvailable: true, modifiers: JSON.stringify([{ name: 'Choice', required: true, minSelections: -1, maxSelections: 1, options: [{ name: 'A', price: 0 }] }]) },
      { id: 'bad-range', name: 'Broken Range', price: 50, isVeg: true, isAvailable: true, modifiers: JSON.stringify([{ name: 'Choice', required: true, minSelections: 2, maxSelections: 1, options: [{ name: 'A', price: 0 }, { name: 'B', price: 0 }] }]) },
    ] }],
  } } }));
  await page.route('**/api/v1/owner/branches', route => route.fulfill({ json: { success: true, data: [] } }));
  await page.route('**/api/v1/owner/tax', route => route.fulfill({ json: { success: true, data: { gstPercent: 5 } } }));
  await page.goto('/pos');
  for (const name of ['Broken JSON', 'Broken Limits', 'Broken Range']) {
    page.once('dialog', dialog => { expect(dialog.message()).toContain('invalid options'); void dialog.accept(); });
    await page.getByRole('button', { name: new RegExp(name) }).click();
  }
  await page.getByRole('button', { name: /Legacy Meal/ }).click();
  await expect(page.getByText('Additional options')).toBeVisible();
  await page.getByRole('button', { name: /Butter/ }).click();
  await page.getByRole('button', { name: /Jam/ }).click();
  await page.getByRole('button', { name: 'Add to KOT' }).click();
  await expect(page.getByText('Legacy Meal (Butter, Jam)')).toBeVisible();
  await page.getByRole('button', { name: /Idli/ }).click();
  page.once('dialog', dialog => { expect(dialog.message()).toContain('Size'); void dialog.accept(); });
  await page.getByRole('button', { name: 'Add to KOT' }).click();
  await page.getByRole('button', { name: /Large/ }).click();
  await page.getByRole('button', { name: /Cheese/ }).click();
  await page.getByRole('button', { name: /Chilli/ }).click();
  await page.getByRole('button', { name: /Sauce/ }).click();
  await page.getByRole('button', { name: 'Add to KOT' }).click();
  await expect(page.getByText('Idli (Large, Cheese, Chilli)')).toBeVisible();
});

test('offline counter order survives a transient sync failure and retries with the same key', async ({ page, context }) => {
  const sent: any[] = [];
  let failSync = true;
  await page.route('**/api/v1/auth/staff/me', route => route.fulfill({ json: { success: true, data: {
    id: 'owner-offline', name: 'Owner', email: 'owner@example.test', role: 'OWNER',
    restaurantId: 'restaurant-offline', setupCompleted: true,
  } } }));
  await page.route('**/api/v1/auth/customer/me', route => route.fulfill({ json: { success: false, data: null } }));
  await page.route('**/api/v1/auth/sse-ticket', route => route.fulfill({ status: 503, json: { success: false } }));
  await page.route('**/api/v1/menus/restaurant-offline/menu', route => route.fulfill({ json: { success: true, data: {
    categories: [{ id: 'category-1', name: 'Meals', items: [
      { id: 'item-1', name: 'Idli', price: 100, isVeg: true, isAvailable: true },
    ] }],
  } } }));
  await page.route('**/api/v1/owner/branches', route => route.fulfill({ json: { success: true, data: [] } }));
  await page.route('**/api/v1/owner/tax', route => route.fulfill({ json: { success: true, data: {
    gstPercent: 5, cgstPercent: 2.5, sgstPercent: 2.5, serviceChargePercent: 0, isActive: true,
  } } }));
  await page.route('**/api/v1/orders/counter', async route => {
    sent.push(route.request().postDataJSON());
    return failSync
      ? route.fulfill({ status: 503, json: { success: false, message: 'Temporary outage' } })
      : route.fulfill({ json: { success: true, data: { id: 'server-order', tokenNumber: 'TK-1' } } });
  });

  const pendingOrders = () => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('foodmart_pos_offline');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      return await new Promise<any[]>((resolve, reject) => {
        const req = db.transaction('pendingOrders').objectStore('pendingOrders').getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } finally { db.close(); }
  });

  await page.goto('/pos');
  await expect(page.getByRole('button', { name: /Idli/ })).toBeVisible();
  await page.getByRole('button', { name: /Auto-Print KOT: ON/ }).click();
  await context.setOffline(true);
  await page.getByRole('button', { name: /Takeaway \/ Parcel/ }).click();
  await page.getByRole('button', { name: /Idli/ }).click();
  await page.getByRole('button', { name: /Send KOT to Kitchen/ }).click();
  await expect(page.getByText('Saved offline (1 queued).')).toBeVisible();
  await expect(page.getByText(/KOT printed/)).toHaveCount(0);
  await expect.poll(async () => (await pendingOrders()).length).toBe(1);
  const saved = (await pendingOrders())[0];
  expect(saved.payload.items).toMatchObject([{ menuItemId: 'item-1', quantity: 1 }]);
  expect(saved.clientIdempotencyKey).toBeTruthy();

  await context.setOffline(false);
  await expect.poll(() => sent.length, { timeout: 15000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await pendingOrders()).length).toBe(1);
  expect(sent[0].clientIdempotencyKey).toBe(saved.clientIdempotencyKey);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sync Offline (1)' })).toBeVisible();
  expect((await pendingOrders())[0].clientIdempotencyKey).toBe(saved.clientIdempotencyKey);

  failSync = false;
  await page.getByRole('button', { name: /Sync Offline/ }).click();
  await expect.poll(async () => (await pendingOrders()).length, { timeout: 15000 }).toBe(0);
  expect(sent.length).toBeGreaterThanOrEqual(2);
  expect(sent.every(payload => payload.clientIdempotencyKey === saved.clientIdempotencyKey)).toBe(true);
  expect(sent.every(payload => JSON.stringify(payload) === JSON.stringify(sent[0]))).toBe(true);
});
