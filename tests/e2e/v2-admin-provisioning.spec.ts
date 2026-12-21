import 'dotenv/config';
import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import { db } from '@foodmart/database';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });
test('admin provisions a synthetic outlet from the unified mobile wizard', async ({ page }) => {
  test.skip(process.env.ALLOW_SEEDED_DB_TESTS !== 'true' || process.env.NODE_ENV === 'production', 'Disposable seeded database opt-in required');
  const key = crypto.randomUUID();
  const name = 'V2 browser fixture ' + key;
  const email = 'v2-browser-' + key + '@example.invalid';
  try {
    page.setDefaultTimeout(10000);
    await page.setViewportSize({width:390,height:844});
    await page.goto('/admin/login');
    await page.locator('input[type=email]').fill('admin@foodmart.com');
    await page.locator('input[type=password]').fill('adminpassword');
    await page.locator('button[type=submit]').click();
    await page.waitForURL('**/admin',{timeout:20000});
    await page.getByRole('link',{name:/Add Restaurant/}).click();
    await expect(page.getByRole('heading',{name:'Onboard a restaurant'})).toBeVisible();
    const submit=page.getByRole('button',{name:'Create restaurant and outlet'});
    await expect(submit).toBeDisabled();
    await page.getByLabel('Restaurant name',{exact:true}).fill(name);
    await page.getByLabel('Owner name',{exact:true}).fill('Fixture Owner');
    await page.getByLabel('Owner email',{exact:true}).fill(email);
    await page.getByLabel('Owner mobile',{exact:true}).fill('9876543210');
    await page.getByLabel('Outlet address',{exact:true}).fill('Synthetic fixture address');
    await page.getByRole('button',{name:/Takeaway \/ cloud kitchen/}).click();
    await expect(page.getByText('Takeaway-only setup creates no dining tables.')).toBeVisible();
    await expect(page.getByLabel('Number of tables')).toHaveCount(0);
    await page.getByRole('button',{name:/Casual restaurant/}).click();
    await page.locator('select').selectOption('BASIC');
    await page.getByLabel('Number of tables').fill('6');
    await expect(submit).toBeDisabled();
    await page.getByLabel('Number of tables').fill('3');
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page.getByText('Account created',{exact:true})).toBeVisible({timeout:20000});
    await expect(page.getByRole('heading',{name:'Private owner handoff'})).toBeVisible();
    await expect(page.getByText('1 outlet · 3 tables', {exact:false})).toBeVisible();
    await page.getByRole('link',{name:'Open restaurant workspace'}).click();
    await expect(page.getByRole('heading',{name:'Configuration handoff'})).toBeVisible();
    await expect(page.getByText('Menu and prices',{exact:true})).toBeVisible();
    await expect(page.getByText(/Temporary password:/)).toHaveCount(0);
    await page.goto('/admin/restaurants/setup');
    await expect(page.getByRole('heading',{name:'Onboard a restaurant'})).toBeVisible();
    await expect(page.getByText(/Temporary password:/)).toHaveCount(0);
    await expect(page.getByLabel('Owner email',{exact:true})).toHaveValue('');
    const fixture=await db.restaurant.findMany({where:{name},select:{id:true,branches:{select:{floors:{select:{tables:true}}}}}});
    expect(fixture.length).toBe(1);
    expect(fixture[0].branches[0].floors[0].tables.length).toBe(3);
  } finally {
    const fixture=await db.staff.findUnique({where:{email},select:{restaurantId:true,restaurant:{select:{name:true}}}});
    if(fixture?.restaurant.name===name) await db.$transaction([db.taxConfig.deleteMany({where:{restaurantId:fixture.restaurantId}}),db.restaurant.delete({where:{id:fixture.restaurantId}})]);
    await db.$disconnect();
  }
});
