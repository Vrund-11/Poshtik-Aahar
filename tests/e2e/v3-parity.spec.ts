import { test, expect } from '@playwright/test';

test.describe('Foodmart Unified Web & V3 Parity Smoke E2E', () => {
  test('Public marketing, pricing, features, discover, and partner login render without console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Run Your Restaurant/i })).toBeVisible();

    await page.goto('/pricing');
    await expect(page.getByText('₹499')).toBeVisible();
    await expect(page.getByText('₹4,999')).toBeVisible();

    await page.goto('/features');
    await expect(page.getByRole('heading', { name: /Every Tool Your Restaurant Needs/i })).toBeVisible();

    await page.goto('/discover');
    await expect(page.locator('body')).toContainText(/PostiKK Aaharr/i);

    await page.goto('/login');
    await expect(page.locator('body')).toContainText(/PostiKK Aaharr/i);

    await page.goto('/scan');
    await expect(page.locator('body')).toContainText(/Short Code|Scan/i);

    expect(errors).toEqual([]);
  });

  test('Staff logs into POS, offline queue handles offline mode, and V3/V4 ERP pages load cleanly', async ({ page, context }) => {
    await page.goto('/login');
    await page.locator('input[type="email"]:visible').fill('owner@pizzeria.com');
    await page.locator('input[type="password"]:visible').fill('password123');
    await page.locator('button[type="submit"]:visible').click();

    await page.waitForURL('**/owner**', { timeout: 20000 });
    await expect(page.locator('body')).toContainText(/PostiKK Aaharr/i);

    for (const route of ['/owner/billing', '/owner/offers', '/owner/staff', '/owner/analytics', '/owner/customers', '/owner/inventory', '/owner/hr', '/pos']) {
      await page.goto(route);
      await expect(page.locator('body')).not.toContainText('Application error');
    }

    await page.goto('/pos');
    await page.waitForTimeout(1500);
    await context.setOffline(true);
    await expect(page.locator('body')).toContainText(/Counter POS|Offline/i);
    await context.setOffline(false);
  });
});
