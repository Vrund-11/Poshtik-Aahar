import { test, expect } from '@playwright/test';

test('owner can inspect setup readiness and safely preview business presets on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/login');
  await page.locator('input[type="email"]:visible').fill('owner@pizzeria.com');
  await page.locator('input[type="password"]:visible').fill('password123');
  await page.locator('button[type="submit"]:visible').click();
  await page.waitForURL('**/owner**', { timeout: 20000 });
  await page.goto('/owner/readiness');
  await expect(page.getByRole('heading', { name: 'Your restaurant setup' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Menu and prices' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Online payment configuration' })).toBeVisible();
  await expect(page.getByRole('progressbar')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Application error');
  await page.goto('/owner/onboarding');
  await page.getByRole('button', { name: /Takeaway \/ cloud kitchen/ }).click();
  await expect(page.getByRole('checkbox', { name: 'Dine-in and QR' })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Takeaway', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Reservations' })).toBeDisabled();
  await expect(page.getByLabel('QR verification')).toHaveValue('VERIFY_CODE');
  await page.getByLabel('Applicable GST percentage').fill('5');
  await expect(page.getByRole('button', { name: 'Save and continue' })).toBeDisabled();
  await page.getByRole('checkbox', { name: /I have reviewed/ }).check();
  await expect(page.getByRole('button', { name: 'Save and continue' })).toBeEnabled();
  await page.getByRole('button', { name: /Casual restaurant/ }).click();
  await expect(page.getByRole('checkbox', { name: 'Dine-in and QR' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Reservations' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Save and continue' })).toBeDisabled();
  // Do not submit: the seeded outlet's actual configuration is preserved.
});
