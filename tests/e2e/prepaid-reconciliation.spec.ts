import { test, expect } from '@playwright/test';

test('legacy payment review distinguishes a synthetic reference from a gateway receipt', async ({ page }) => {
  await page.route('**/auth/staff/me', route => route.fulfill({ json: {
    success: true, data: { id: 'owner-test', name: 'Owner', email: 'owner@example.test',
      role: 'OWNER', restaurantId: 'restaurant-test', setupCompleted: true },
  } }));
  const item = (id: string, receipt: string) => ({
    receipt, orderId: id, providerOrderId: 'order_test1', reviewPaymentId: 'pay_test1',
    capturePaymentIds: ['pay_test1'], reason: 'REWARD_RECONCILIATION_REQUIRED',
    updatedAt: '2026-12-29T12:00:00Z', events: [],
    order: { id, type: 'TAKEAWAY', status: 'PENDING', paymentStatus: 'PENDING',
      totalAmount: 100, createdAt: '2026-12-29T12:00:00Z', tokenNumber: null },
  });
  await page.route('**/payments/review', route => route.fulfill({ json: {
    success: true, data: [item('legacy-1', 'legacy_reward_review:legacy-1'), item('normal-1', 'fm_normal1')],
  } }));
  await page.goto('/owner/payment-review');
  const legacy = page.locator('article').filter({ hasText: 'legacy-1' });
  const normal = page.locator('article').filter({ hasText: 'normal-1' });
  await expect(legacy.getByText('Foodmart review reference')).toBeVisible();
  await expect(legacy.getByText('it is not the original Razorpay receipt', { exact: false })).toBeVisible();
  await expect(legacy.getByText('current account configuration does not establish the historical merchant', { exact: false })).toBeVisible();
  await expect(normal.getByText('Gateway receipt')).toBeVisible();
  await expect(normal.getByText('Foodmart review reference')).toHaveCount(0);
});

test('owner confirms original prepaid charge evidence before restoration', async ({ page }) => {
  let submitted: any = null;
  await page.route('**/auth/staff/me', route => route.fulfill({ json: {
    success: true, data: { id: 'owner-test', name: 'Owner', email: 'owner@example.test',
      role: 'OWNER', restaurantId: 'restaurant-test', setupCompleted: true },
  } }));
  await page.route('**/sessions/session-1/prepaid-reconciliation', async route => {
    submitted = route.request().postDataJSON();
    await route.fulfill({ json: { success: true, data: { orderId: 'order-1', reconciled: true } } });
  });
  await page.goto('/owner/prepaid-reconciliation?sessionId=session-1&orderId=order-1');
  await expect(page.getByLabel('Table session ID')).toHaveValue('session-1');
  await expect(page.getByLabel('Prepaid order ID')).toHaveValue('order-1');
  await page.getByLabel('Original service charge (₹)').fill('10.05');
  await page.getByLabel('Original round-off (₹)').fill('-0.45');
  await page.getByLabel('Original receipt or record reference').fill('Original receipt 12345');
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'Review and record charges' }).click();
  expect(submitted).toBeNull();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Review and record charges' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Original charges recorded' })).toBeVisible();
  expect(submitted).toEqual({ orderId: 'order-1', servicePaise: 1005, roundOffPaise: -45,
    evidenceReference: 'Original receipt 12345' });
});
