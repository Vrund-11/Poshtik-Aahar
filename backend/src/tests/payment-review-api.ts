import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { serve } from '@hono/node-server';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { paymentRouter } from '../modules/payment/payment.controller';

test('payment review queue is limited to active owner/manager and their restaurant', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_payment_review_ci');
  assert.equal(process.env.NODE_ENV, 'test');

  const makeRestaurant = () => db.restaurant.create({
    data: {
      name: 'Review test ' + randomUUID(),
      planExpiresAt: new Date(Date.now() + 86400_000),
      staff: { create: [
        { name: 'Owner', role: 'OWNER', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' },
        { name: 'Chef', role: 'CHEF', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' },
      ] },
    },
    include: { staff: true },
  });
  const [one, two] = await Promise.all([makeRestaurant(), makeRestaurant()]);
  const createAttempt = async (restaurantId: string, state: string) => {
    const order = await db.order.create({
      data: { restaurantId, type: 'TAKEAWAY', source: 'TAKEAWAY_ONLINE', subtotal: 50, totalAmount: 50 },
    });
    await db.paymentAttempt.create({
      data: {
        receipt: 'review_' + randomUUID(), orderId: order.id, requestHash: randomUUID(),
        merchantKeyHash: randomUUID(), state, reason: 'test review',
      },
    });
    return order;
  };
  const [visible, foreign, settled] = await Promise.all([
    createAttempt(one.id, 'REVIEW'),
    createAttempt(two.id, 'REVIEW'),
    createAttempt(one.id, 'CONFIRMED'),
  ]);

  const server = serve({ fetch: paymentRouter.fetch, hostname: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  t.after(async () => {
    server.close();
    await db.order.deleteMany({ where: { id: { in: [visible.id, foreign.id, settled.id] } } });
    await db.restaurant.deleteMany({ where: { id: { in: [one.id, two.id] } } });
    await db.$disconnect();
  });
  const base = 'http://127.0.0.1:' + address.port;
  const token = (staff: typeof one.staff[number], restaurantId: string) =>
    signAccessToken({ userId: staff.id, restaurantId, email: staff.email, role: staff.role }, '2m');
  const get = async (bearer?: string) => {
    const response = await fetch(base + '/review', {
      headers: bearer ? { Authorization: 'Bearer ' + bearer } : {},
    });
    return { status: response.status, body: await response.json() };
  };
  assert.equal((await get()).status, 401);
  assert.equal((await get(token(one.staff[1], one.id))).status, 403);
  const owner = await get(token(one.staff[0], one.id));
  assert.equal(owner.status, 200);
  assert.deepEqual(owner.body.data.map((row: { orderId: string }) => row.orderId), [visible.id]);
  const otherOwner = await get(token(two.staff[0], two.id));
  assert.deepEqual(otherOwner.body.data.map((row: { orderId: string }) => row.orderId), [foreign.id]);

  await db.staff.update({ where: { id: one.staff[0].id }, data: { isActive: false } });
  assert.equal((await get(token(one.staff[0], one.id))).status, 403);
});
