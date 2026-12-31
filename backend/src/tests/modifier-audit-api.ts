import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { db } from '@foodmart/database';

test('audit reports only invalid item IDs for the requested restaurant without writes', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_modifier_audit_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => db.$disconnect());
  const createRestaurant = (name: string) => db.restaurant.create({
    data: { name, planExpiresAt: new Date(Date.now() + 86400000), menus: { create: { categories: { create: {
      name: 'Secret category', items: { create: [
        { name: 'Secret valid item', price: 100, modifiers: JSON.stringify([{ name: 'Required', required: true, options: [{ name: 'A', price: 0 }] }]) },
        { name: 'Secret invalid item', price: 100, modifiers: JSON.stringify([{ name: 'Broken', maxSelections: 0, options: [{ name: 'A', price: 0 }] }]) },
      ] },
    } } } } },
    include: { menus: { include: { categories: { include: { items: true } } } } },
  });
  const first = await createRestaurant('Secret restaurant');
  const second = await createRestaurant('Other private restaurant');
  const items = first.menus[0].categories[0].items;
  const before = await db.menuItem.findMany({ where: { id: { in: items.map(i => i.id) } }, orderBy: { id: 'asc' } });
  const output = execFileSync(process.execPath, [require.resolve('tsx/cli'), 'backend/src/scripts/audit-modifiers.ts', '--restaurant', first.id], { encoding: 'utf8', env: process.env });
  const lines = output.trim().split(/\r?\n/).map(line => JSON.parse(line));
  const invalid = items.find(i => i.name === 'Secret invalid item')!;
  assert.deepEqual(lines[0], { itemId: invalid.id, result: 'invalid' });
  assert.equal(lines[1].scanned, 2);
  assert.equal(lines[1].invalid, 1);
  assert.ok(!output.includes('Secret') && !output.includes(second.menus[0].categories[0].items[1].id));
  const after = await db.menuItem.findMany({ where: { id: { in: items.map(i => i.id) } }, orderBy: { id: 'asc' } });
  assert.deepEqual(after, before);
});
