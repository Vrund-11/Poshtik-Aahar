import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { serve } from '@hono/node-server';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { inventoryRouter } from '../modules/inventory/inventory.controller';

const enabled = process.env.ALLOW_SEEDED_DB_TESTS === 'true' && process.env.NODE_ENV !== 'production';

test('recipe replacement isolates restaurants and preserves both recipes on rejection', { skip: !enabled }, async t => {
  const host = new URL(process.env.DATABASE_URL || '').hostname;
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(host), 'Use an isolated local PostgreSQL database');

  const server = serve({ fetch: inventoryRouter.fetch, hostname: '127.0.0.1', port: 0 });
  const ids: string[] = [];
  t.after(async () => {
    server.close();
    try {
      await db.restaurant.deleteMany({ where: { id: { in: ids } } });
    } finally {
      await db.$disconnect();
    }
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  async function fixture(role: 'MANAGER' | 'OWNER') {
    const unique = randomUUID();
    const restaurant = await db.restaurant.create({
      data: {
        name: 'Recipe test ' + unique,
        planExpiresAt: new Date(Date.now() + 86400_000),
        staff: { create: { name: 'Test', role, email: unique + '@example.invalid', passwordHash: 'disabled' } },
        menus: { create: { categories: { create: {
          name: 'Meals', items: { create: { name: 'Test meal', price: 100 } },
        } } } },
        rawMaterials: { create: { name: 'Test ingredient', unit: 'kg' } },
      },
      include: {
        staff: true, rawMaterials: true,
        menus: { include: { categories: { include: { items: true } } } },
      },
    });
    ids.push(restaurant.id);
    const [actor] = restaurant.staff;
    const token = signAccessToken({ userId: actor.id, restaurantId: restaurant.id, email: actor.email, role }, '2m');
    const item = restaurant.menus[0].categories[0].items[0].id;
    const ingredient = restaurant.rawMaterials[0].id;
    await db.menuItemRecipe.create({ data: { menuItemId: item, rawMaterialId: ingredient, qtyPerServing: 0.25 } });
    return { item, ingredient, token };
  }

  const a = await fixture('MANAGER');
  const b = await fixture('OWNER');
  const snapshot = () => db.menuItemRecipe.findMany({
    where: { menuItemId: { in: [a.item, b.item] } }, orderBy: { id: 'asc' },
  });
  const base = 'http://127.0.0.1:' + address.port + '/recipes/';
  const save = async (token: string, item: string, ids: string[]) => {
    const response = await fetch(base + item, {
      method: 'PUT', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ingredients: ids.map(rawMaterialId => ({ rawMaterialId, qtyPerServing: 0.75 })) }),
    });
    await response.arrayBuffer();
    return response.status;
  };
  const before = await snapshot();
  assert.equal(await save(a.token, b.item, []), 404);
  assert.equal(await save(b.token, a.item, [b.ingredient]), 404);
  assert.equal(await save(a.token, a.item, [a.ingredient, b.ingredient]), 400);
  assert.equal(await save(a.token, a.item, [a.ingredient, a.ingredient]), 400);
  assert.deepEqual(await snapshot(), before, 'All rejected edits must preserve both original recipes');

  assert.equal(await save(a.token, a.item, [a.ingredient]), 200);
  assert.equal((await snapshot()).find(r => r.menuItemId === a.item)?.qtyPerServing.toFixed(2), '0.75');
  assert.equal(await save(a.token, a.item, []), 200);
  assert.deepEqual(await snapshot(), before.filter(r => r.menuItemId === b.item));
});
