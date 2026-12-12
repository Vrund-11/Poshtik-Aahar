import { test, expect } from "@playwright/test";

test("Vite operations preview uses real owner cookie session and live setup checks", async ({
  page,
  context,
}) => {
  const preview = "http://127.0.0.1:4173";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(preview + "/setup");
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await page.getByLabel("Email").fill("owner@pizzeria.com");
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Your restaurant setup" }),
  ).toBeVisible({ timeout: 20000 });
  await expect(
    page.getByRole("heading", { name: "Menu and prices" }),
  ).toBeVisible();
  await expect(page.getByRole("progressbar")).toBeVisible();
  const cookies = await context.cookies();
  expect(cookies.some((c) => c.name === "staff_token" && c.httpOnly)).toBe(
    true,
  );
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Menu and prices" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Overview" }).click();
  await expect(
    page.getByRole("heading", { name: "Your restaurant, in one workspace." }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Owner dashboard" }),
  ).toHaveAttribute("href", "http://127.0.0.1:3000/owner");
  await page.getByRole("link", { name: "Open setup checklist" }).click();
  await expect(
    page.getByRole("heading", { name: "Menu and prices" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await page.goto(preview + "/setup");
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Menu and prices" }),
  ).toHaveCount(0);
});
