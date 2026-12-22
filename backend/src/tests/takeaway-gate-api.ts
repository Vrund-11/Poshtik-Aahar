import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { serve } from '@hono/node-server';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { makeOrderAccessKey } from '../lib/orderAccess';
import { takeawayRouter } from '../modules/takeaway/takeaway.controller';

test('online takeaway draft is hidden, cannot be manually settled, and retry key leaks no tracker', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_takeaway_gate_ci');
  assert.equal(process.env.NODE_ENV, 'test');

  const restaurant = await db.restaurant.create({
    data: {
      name: 'Takeaway gate ' + randomUUID(), planExpiresAt: new Date(Date.now() + 86400_000),
      staff: { create: { name: 'Owner', role: 'OWNER', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' } },
      menus: { create: { categories: { create: { name: 'Meals', items: { create: { name: 'Thali', price: 100 } } } } } },
    },
    include: { staff: true, menus: { include: { categories: { include: { items: true } } } } },
  });
  const customer = await db.customer.create({
    data: { name: 'Private guest', phone: '9' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0') },
  });
  const item = restaurant.menus[0].categories[0].items[0];
  const retryKey = randomUUID();
  const order = await db.order.create({
    data: {
      restaurantId: restaurant.id, customerId: customer.id, type: 'TAKEAWAY',
      source: 'TAKEAWAY_ONLINE', subtotal: 100, totalAmount: 100,
      paymentStatus: 'PENDING', gatewayOrderId: 'fm_' + randomUUID(),
      clientIdempotencyKey: retryKey,
      items: { create: { menuItemId: item.id, name: item.name, quantity: 1, unitPrice: 100, totalPrice: 100 } },
    },
  });
  const server = serve({ fetch: takeawayRouter.fetch, hostname: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  t.after(async () => {
    server.close();
    await db.paymentRefund.deleteMany({ where: { orderId: order.id } });
    await db.order.delete({ where: { id: order.id } });
    await db.restaurant.delete({ where: { id: restaurant.id } });
    await db.customer.delete({ where: { id: customer.id } });
    await db.$disconnect();
  });
  const base = 'http://127.0.0.1:' + address.port;
  const staff = restaurant.staff[0];
  const token = signAccessToken({
    userId: staff.id, restaurantId: restaurant.id, email: staff.email, role: 'OWNER',
  }, '2m');
  const staffHeaders = { Authorization: 'Bearer ' + token };
  const call = async (path: string, method = 'GET', body?: object, authenticated = true) => {
    const response = await fetch(base + path, {
      method, headers: { ...(authenticated ? staffHeaders : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json() };
  };

  await db.paymentRefund.createMany({ data: [
    { restaurantId: restaurant.id, orderId: order.id, paymentId: 'pay_refund1', amountPaise: 2500,
      idempotencyKey: randomUUID(), requestBody: '{}', state: 'PROCESSED', reason: 'Test refund reason', requestedById: staff.id },
    { restaurantId: restaurant.id, orderId: order.id, paymentId: 'pay_refund1', amountPaise: 1000,
      idempotencyKey: randomUUID(), requestBody: '{}', state: 'UNKNOWN', reason: 'Test refund reason', requestedById: staff.id },
  ] });
  const unauthorized = await call('/' + order.id, 'GET', undefined, false);
  assert.equal(unauthorized.status, 401);
  assert.equal(JSON.stringify(unauthorized.data).includes('refundSummary'), false);
  const badKey = await call('/' + order.id + '?key=wrong', 'GET', undefined, false);
  assert.equal(badKey.status, 401);
  const guest = await call('/' + order.id + '?key=' + encodeURIComponent(makeOrderAccessKey(order.id)), 'GET', undefined, false);
  assert.equal(guest.status, 200);
  assert.deepEqual(guest.data.data.refundSummary, { processedPaise: 2500, checking: true, failed: false });
  assert.equal(JSON.stringify(guest.data.data.refundSummary).includes('pay_refund1'), false);

  const list = await call('/restaurant/' + restaurant.id);
  assert.equal(list.status, 200);
  assert.equal(list.data.data.some((entry: { id: string }) => entry.id === order.id), false);
  assert.equal((await call('/' + order.id + '/accept', 'PATCH')).status, 409);
  assert.equal((await call('/' + order.id + '/reject', 'PATCH')).status, 409);
  const replay = await call('/', 'POST', {
    restaurantId: restaurant.id, items: [{ menuItemId: item.id, quantity: 1 }],
    clientIdempotencyKey: retryKey,
  }, false);
  assert.equal(replay.status, 409);
  assert.equal(JSON.stringify(replay.data).includes(customer.phone), false);
  assert.equal(JSON.stringify(replay.data).includes(order.id), false);
  assert.equal(JSON.stringify(replay.data).includes('orderAccessKey'), false);

  await db.order.update({ where: { id: order.id }, data: { status: 'PREPARING' } });
  assert.equal((await call('/' + order.id + '/ready', 'PATCH')).status, 409);
  assert.equal((await call('/' + order.id + '/paid', 'PATCH', { method: 'CASH' })).status, 409);
  await db.order.update({
    where: { id: order.id }, data: { status: 'RECEIVED', paymentStatus: 'CONFIRMED' },
  });
  assert.equal((await call('/' + order.id + '/accept', 'PATCH')).status, 200);
  assert.equal((await call('/' + order.id + '/paid', 'PATCH', { method: 'CASH' })).status, 409);

  const counterOrder = await db.order.create({
    data: {
      restaurantId: restaurant.id, customerId: customer.id, type: 'TAKEAWAY',
      source: 'TAKEAWAY_ONLINE', status: 'RECEIVED',
      subtotal: 100, totalAmount: 100,
      items: { create: { menuItemId: item.id, name: item.name, quantity: 1, unitPrice: 100, totalPrice: 100 } },
    },
  });
  assert.equal((await call('/' + counterOrder.id + '/accept', 'PATCH')).status, 200);
  assert.equal((await call('/' + counterOrder.id + '/ready', 'PATCH')).status, 200);
  const pickup = await call('/' + counterOrder.id + '/paid', 'PATCH', { method: 'CASH' });
  assert.equal(pickup.status, 200);
  assert.equal((await db.payment.findUniqueOrThrow({ where: { orderId: counterOrder.id } })).status, 'CONFIRMED');
  const completed = await call('/restaurant/' + restaurant.id);
  assert.equal(completed.data.data.some((entry: { id: string; status: string }) =>
    entry.id === counterOrder.id && entry.status === 'DELIVERED'), true);
  await db.payment.deleteMany({ where: { orderId: counterOrder.id } });
  await db.order.delete({ where: { id: counterOrder.id } });
});
