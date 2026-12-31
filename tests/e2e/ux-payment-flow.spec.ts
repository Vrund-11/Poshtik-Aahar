import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/auth/customer/me', route =>
    route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ success: false, data: null }) }));
});

test('owner can add options when the current value is null', async ({ page }) => {
  await page.route('**/api/v1/auth/staff/me', route => route.fulfill({ json: { success: true, data: { id: 'owner', role: 'OWNER', restaurantId: 'r', setupCompleted: true } } }));
  await page.route('**/api/v1/owner/menus/categories', route => route.fulfill({ json: { success: true, data: [{ id: 'c', name: 'Meals', isActive: true, items: [{ id: 'i', name: 'Dish', price: 100, isAvailable: true, modifiers: null }] }] } }));
  let sent: any;
  await page.route('**/api/v1/owner/menus/items/i', async route => { sent = route.request().postDataJSON(); await route.fulfill({ json: { success: true } }); });
  await page.goto('/owner/menu');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Add option group' }).click();
  await page.getByLabel('Name 1', { exact: true }).fill('Size');
  await page.getByLabel('Option name 1 1').fill('Regular');
  await page.getByRole('button', { name: 'Save options' }).click();
  await expect.poll(() => sent).toBeTruthy();
  expect(sent.expectedModifiers).toBeNull();
  expect(sent.modifiers[0].options).toEqual([{ name: 'Regular', price: 0 }]);
});

test('owner saves options with an omitted maximum without changing it', async ({ page }) => {
  await page.route('**/api/v1/auth/staff/me', route => route.fulfill({ json: { success: true, data: { id: 'owner', role: 'OWNER', restaurantId: 'r', setupCompleted: true } } }));
  const raw = JSON.stringify([{ name: 'Extras', options: [{ name: 'Butter', price: 5 }, { name: 'Jam', price: 10 }] }]);
  await page.route('**/api/v1/owner/menus/categories', route => route.fulfill({ json: { success: true, data: [{ id: 'c', name: 'Meals', isActive: true, items: [{ id: 'i', name: 'Dish', price: 100, isAvailable: true, modifiers: raw }] }] } }));
  let sent: any;
  await page.route('**/api/v1/owner/menus/items/i', async route => { sent = route.request().postDataJSON(); await route.fulfill({ json: { success: true } }); });
  await page.goto('/owner/menu');
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Maximum 1')).toHaveValue('');
  await page.getByLabel('Option price 1 1').fill('6');
  await page.getByRole('button', { name: 'Save options' }).click();
  await expect.poll(() => sent).toBeTruthy();
  expect(sent.expectedModifiers).toBe(raw);
  expect(sent.modifiers[0].maxSelections).toBeUndefined();
  expect(sent.modifiers[0].options).toEqual([{ name: 'Butter', price: 6 }, { name: 'Jam', price: 10 }]);
});

test('owner options preserve the original on conflict', async ({ page }) => {
  await page.route('**/api/v1/auth/staff/me', route => route.fulfill({ json: { success: true, data: { id: 'owner', role: 'OWNER', restaurantId: 'r', setupCompleted: true } } }));
  const raw = JSON.stringify([{ name: 'Extras', required: false, minSelections: 0, maxSelections: 1, options: [{ name: 'Butter', price: 5 }] }, { name: 'Size', required: true, options: [{ name: 'Regular', price: 0 }, { name: 'Large', price: 15 }] }]);
  await page.route('**/api/v1/owner/menus/categories', route => route.fulfill({ json: { success: true, data: [{ id: 'c', name: 'Meals', isActive: true, items: [{ id: 'i', name: 'Dish', price: 100, isAvailable: true, modifiers: raw }] }] } }));
  let sent: any;
  await page.route('**/api/v1/owner/menus/items/i', async route => { sent = route.request().postDataJSON(); await route.fulfill({ status: 409, json: { success: false, message: 'Menu options changed. Refresh and try again.' } }); });
  await page.goto('/owner/menu');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Option price 1 1').fill('');
  await page.getByRole('button', { name: 'Save options' }).click();
  await expect(page.getByText('Check names, prices and selection limits before saving.')).toBeVisible();
  expect(sent).toBeUndefined();
  await page.getByLabel('Option price 1 1').fill('10');
  await page.getByLabel('Option price 2 2').fill('20');
  await page.getByRole('button', { name: 'Save options' }).click();
  await expect(page.getByText('Menu options changed. Refresh and try again.')).toBeVisible();
  expect(sent.expectedModifiers).toBe(raw);
  expect(sent.modifiers[0].options).toEqual([{ name: 'Butter', price: 10 }]);
  expect(sent.modifiers[1].options).toEqual([{ name: 'Regular', price: 0 }, { name: 'Large', price: 20 }]);
  expect(sent.modifiers[1].maxSelections).toBeUndefined();
  await expect(page.getByLabel('Option price 1 1')).toHaveValue('10');
  await expect(page.getByLabel('Option price 2 2')).toHaveValue('20');
});

test('owner dish editor validates price and preserves failed edits', async ({ page }) => {
  await page.route('**/api/v1/auth/staff/me', route => route.fulfill({ json: { success: true, data: {
    id: 'owner-ux', name: 'Owner', role: 'OWNER', restaurantId: 'restaurant-ux', setupCompleted: true,
  } } }));
  await page.route('**/api/v1/owner/menus/categories', route => route.fulfill({ json: { success: true, data: [{
    id: 'cat', name: 'Meals', isActive: true, items: [{ id: 'item', name: 'Dish', price: 100, isAvailable: true }],
  }] } }));
  let payload: any;
  await page.route('**/api/v1/owner/menus/items/item', async route => {
    payload = route.request().postDataJSON();
    await route.fulfill({ status: 409, json: { success: false, message: 'Dish could not be saved' } });
  });
  await page.goto('/owner/menu');
  await page.getByRole('button', { name: 'Edit' }).click();
  const price = page.locator('input[type=number]');
  await price.fill('-1');
  await page.getByRole('button', { name: 'Save Dish' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'valid non-negative price' })).toBeVisible();
  expect(payload).toBeUndefined();
  await price.fill('0');
  await page.getByRole('button', { name: 'Save Dish' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Dish could not be saved' })).toBeVisible();
  expect(payload.price).toBe(0);
  await expect(page.getByRole('button', { name: 'Save Dish' })).toBeVisible();
});

test('owner service switch reports failed save and reloads the server state', async ({ page }) => {
  await page.route('**/api/v1/auth/staff/me', route => route.fulfill({ json: { success: true, data: {
    id: 'owner-ux', name: 'Owner', email: 'owner@example.test', role: 'OWNER',
    restaurantId: 'restaurant-ux', setupCompleted: true,
  } } }));
  await page.route('**/api/v1/owner/analytics', route => route.fulfill({ json: { success: true, data: {
    todayOrderCount: 0, todayRevenue: 0, totalUniqueCustomers: 0, topDishes: [], ordersByHour: [],
  } } }));
  await page.route('**/api/v1/complaints/restaurant/**', route => route.fulfill({ json: { success: true, data: [] } }));
  await page.route('**/api/v1/owner/profile', route => route.request().method() === 'PATCH'
    ? route.fulfill({ status: 503, json: { success: false, message: 'Unavailable' } })
    : route.fulfill({ json: { success: true, data: { restaurant: {
      allowDineIn: true, allowTakeaway: true, allowReservations: true, qrOrderingPaused: false,
    } } } }));
  await page.goto('/owner');
  const pause = page.getByRole('button', { name: 'Pause New QR Orders (Rush)' });
  await expect(pause).toBeEnabled({ timeout: 30000 });
  await pause.click();
  await expect(page.getByText('Could not confirm the update. Current settings were reloaded.')).toBeVisible();
  await expect(pause).toBeEnabled();
  await expect(page.getByRole('button', { name: /QR Orders PAUSED/ })).toHaveCount(0);
});

const session = {
  id: 'sess-ux', tableId: 'table-ux', tableNumber: 7,
  restaurantId: 'restaurant-ux', restaurantName: 'Test Restaurant',
  verificationCodes: [], status: 'BILL_REQUESTED',
};

test('bill load failure never claims payment was received', async ({ page }) => {
  await page.route('**/api/v1/sessions/sess-ux', route =>
    route.fulfill({ status: 503, contentType: 'application/json',
      body: JSON.stringify({ success: false, message: 'Bill service unavailable' }) }));
  await page.goto('/dine-in/sess-ux/bill');
  await expect(page.getByRole('heading', { name: 'Bill unavailable' })).toBeVisible();
  await expect(page.getByText('Payment received')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('UPI link closes after guest notifies payment', async ({ page }) => {
  await page.addInitScript(value => {
    localStorage.setItem('foodmood_dinein_session', JSON.stringify({
      state: { activeSession: value }, version: 0,
    }));
  }, session);
  await page.route('**/api/v1/sessions/sess-ux', route =>
    route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ success: true, data: {
        ...session, table: { number: 7, floor: { branch: {
          restaurantId: 'restaurant-ux',
          restaurant: { name: 'Test Restaurant', upiId: 'test@upi', upiName: 'Test Restaurant' },
        } } },
        orders: [], previewTotals: {
          subtotal: 100, discountAmount: 0, serviceCharge: 0,
          cgstAmount: 0, sgstAmount: 0, grandTotal: 100,
          amountDue: 100, prepaidAmount: 0, paymentPending: false,
        },
      } }) }));
  await page.route('**/api/v1/sessions/sess-ux/customer-paid', route =>
    route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ success: true, data: { status: 'PAYMENT_PENDING' } }) }));
  await page.goto('/dine-in/sess-ux/bill');
  const upi = page.getByRole('link', { name: /Open UPI App/ });
  await expect(upi).toBeVisible();
  await expect(upi).toHaveAttribute('href', /am=100\.00/);
  await page.getByRole('button', { name: /I've Paid via UPI/ }).click();
  await expect(page.getByText('Notification Sent to Counter')).toBeVisible();
  await expect(upi).toHaveCount(0);
});

test('takeaway tracking shows amount due and cancellation accurately', async ({ page }) => {
  let status = 'READY';
  let gatewayOrderId: string | null = null;
  let paymentStatus = 'PENDING';
  let refundSummary = { processedPaise: 0, checking: false, failed: false };
  await page.route('**/api/v1/takeaway/order-ux', route =>
    route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ success: true, data: {
        id: 'order-ux', status, tokenNumber: 'TK-1234',
        totalAmount: 125, paymentStatus, gatewayOrderId, refundSummary,
        items: [{ id: 'item-ux', name: 'Thali', quantity: 1, unitPrice: 125, totalPrice: 125 }],
        createdAt: new Date().toISOString(),
      } }) }));
  await page.goto('/takeaway/tracking/order-ux');
  await expect(page.getByText('Amount due at pickup')).toBeVisible();
  await expect(page.getByText('Ready for pickup at counter!')).toBeVisible();
  status = 'CANCELLED';
  await page.reload();
  await expect(page.getByText('Order cancelled. Contact the restaurant for help.')).toBeVisible();
  await expect(page.getByText('Picked up · Enjoy your meal!')).toHaveCount(0);
  await expect(page.getByText('Cancelled order total')).toBeVisible();
  await expect(page.getByText('Amount due at pickup')).toHaveCount(0);
  status = 'RECEIVED';
  gatewayOrderId = 'order_gateway';
  await page.reload();
  await expect(page.getByText('Online payment confirmation pending')).toBeVisible();
  await expect(page.getByText('Amount due at pickup')).toHaveCount(0);
  paymentStatus = 'CONFIRMED';
  status = 'CANCELLED';
  await page.reload();
  await expect(page.getByText('Payment recorded online')).toBeVisible();
  refundSummary = { processedPaise: 2500, checking: true, failed: false };
  await page.reload();
  await expect(page.getByText(/Refund processed: ₹25.00/)).toBeVisible();
  await expect(page.getByText('A refund request is being checked. Contact the restaurant for help.')).toBeVisible();
  await expect(page.getByText('A refund request failed. Contact the restaurant for help.')).toHaveCount(0);
});
