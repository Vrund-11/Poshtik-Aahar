import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { OrderService } from '../modules/order/order.service';
import { OrderRepository } from '../modules/order/order.repository';

test('counter phone is contact data, not customer authentication', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_pos_guest_identity_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const phone = '9876543210';
  const customer = await db.customer.create({ data: { name: 'Private account', phone } });
  const restaurant = await db.restaurant.create({
    data: {
      name: 'Counter identity test', allowDineIn: true, allowTakeaway: true,
      planExpiresAt: new Date(Date.now() + 86400000),
      staff: { create: { name: 'Owner', role: 'OWNER', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' } },
      branches: { create: { name: 'Main', address: 'Test', floors: { create: {
        name: 'Floor', tables: { create: [{ number: 1, capacity: 2 }, { number: 2, capacity: 2 }] },
      } } } },
      menus: { create: { categories: { create: { name: 'Food', items: { create: { name: 'Dish', price: 50 } } } } } },
    },
    include: { staff: true, branches: { include: { floors: { include: { tables: { orderBy: { number: 'asc' } } } } } },
      menus: { include: { categories: { include: { items: true } } } } },
  });
  const [first, second] = restaurant.branches[0].floors[0].tables;
  const item = restaurant.menus[0].categories[0].items[0];
  const staffId = restaurant.staff[0].id;
  const base = { restaurantId: restaurant.id, items: [{ menuItemId: item.id, quantity: 1 }] };
  const key = randomUUID();
  const order = await OrderService.placeCounterOrder(staffId, {
    ...base, orderType: 'DINE_IN', tableId: first.id, customerName: 'Counter guest', customerPhone: phone,
    clientIdempotencyKey: key,
  });
  const session = await db.tableSession.findFirstOrThrow({ where: { tableId: first.id } });
  assert.equal(session.customerId, null);
  assert.equal(session.guestName, 'Counter guest');
  assert.equal(session.guestPhone, phone);
  assert.equal(order.customerId, null);
  const retry = await OrderService.placeCounterOrder(staffId, {
    ...base, orderType: 'DINE_IN', tableId: first.id, clientIdempotencyKey: key,
  });
  assert.equal(retry.id, order.id);

  const active = await db.tableSession.create({ data: {
    tableId: second.id, customerId: customer.id, verifyCode: '00', status: 'ACTIVE',
  } });
  const ownedOrder = await OrderService.placeCounterOrder(staffId, {
    ...base, orderType: 'DINE_IN', tableId: second.id, customerName: 'Another guest', customerPhone: '9123456780',
  });
  assert.equal(ownedOrder.customerId, customer.id);
  const updated = await db.tableSession.findUniqueOrThrow({ where: { id: active.id } });
  assert.equal(updated.customerId, customer.id);
  assert.equal(updated.guestPhone, '9123456780');

  const takeaway = await OrderService.placeCounterOrder(staffId, {
    ...base, orderType: 'TAKEAWAY', customerName: 'Counter guest', customerPhone: phone,
  });
  assert.equal(takeaway.customerId, null);
  assert.equal((takeaway as any).guestContact, undefined);
  const stored = await db.order.findUniqueOrThrow({ where: { id: takeaway.id }, include: { guestContact: true } });
  assert.equal(stored.guestContact?.phone, phone);
  assert.equal(stored.orderedByName, 'Counter guest');
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: customer.id } })).name, 'Private account');

  await assert.rejects(OrderRepository.createOrderTransaction({
    sessionId: active.id, restaurantId: restaurant.id, type: 'DINE_IN', source: 'COUNTER_POS',
    status: 'RECEIVED', roundNumber: 1, subtotal: 50, taxAmount: 0, cgstAmount: 0,
    sgstAmount: 0, totalAmount: 50, clientIdempotencyKey: key,
  }, [], second.id, null, { guestName: 'Should roll back', guestPhone: '9000000000' }));
  const afterRollback = await db.tableSession.findUniqueOrThrow({ where: { id: active.id } });
  assert.equal(afterRollback.guestName, 'Another guest');
  assert.equal(afterRollback.guestPhone, '9123456780');
});
