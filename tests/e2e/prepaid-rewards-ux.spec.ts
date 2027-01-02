import { test, expect } from '@playwright/test';

test('dine-in menu change preserves the basket and offers updated menu', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('foodmood_dinein_session', JSON.stringify({ state: { activeSession: { id: 'qr-ui', tableId: 't', tableNumber: 1, restaurantId: 'rest-ui', restaurantName: 'Test', status: 'ACTIVE' } }, version: 0 }));
    localStorage.setItem('foodmood_cart', JSON.stringify({ state: { restaurantId: 'rest-ui', gstPercent: 0, items: [{ id: 'item', menuItemId: 'item', name: 'Meal', price: 100, quantity: 1, selectedModifiers: [] }] }, version: 0 }));
    localStorage.setItem('foodmood_guest_profile', JSON.stringify({ guestName: 'Guest', guestPhone: '9876543210' }));
  });
  await page.route('**/api/v1/auth/customer/me', route => route.fulfill({ json: { success: false } }));
  await page.route('**/api/v1/sessions/qr-ui', route => route.fulfill({ json: { success: true, data: { orders: [] } } }));
  await page.route('**/api/v1/restaurants/rest-ui', route => route.fulfill({ json: { success: true, data: {} } }));
  await page.route('**/api/v1/orders', route => route.fulfill({ status: 400, json: { success: false, message: 'Menu changed. Please refresh the menu and retry your order.' } }));
  await page.route('**/api/v1/menus/rest-ui/menu', route => route.fulfill({ json: { success: true, data: [{ id: 'c', name: 'Meals', items: [{ id: 'item', name: 'Updated Meal', price: 120, isVeg: true, isAvailable: true, modifiers: '[]' }] }] } }));
  await page.goto('/dine-in/qr-ui/cart');
  await page.getByRole('button', { name: /Send Order to Kitchen/ }).click();
  await expect(page.getByText('Your basket is saved.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Review updated menu' }).click();
  await expect(page.getByText('Updated Meal')).toBeVisible();
  const cart = await page.evaluate(() => JSON.parse(localStorage.getItem('foodmood_cart') || '{}'));
  expect(cart.state.items[0].name).toBe('Meal');
});

test('takeaway legacy flat options have no fabricated group', async ({ page }) => {
  await page.route('**/api/v1/restaurants/rest-ui', route => route.fulfill({ json: { success: true, data: { name: 'Test' } } }));
  await page.route('**/api/v1/menus/rest-ui/menu', route => route.fulfill({ json: { success: true, data: [{
    id: 'cat', name: 'Meals', items: [{ id: 'flat', name: 'Legacy Meal', price: 100, isVeg: true, isAvailable: true,
      modifiers: JSON.stringify([{ name: 'Butter', price: 5 }, { name: 'Jam', price: 10 }]) }],
  }] } }));
  await page.goto('/takeaway/rest-ui/menu');
  await page.getByRole('button', { name: 'Customize & Add' }).click();
  await expect(page.getByText('Additional options')).toBeVisible();
  await page.getByLabel('Butter').check();
  await page.getByLabel('Jam').check();
  await page.getByRole('button', { name: /Add to basket/ }).click();
  const cart = await page.evaluate(() => JSON.parse(localStorage.getItem('foodmood_cart') || '{}'));
  expect(cart.state.items[0].selectedModifiers).toEqual([{ name: 'Butter', price: 0 }, { name: 'Jam', price: 0 }]);
  expect(cart.state.items[0].price).toBe(115);
});

test('dine-in legacy flat choices are available without a fabricated group', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('foodmood_dinein_session', JSON.stringify({ state: {
    activeSession: { id: 'flat-ui', tableId: 't1', tableNumber: 1, restaurantId: 'rest-ui', restaurantName: 'Test', status: 'ACTIVE' },
  }, version: 0 })));
  await page.route('**/api/v1/auth/customer/me', route => route.fulfill({ json: { success: false } }));
  await page.route('**/api/v1/menus/rest-ui/menu', route => route.fulfill({ json: { success: true, data: [{
    id: 'cat', name: 'Meals', items: [{ id: 'legacy', name: 'Legacy Dish', price: 100, isVeg: true, isAvailable: true,
      modifiers: JSON.stringify([{ name: 'Butter', price: 5 }, { name: 'Jam', price: 10 }, { name: 'Toppings', options: [{ name: 'Herbs', price: 2 }, { name: 'Spice', price: 3 }] }]) }],
  }] } }));
  await page.route('**/api/v1/restaurants/rest-ui', route => route.fulfill({ json: { success: true, data: {} } }));
  await page.route('**/api/v1/offers/restaurant/rest-ui/public', route => route.fulfill({ json: { success: true, data: {} } }));
  await page.route('**/api/v1/sessions/flat-ui**', route => route.fulfill({ json: { success: true, data: [] } }));
  await page.goto('/dine-in/flat-ui/menu');
  await page.getByText('Legacy Dish', { exact: true }).first().click();
  await expect(page.getByText('Additional options')).toBeVisible();
  await page.getByLabel('Butter').check();
  await page.getByLabel('Jam').check();
  await page.getByLabel('Herbs').check();
  await page.getByLabel('Spice').check();
  await page.getByRole('button', { name: /Add to basket/i }).click();
  const cart = await page.evaluate(() => JSON.parse(localStorage.getItem('foodmood_cart') || '{}'));
  expect(cart.state.items[0].selectedModifiers).toEqual([{ groupName: 'Toppings', name: 'Herbs', price: 0 }, { groupName: 'Toppings', name: 'Spice', price: 0 }, { name: 'Butter', price: 0 }, { name: 'Jam', price: 0 }]);
});

test('takeaway modifier choice survives menu to counter checkout', async ({ page }) => {
  const modifiers = JSON.stringify([{
    name: 'Size', required: true, minSelections: 1, maxSelections: 1,
    options: [{ name: 'Regular', price: 0 }, { name: 'Large', price: 25 }],
  }, {
    name: 'Extras', required: false, minSelections: 0,
    options: [{ name: 'Cheese', price: 10 }, { name: 'Sauce', price: 5 }],
  }]);
  await page.route('**/api/v1/restaurants/rest-ui', route =>
    route.fulfill({ json: { success: true, data: { name: 'Test Restaurant' } } }));
  await page.route('**/api/v1/menus/rest-ui/menu', route => route.fulfill({ json: {
    success: true, data: [{ id: 'cat-1', name: 'Meals', sortOrder: 0, items: [{
      id: 'meal-1', name: 'Meal', price: 100, isVeg: true, isAvailable: true, description: '', modifiers,
    }] }],
  } }));
  await page.route('**/api/v1/loyalty/preview', route =>
    route.fulfill({ json: { success: true, data: {} } }));
  let requestBody: any;
  await page.route('**/api/v1/takeaway', async route => {
    requestBody = route.request().postDataJSON();
    await route.fulfill({ status: 400, json: { success: false, message: 'Test order rejected' } });
  });
  await page.goto('/takeaway/rest-ui/menu');
  await page.getByRole('button', { name: 'Customize & Add' }).click();
  await page.getByLabel('Large').check();
  await page.getByLabel('Cheese').check();
  await page.getByLabel('Sauce').check();
  await expect(page.getByRole('button', { name: 'Add to basket · ₹140' })).toBeVisible();
  await page.getByPlaceholder('No onion, less spicy...').fill('Mild');
  await page.getByRole('button', { name: /Add to basket/ }).click();
  await expect(page.getByRole('link', { name: /1 items · ₹147/ })).toBeVisible();
  await page.getByRole('link', { name: /Review Basket/ }).click();
  await expect(page.getByText('Large, Cheese, Sauce')).toBeVisible();
  await page.getByPlaceholder('Your Name (e.g. Rahul)').fill('Guest');
  await page.getByPlaceholder('10-digit WhatsApp / Mobile Number').fill('9876543210');
  await page.getByRole('button', { name: /Pay at Counter/ }).click();
  await page.getByRole('button', { name: 'Place Takeaway Order' }).click();
  await expect.poll(() => requestBody?.items?.[0]?.selectedModifiers).toEqual([
    expect.objectContaining({ groupName: 'Size', name: 'Large', price: expect.any(Number) }),
    expect.objectContaining({ groupName: 'Extras', name: 'Cheese', price: expect.any(Number) }),
    expect.objectContaining({ groupName: 'Extras', name: 'Sauce', price: expect.any(Number) }),
  ]);
  expect(requestBody.items[0]).toMatchObject({ menuItemId: 'meal-1', quantity: 1, notes: 'Mild' });
  await expect(page.getByText('Test order rejected')).toBeVisible();
});


for (const scenario of [
  { name: 'required option', modifiers: JSON.stringify([{ name: 'Extras', required: true, maxSelections: 2, options: [{ name: 'Cheese', price: 10 }] }]), expected: /select at least 1/i },
  { name: 'malformed configuration', modifiers: '{invalid', expected: /configuration is invalid/i },
]) {
  test(`takeaway rejects ${scenario.name} before adding to basket`, async ({ page }) => {
    await page.route('**/api/v1/restaurants/rest-ui', route =>
      route.fulfill({ json: { success: true, data: { name: 'Test Restaurant' } } }));
    await page.route('**/api/v1/menus/rest-ui/menu', route => route.fulfill({ json: {
      success: true, data: [{ id: 'cat-1', name: 'Meals', items: [{
        id: 'meal-1', name: 'Meal', price: 100, isVeg: true, isAvailable: true, description: '', modifiers: scenario.modifiers,
      }] }],
    } }));
    await page.goto('/takeaway/rest-ui/menu');
    let warning = '';
    if (scenario.name === 'malformed configuration') {
      page.once('dialog', async dialog => { warning = dialog.message(); await dialog.accept(); });
      await page.getByRole('button', { name: 'Customize & Add' }).click();
      await expect(page.getByRole('button', { name: /Add to basket/ })).toHaveCount(0);
    } else {
      await page.getByRole('button', { name: 'Customize & Add' }).click();
      page.once('dialog', async dialog => { warning = dialog.message(); await dialog.accept(); });
      await page.getByRole('button', { name: /Add to basket/ }).click();
    }
    expect(warning).toMatch(scenario.expected);
    await expect(page.getByRole('link', { name: /Review Basket/ })).toHaveCount(0);
  });
}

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
