import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { OrderService } from '../modules/order/order.service';
import { OrderRepository } from '../modules/order/order.repository';
import { TableService } from '../modules/table/table.service';

// Config changes after quote must reject before the QR order is committed.
test('QR order rejects stale taxes after config insertion or update', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_qr_stale_tax_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });
  const restaurant = await db.restaurant.create({ data: {
    name: 'Stale tax', allowDineIn: true, planExpiresAt: new Date(Date.now()+86400000),
    branches: { create: { name: 'Main', address: 'Test', floors: { create: {
      name: 'Floor', tables: { create: { number: 1, capacity: 2 } },
    } } } },
    menus: { create: { categories: { create: { name: 'Food', items: { create: { name: 'Dish', price: 100 } } } } } },
  }, include: {
    branches: { include: { floors: { include: { tables: true } } } },
    menus: { include: { categories: { include: { items: true } } } },
  } });
  const table = restaurant.branches[0].floors[0].tables[0];
  const item = restaurant.menus[0].categories[0].items[0];
  const started = await TableService.initiateSession(table.qrCode);
  const session = await db.tableSession.findUniqueOrThrow({ where: { id: started.session.id } });
  if (session.status !== 'ACTIVE') await db.tableSession.update({ where: { id: session.id }, data: { status: 'ACTIVE' } });
  const original = OrderRepository.findTaxConfig;
  let mode: 'insert' | 'update' = 'insert';
  OrderRepository.findTaxConfig = async id => {
    const snapshot = await original.call(OrderRepository, id);
    if (mode === 'insert') await db.taxConfig.create({ data: {
      restaurantId: id, isActive: true, gstPercent: 10, cgstPercent: 5, sgstPercent: 5,
    } });
    else await db.taxConfig.update({ where: { restaurantId: id }, data: {
      gstPercent: 20, cgstPercent: 10, sgstPercent: 10,
    } });
    return snapshot;
  };
  try {
    const place = () => OrderService.placeOrder({ guestToken: session.guestToken }, {
      sessionId: session.id, items: [{ menuItemId: item.id, quantity: 1 }], clientIdempotencyKey: randomUUID(),
    });
    await assert.rejects(place(), /Tax settings changed/);
    assert.equal(await db.order.count({ where: { sessionId: session.id } }), 0);
    assert.equal(Number((await db.taxConfig.findUniqueOrThrow({ where: { restaurantId: restaurant.id } })).gstPercent), 10);
    mode = 'update';
    await assert.rejects(place(), /Tax settings changed/);
    assert.equal(await db.order.count({ where: { sessionId: session.id } }), 0);
    assert.equal(Number((await db.taxConfig.findUniqueOrThrow({ where: { restaurantId: restaurant.id } })).gstPercent), 20);
  } finally {
    OrderRepository.findTaxConfig = original;
  }
});
