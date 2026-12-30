import { test, expect } from '@playwright/test';

test('prepaid dine-in explains and skips unavailable automatic rewards', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('foodmood_dinein_session', JSON.stringify({ state: {
      activeSession: { id: 'prepaid-ui', tableId: 'table-ui', tableNumber: 1,
        restaurantId: 'rest-ui', restaurantName: 'Test', verificationCodes: [], status: 'ACTIVE' },
    }, version: 0 }));
    localStorage.setItem('foodmood_cart', JSON.stringify({ state: {
      restaurantId: 'rest-ui', gstPercent: 0,
      items: [{ id: 'item-ui-[]', menuItemId: 'item-ui', name: 'Meal',
        price: 100, quantity: 1, selectedModifiers: [] }],
    }, version: 0 }));
    localStorage.setItem('foodmood_guest_profile', JSON.stringify({
      guestName: 'Guest', guestPhone: '9876543210',
    }));
  });
  await page.route('**/api/v1/auth/customer/me', route => route.fulfill({ json: { success: false } }));
  await page.route('**/api/v1/sessions/prepaid-ui', route =>
    route.fulfill({ json: { success: true, data: { orders: [] } } }));
  await page.route('**/api/v1/restaurants/rest-ui', route =>
    route.fulfill({ json: { success: true, data: { securityMode: 'PREPAID_FIRST' } } }));
  let requestBody: any;
  await page.route('**/api/v1/payments/razorpay/create-order', async route => {
    requestBody = route.request().postDataJSON();
    await route.fulfill({ status: 400, json: { success: false, message: 'Test checkout unavailable' } });
  });
  await page.goto('/dine-in/prepaid-ui/cart');
  await expect(page.getByText('Rewards and points are temporarily unavailable for prepaid orders.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: /Pay .* Place Order/ }).click();
  await expect.poll(() => requestBody?.skipAuto).toBe(true);
  await expect(page.getByText('Test checkout unavailable')).toBeVisible();
});
