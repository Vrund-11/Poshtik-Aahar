import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { OrderService } from '../modules/order/order.service';
import { OrderRepository } from '../modules/order/order.repository';
import { TableService } from '../modules/table/table.service';

test('QR guest phone stays contact data and never changes session account ownership', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_guest_identity_qr_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const phone = '9876543210';
  const customer = await db.customer.create({ data: { name: 'Private account', phone } });
  const restaurant = await db.restaurant.create({
    data: {
      name: 'Guest identity test', allowDineIn: true, planExpiresAt: new Date(Date.now() + 86400000),
      branches: { create: { name: 'Main', address: 'Test', floors: { create: {
        name: 'Floor', tables: { create: [{ number: 1, capacity: 2 }, { number: 2, capacity: 2 }] },
      } } } },
      menus: { create: { categories: { create: { name: 'Food', items: { create: { name: 'Dish', price: 50 } } } } } },
    },
    include: { branches: { include: { floors: { include: { tables: { orderBy: { number: 'asc' } } } } } },
      menus: { include: { categories: { include: { items: true } } } } },
  });
  const [first, second] = restaurant.branches[0].floors[0].tables;
  const item = restaurant.menus[0].categories[0].items[0];
  const started = await TableService.initiateSession(first.qrCode, undefined, { guestName: 'Guest', guestPhone: phone });
  const guestSession = await db.tableSession.findUniqueOrThrow({ where: { id: started.session.id } });
  assert.equal(guestSession.customerId, null);
  assert.equal(guestSession.guestPhone, phone);
  if (guestSession.status !== 'ACTIVE') await db.tableSession.update({ where: { id: guestSession.id }, data: { status: 'ACTIVE' } });
  const attached = await TableService.attachGuestProfile(guestSession.id, 'Guest', phone, { guestToken: guestSession.guestToken });
  assert.equal(attached.customerId, null);
  const order = await OrderService.placeOrder({ guestToken: guestSession.guestToken }, {
    sessionId: guestSession.id, items: [{ menuItemId: item.id, quantity: 1 }],
    guestName: 'Guest', guestPhone: phone, clientIdempotencyKey: randomUUID(),
  });
  assert.equal(order.customerId, null);
  assert.equal((await db.tableSession.findUniqueOrThrow({ where: { id: guestSession.id } })).customerId, null);
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: customer.id } })).name, 'Private account');

  const owned = await db.tableSession.create({ data: {
    tableId: second.id, customerId: customer.id, verifyCode: '00', status: 'ACTIVE',
  } });
  const otherPhone = '9123456780';
  const ownedOrder = await OrderService.placeOrder({ userId: customer.id }, {
    sessionId: owned.id, items: [{ menuItemId: item.id, quantity: 1 }],
    guestPhone: otherPhone, clientIdempotencyKey: randomUUID(),
  });
  assert.equal(ownedOrder.customerId, customer.id);
  assert.equal((await db.tableSession.findUniqueOrThrow({ where: { id: owned.id } })).customerId, customer.id);

  const guestOnOwned = await OrderService.placeOrder({ guestToken: owned.guestToken }, {
    sessionId: owned.id, items: [{ menuItemId: item.id, quantity: 1 }],
    guestPhone: phone, clientIdempotencyKey: randomUUID(),
  });
  assert.equal(guestOnOwned.customerId, null);
  assert.equal((await db.tableSession.findUniqueOrThrow({ where: { id: owned.id } })).customerId, customer.id);

  await db.tableSession.update({ where: { id: guestSession.id }, data: { status: 'CLOSED' } });
  await assert.rejects(TableService.attachGuestProfile(guestSession.id, 'Changed', phone,
    { guestToken: guestSession.guestToken }), /no longer active/i);
  await assert.rejects(OrderRepository.createOrderTransaction({
    sessionId: guestSession.id, restaurantId: restaurant.id, type: 'DINE_IN', source: 'QR_GUEST',
    status: 'RECEIVED', roundNumber: 1, subtotal: 50, taxAmount: 0, cgstAmount: 0,
    sgstAmount: 0, totalAmount: 50,
  }, [], first.id, null, { guestName: 'Changed', guestPhone: '9000000000' }), /no longer active/i);
  const closed = await db.tableSession.findUniqueOrThrow({ where: { id: guestSession.id } });
  assert.equal(closed.guestName, 'Guest');
  assert.equal(closed.guestPhone, phone);
});
