import { test } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '@foodmart/database';
import { commitImportedMenu, parseUniversalMenuInput, importedMenuSchema } from '../modules/owner/menuImport.service';

test('imports preserve omitted modifiers, honor explicit clears and reject invalid batches', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_menu_import_modifiers_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => db.$disconnect());
  const restaurant = await db.restaurant.create({ data: {
    name: 'Import fixture', planExpiresAt: new Date(Date.now() + 86400000),
    menus: { create: { categories: { create: { name: 'Food', items: { create: {
      name: 'Meal', price: 100, modifiers: JSON.stringify([{ name: 'Size', options: [{ name: 'A', price: 2 }] }]),
    } } } } } },
  }, include: { menus: { include: { categories: { include: { items: true } } } } } });
  const menu = restaurant.menus[0];
  const item = menu.categories[0].items[0];
  const csv = parseUniversalMenuInput('Food,Meal,120,VEG');
  assert.equal(csv[0].items[0].modifiers, undefined);
  await commitImportedMenu(menu.id, csv, 'UPSERT');
  assert.deepEqual((await db.menuItem.findUniqueOrThrow({ where: { id: item.id } })).modifiers, item.modifiers);
  const json = parseUniversalMenuInput(JSON.stringify({ categories: [{ name: 'Food', items: [
    { name: 'Meal', price: 130, modifiers: [] }, { name: 'New', price: 50 },
  ] }] }));
  assert.deepEqual(json[0].items[0].modifiers, []);
  assert.equal(json[0].items[1].modifiers, undefined);
  await commitImportedMenu(menu.id, json, 'UPSERT');
  assert.equal((await db.menuItem.findUniqueOrThrow({ where: { id: item.id } })).modifiers, '[]');
  const created = await db.menuItem.findFirstOrThrow({ where: { categoryId: item.categoryId, name: 'New' } });
  assert.equal(created.modifiers, '[]');
  const invalid = importedMenuSchema.parse({ categories: [{ name: 'Other', items: [
    { name: 'Good', price: 20 }, { name: 'Bad', price: 30, modifiers: [{ name: 'Broken', maxSelections: 0, options: [{ name: 'A', price: 0 }] }] },
  ] }] });
  await assert.rejects(commitImportedMenu(menu.id, invalid.categories, 'UPSERT'), /Modifier configuration is invalid/);
  assert.equal(await db.menuCategory.count({ where: { menuId: menu.id, name: 'Other' } }), 0);
  assert.throws(() => parseUniversalMenuInput(JSON.stringify([{ name: 'Meal', price: 10, modifiers: 'broken' }])));
});
