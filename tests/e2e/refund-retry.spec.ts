import { test, expect } from '@playwright/test';

test('refund retries the same saved request after the response is lost', async ({ page }) => {
  const requests: string[] = [];
  await page.route('**/auth/staff/me', route => route.fulfill({ json: {
    success: true, data: { id: 'owner-test', name: 'Owner', email: 'owner@example.test',
      role: 'OWNER', restaurantId: 'restaurant-test', setupCompleted: true },
  } }));
  await page.route('**/payments/refunds/preview', route => route.fulfill({ json: { success: true, data: {
    orderId: 'order-local', paymentId: 'pay_Test123', capturedPaise: 5000, providerRefundedPaise: 0,
    reservedPaise: 0, availablePaise: 5000, checkedAt: new Date().toISOString(),
  } } }));
  await page.route('**/payments/refunds', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { success: true, data: [] } });
    requests.push(route.request().postData() || '');
    if (requests.length === 1) return route.abort('connectionreset');
    return route.fulfill({ json: { success: true, data: { state: 'UNKNOWN' } } });
  });
  await page.goto('http://localhost:3000/owner/refunds');
  await page.getByLabel('Foodmart order ID').fill('order-local');
  await page.getByLabel('Razorpay payment ID').fill('pay_Test123');
  await page.getByRole('button', { name: 'Check refundable balance' }).click();
  await expect(page.getByText(/Available estimate/)).toBeVisible();
  await page.getByLabel('Amount in rupees').fill('12.50');
  await page.getByLabel('Reason').fill('Customer requested refund');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Review and request refund' }).click();
  await expect(page.getByRole('button', { name: 'Retry same request' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Retry same request' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry same request' }).click();
  await expect(page.getByText(/Request recorded as UNKNOWN/)).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toBe(requests[0]);
  expect(JSON.parse(requests[0])).toMatchObject({ orderId: 'order-local', paymentId: 'pay_Test123', amountPaise: 1250 });
});
