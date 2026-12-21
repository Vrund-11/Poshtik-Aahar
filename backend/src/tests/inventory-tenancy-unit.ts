import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '@foodmart/database';
import { inventoryRouter } from '../modules/inventory/inventory.controller';
import { InventoryService } from '../modules/inventory/inventory.service';
import { signAccessToken } from '../lib/jwt';

// No real database writes. Exercise the HTTP route, including token and body validation.
function stub(t: TestContext, target: object, key: string, replacement: unknown) {
  // Prisma delegates expose calls through a proxy, not own method descriptors.
  const previous = Reflect.get(target, key);
  Reflect.set(target, key, replacement);
  t.after(() => { Reflect.set(target, key, previous); });
}

function fixture(t: TestContext) {
  const actor = { restaurantId: 'A', role: 'MANAGER', isActive: true };
  stub(t, db.staff, 'findUnique', async () => actor);
  const writes: string[] = [];
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray, ...values: string[]) => {
      assert.match(sql.join('?'), /"MenuItem".*"MenuCategory".*"Menu".*"restaurantId"/s);
      return values.includes('item-A') && values.includes('A') ? [{ id: 'item-A' }] : [];
    },
    rawMaterial: {
      count: async ({ where }: { where: { restaurantId: string; id: { in: string[] } } }) =>
        where.restaurantId === 'A' ? where.id.in.filter(id => id === 'material-A').length : 0,
    },
    menuItemRecipe: {
      deleteMany: async () => writes.push('delete'),
      createMany: async () => writes.push('create'),
    },
  };
  stub(t, db, '$transaction', async (fn: (client: typeof tx) => unknown) => fn(tx));
  const token = signAccessToken({ userId: 'manager', email: 'inventory@example.invalid', role: actor.role });
  const save = (menuItem: string, ids: string[]) => inventoryRouter.request('/recipes/' + menuItem, {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ingredients: ids.map(rawMaterialId => ({ rawMaterialId, qtyPerServing: 1 })) }),
  });
  return { save, writes };
}

test('another restaurant’s recipe cannot be cleared or replaced', async t => {
  const { save, writes } = fixture(t);
  assert.equal((await save('item-B', [])).status, 404);
  assert.equal((await save('item-B', ['material-A'])).status, 404);
  assert.deepEqual(writes, []);
});

test('a foreign ingredient or repeated ingredient rejects the entire recipe before deletion', async t => {
  const { save, writes } = fixture(t);
  assert.equal((await save('item-A', ['material-A', 'material-B'])).status, 400);
  assert.equal((await save('item-A', ['material-A', 'material-A'])).status, 400);
  assert.deepEqual(writes, []);
});

test('a local recipe can still be saved and cleared', async t => {
  const { save, writes } = fixture(t);
  assert.equal((await save('item-A', ['material-A'])).status, 200);
  assert.equal((await save('item-A', [])).status, 200);
  assert.deepEqual(writes, ['delete', 'create', 'delete']);
});

test('forecast excludes previously mismatched recipes from other restaurants', async t => {
  stub(t, db.order, 'findMany', async () => [{
    createdAt: new Date(Date.now() - 6 * 86400_000),
    items: [{ menuItemId: 'item-A', name: 'Dish', quantity: 2 }],
  }]);
  stub(t, db.menuItemRecipe, 'findMany', async ({ where }: any) => {
    assert.equal(where.rawMaterial.restaurantId, 'A');
    assert.equal(where.menuItem.category.menu.restaurantId, 'A');
    return [];
  });
  const forecast = await InventoryService.getTomorrowPrepForecast('A');
  assert.ok(forecast.dishes.length);
  assert.deepEqual(forecast.materialsNeeded, []);
});
