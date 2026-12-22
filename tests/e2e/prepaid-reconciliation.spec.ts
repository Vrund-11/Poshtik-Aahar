import { test, expect } from '@playwright/test';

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
