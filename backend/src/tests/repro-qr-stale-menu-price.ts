// Isolated regression for QR menu snapshot changes and locked writer contention.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { OrderRepository } from '../modules/order/order.repository';
import { OrderService } from '../modules/order/order.service';

test('QR order rejects stale menu prices and returns a retryable error on writer contention', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_repro_stale_price');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => db.$disconnect());

  const restaurant = await db.restaurant.create({
    data: {
      name: 'Stale price fixture', allowDineIn: true, planExpiresAt: new Date(Date.now() + 86400000),
      branches: { create: { name: 'Main', address: 'Test', floors: { create: {
        name: 'Floor', tables: { create: { number: 1, capacity: 2, status: 'SEATED' } },
      } } } },
      menus: { create: { categories: { create: { name: 'Food', items: { create: { name: 'Dish', price: 50 } } } } } },
    },
    include: {
      branches: { include: { floors: { include: { tables: true } } } },
      menus: { include: { categories: { include: { items: true } } } },
    },
  });
  const table = restaurant.branches[0].floors[0].tables[0];
  const item = restaurant.menus[0].categories[0].items[0];
  const session = await db.tableSession.create({ data: { tableId: table.id, verifyCode: '00', status: 'ACTIVE' } });
  const original = OrderRepository.findTaxConfig;
  OrderRepository.findTaxConfig = async restaurantId => {
    // placeOrder has already loaded menu prices; the write commits before order creation.
    await db.menuItem.update({ where: { id: item.id }, data: { price: 100 } });
    return original.call(OrderRepository, restaurantId);
  };
  t.after(() => { OrderRepository.findTaxConfig = original; });
  const request = () => OrderService.placeOrder({ guestToken: session.guestToken }, {
    sessionId: session.id, items: [{ menuItemId: item.id, quantity: 1 }], clientIdempotencyKey: randomUUID(),
  });
  await assert.rejects(request(), /Menu changed/);
  assert.equal(await db.order.count({ where: { sessionId: session.id } }), 0);
  OrderRepository.findTaxConfig = original;
  const order = await request();
  assert.equal(Number(order.items[0].unitPrice), 100);
  assert.equal(Number(order.subtotal), 100);

  let release!: () => void;
  let acquired!: () => void;
  const locked = new Promise<void>(resolve => { acquired = resolve; });
  const proceed = new Promise<void>(resolve => { release = resolve; });
  const writer = db.$transaction(async tx => {
    await tx.menuItem.update({ where: { id: item.id }, data: { price: 150 } });
    acquired();
    await proceed;
  }, { timeout: 15000 });
  await locked;
  try {
    await assert.rejects(request(), /Menu is being updated/);
    assert.equal(await db.order.count({ where: { sessionId: session.id } }), 1);
  } finally { release(); await writer; }
});
