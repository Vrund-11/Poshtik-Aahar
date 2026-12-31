import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db, Prisma } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { ownerRouter } from '../modules/owner/owner.controller';

test('owner modifier edits validate and support atomic expected value', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_owner_modifier_validation_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => db.$disconnect());
  const restaurant = await db.restaurant.create({ data: {
    name: 'Modifier test', planExpiresAt: new Date(Date.now() + 86400000),
    staff: { create: { name: 'Owner', email: randomUUID() + '@example.invalid', role: 'OWNER', passwordHash: 'test' } },
    menus: { create: { categories: { create: { name: 'Food', items: { create: { name: 'Item', price: 100, modifiers: JSON.stringify([{ name: 'Bad', maxSelections: 0, options: [{ name: 'A', price: 0 }] }]) } } } } } },
  }, include: { staff: true, menus: { include: { categories: { include: { items: true } } } } } });
  const item = restaurant.menus[0].categories[0].items[0];
  const staff = restaurant.staff[0];
  const token = signAccessToken({ userId: staff.id, email: staff.email, role: 'OWNER', restaurantId: restaurant.id });
  const request = (method: string, path: string, body: unknown) => ownerRouter.request(path, {
    method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const invalid = [{ name: 'Size', maxSelections: 0, options: [{ name: 'A', price: 0 }] }];
  assert.equal((await request('POST', '/menus/items', { categoryId: item.categoryId, name: 'Bad', price: 100, modifiers: invalid })).status, 400);
  assert.equal((await request('PATCH', '/menus/items/' + item.id, { modifiers: invalid })).status, 400);
  await db.menuItem.update({ where: { id: item.id }, data: { isAvailable: false, isVeg: false, dietaryType: 'NON_VEG', sortOrder: 7 } });
  assert.equal((await request('PATCH', '/menus/items/' + item.id, { name: 'Updated' })).status, 200);
  const partial = await db.menuItem.findUniqueOrThrow({ where: { id: item.id } });
  assert.equal(partial.modifiers, item.modifiers);
  assert.equal(partial.isAvailable, false);
  assert.equal(partial.isVeg, false);
  assert.equal(partial.dietaryType, 'NON_VEG');
  assert.equal(partial.sortOrder, 7);
  const valid = [{ name: 'Size', required: true, options: [{ name: 'A', price: 0 }] }];
  const changed = await request('PATCH', '/menus/items/' + item.id, { modifiers: valid, expectedModifiers: item.modifiers });
  assert.equal(changed.status, 200, JSON.stringify(await changed.clone().json()));
  const stale = await request('PATCH', '/menus/items/' + item.id, { modifiers: [], expectedModifiers: item.modifiers });
  assert.equal(stale.status, 409);
  assert.deepEqual((await db.menuItem.findUniqueOrThrow({ where: { id: item.id } })).modifiers, JSON.stringify(valid));
  await db.menuItem.update({ where: { id: item.id }, data: { modifiers: Prisma.JsonNull } });
  const repairNull = await request('PATCH', '/menus/items/' + item.id, { modifiers: valid, expectedModifiers: null });
  assert.equal(repairNull.status, 200, JSON.stringify(await repairNull.clone().json()));
  assert.equal((await request('PATCH', '/menus/items/' + item.id, { modifiers: [], expectedModifiers: null })).status, 409);

  const other = await db.restaurant.create({ data: {
    name: 'Other', planExpiresAt: new Date(Date.now() + 86400000),
    menus: { create: { categories: { create: { name: 'Other category', items: { create: { name: 'Other item', price: 100, modifiers: Prisma.JsonNull } } } } } },
  }, include: { menus: { include: { categories: { include: { items: true } } } } } });
  const otherItem = other.menus[0].categories[0].items[0];
  assert.equal((await request('PATCH', '/menus/items/' + otherItem.id, { modifiers: valid, expectedModifiers: null })).status, 404);
  assert.equal((await db.menuItem.findUniqueOrThrow({ where: { id: otherItem.id } })).modifiers, null);
});
