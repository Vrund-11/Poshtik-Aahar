import { test, expect } from '@playwright/test';

test.describe('Offline POS Sync Recovery, Dead-Letter Protection & Legal Routes', () => {
  test('Public legal & offline routes render cleanly without console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    for (const route of ['/privacy', '/terms', '/refund-policy', '/offline']) {
      await page.goto(route);
      await expect(page.locator('body')).not.toContainText('Application error');
    }

    await page.goto('/privacy');
    await expect(page.locator('body')).toContainText(/DPDP/i);

    await page.goto('/terms');
    await expect(page.locator('body')).toContainText(/Merchant of Record/i);

    await page.goto('/refund-policy');
    await expect(page.locator('body')).toContainText(/Subscription/i);

    expect(errors).toEqual([]);
  });

  test('Offline POS queues walk-in order, preserves dead-letter on 400, and syncs on retry without losing data', async ({
    page,
    context,
  }) => {
    // 1. Login via HttpOnly cookies and load /pos so menu/tables/tax cache in Dexie
    await page.goto('/login');
    await page.locator('input[type="email"]:visible').fill('owner@pizzeria.com');
    await page.locator('input[type="password"]:visible').fill('password123');
    await page.locator('button[type="submit"]:visible').click();
    await page.waitForURL('**/owner**', { timeout: 20000 });

    await page.goto('/pos');
    // Wait until at least one dish button with ₹ price is rendered and cached
    const firstDishBtn = page.locator('button:has-text("₹")').first();
    await expect(firstDishBtn).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(800);

    // 2. Disable auto-print for headless browser, go offline, add a takeaway dish (with modifier modal if present), and send KOT
    const autoPrintBtn = page.getByRole('button', { name: /Auto-Print KOT: ON/i });
    if (await autoPrintBtn.isVisible().catch(() => false)) {
      await autoPrintBtn.click();
    }
    await context.setOffline(true);
    await page.getByRole('button', { name: /Takeaway \/ Parcel/i }).click();
    await firstDishBtn.click();
    const addToKotModalBtn = page.getByRole('button', { name: /^Add to KOT$/i });
    if (await addToKotModalBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
      await addToKotModalBtn.click();
    }
    await page.getByRole('button', { name: /Send KOT to Kitchen/i }).click();

    await expect(page.locator('body')).toContainText(/Saved offline/i, { timeout: 10000 });
    await expect(page.getByRole('button', { name: /Sync Offline \(1\)/i })).toBeVisible();

    // 3. Intercept /orders/counter with a permanent HTTP 400 before coming back online
    let rejectWith400 = true;
    await page.route('**/api/v1/orders/counter', async (route) => {
      if (rejectWith400) {
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ success: false, message: 'Simulated temporary validation error' }),
        });
      } else {
        await route.continue();
      }
    });

    // Restore network and trigger sync -> item must move to dead-letter table (NOT deleted silently!)
    await context.setOffline(false);
    const syncBtn = page.getByRole('button', { name: /Sync Offline/i });
    if (await syncBtn.isVisible().catch(() => false)) {
      await syncBtn.click();
    }

    const failedBadge = page.getByRole('button', { name: /Resolve Failed Syncs \(1\)/i });
    await expect(failedBadge).toBeVisible({ timeout: 15000 });

    // 4. Remove 400 fault, open dead-letter modal, click Retry Sync -> succeeds against real backend!
    rejectWith400 = false;
    await failedBadge.click();
    await expect(page.locator('body')).toContainText(/Simulated temporary validation error/i);
    await page.getByRole('button', { name: /^Retry Sync$/i }).click();

    await expect(page.locator('body')).toContainText(/All failed sync items resolved/i, {
      timeout: 15000,
    });
    await expect(failedBadge).toHaveCount(0);
  });
});
