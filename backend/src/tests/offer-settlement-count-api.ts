import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { TableService } from '../modules/table/table.service';

test('settled table offer is counted once including idempotent replay', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_offer_settlement_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const restaurant = await db.restaurant.create({
    data: {
      name: 'Offer settlement test', planExpiresAt: new Date(Date.now() + 86400000),
      staff: { create: { name: 'Owner', role: 'OWNER', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' } },
      branches: { create: { name: 'Main', address: 'Test', floors: { create: {
        name: 'Floor', tables: { create: { number: 1, capacity: 2, status: 'SEATED' } },
      } } } },
      menus: { create: { name: 'Main', categories: { create: { name: 'Food',
        items: { create: { name: 'Dish', price: 100 } },
      } } } },
    },
    include: { staff: true, branches: { include: { floors: { include: { tables: true } } } },
      menus: { include: { categories: { include: { items: true } } } } },
  });
  const table = restaurant.branches[0].floors[0].tables[0];
  const item = restaurant.menus[0].categories[0].items[0];
  const session = await db.tableSession.create({ data: { tableId: table.id, verifyCode: '00', status: 'ACTIVE' } });
  await db.order.create({ data: {
    sessionId: session.id, restaurantId: restaurant.id, type: 'DINE_IN', subtotal: 100, totalAmount: 100,
    items: { create: { menuItemId: item.id, name: item.name, quantity: 1, unitPrice: 100, totalPrice: 100 } },
  } });
  const offer = await db.offer.create({ data: {
    restaurantId: restaurant.id, title: 'Test offer', discountType: 'PERCENT', discountValue: 10,
  } });
  const key = randomUUID();
  const owner = restaurant.staff[0];
  const first = await TableService.confirmPayment(session.id, owner.id, { clientIdempotencyKey: key }, 'OWNER');
  assert.equal(Number((await db.tableSession.findUniqueOrThrow({ where: { id: session.id } })).discountAmount), 10);
  assert.equal((await db.offer.findUniqueOrThrow({ where: { id: offer.id } })).ordersApplied, 1);
  const replay = await TableService.confirmPayment(session.id, owner.id, { clientIdempotencyKey: key }, 'OWNER');
  assert.equal(replay.invoiceNumber, first.invoiceNumber);
  assert.equal((await db.offer.findUniqueOrThrow({ where: { id: offer.id } })).ordersApplied, 1);
});
