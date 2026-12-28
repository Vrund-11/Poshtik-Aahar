import { test, expect } from '@playwright/test';

for (const device of [
  { name: 'desktop', viewport: { width: 1440, height: 900 } },
  { name: 'mobile', viewport: { width: 390, height: 844 } },
]) {
  test(`marketing home is readable and navigable on ${device.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize(device.viewport);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Good food deserves');
    await expect(page.getByRole('link', { name: 'See how it works' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`${device.name}.png`), fullPage: true });
    await page.getByRole('link', { name: 'See how it works' }).click();
    await expect(page).toHaveURL(/#how-it-works$/);
    await expect(page.getByRole('heading', { name: /One order/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Get started' }).first()).toHaveAttribute('href', '/register');
  });
}
