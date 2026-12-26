import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { loyaltyRouter } from '../modules/loyalty/loyalty.controller';

// Run only on the dedicated disposable local test database.
test('customer self-service scopes exports and deactivates profile and sessions', async () => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_loyalty_self_service_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  const id = randomUUID();
  const restaurant = await db.restaurant.create({ data: { name: 'Test', planExpiresAt: new Date(Date.now()+86400000) } });
  const customer = await db.customer.create({ data: { name: 'Diner', phone: id, email: id+'@example.invalid', passwordHash: 'test' } });
  const other = await db.customer.create({ data: { name: 'Other', phone: randomUUID() } });
  const order = await db.order.create({ data: { restaurantId: restaurant.id, customerId: customer.id, type: 'TAKEAWAY', subtotal: 10, totalAmount: 10 } });
  const otherOrder = await db.order.create({ data: { restaurantId: restaurant.id, customerId: other.id, type: 'TAKEAWAY', subtotal: 20, totalAmount: 20 } });
  const reward = await db.rewardCode.create({ data: { code: id, restaurantId: restaurant.id, customerId: customer.id, sourceType: 'TEST', title: 'Test', rewardType: 'FIXED' } });
  await db.customerSession.create({ data: { customerId: customer.id, refreshToken: id, expiresAt: new Date(Date.now()+86400000) } });
  const token = signAccessToken({ userId: customer.id, email: customer.email! });
  const staff = signAccessToken({ userId: customer.id, email: customer.email!, role: 'OWNER' });
  const req = (path: string, method = 'GET', access?: string) => loyaltyRouter.request(path, {
    method, headers: access ? { authorization: 'Bearer '+access } : {},
  });
  try {
    assert.equal((await req('/me/export')).status, 401);
    assert.equal((await req('/me/export', 'GET', staff)).status, 403);
    assert.equal((await req('/me', 'DELETE', staff)).status, 403);
    const exported = await req('/me/export', 'GET', token);
    assert.equal(exported.status, 200);
    const json: any = await exported.json();
    assert.equal(json.data.customer.id, customer.id);
    assert.deepEqual(json.data.customer.orders.map((o: any) => o.id), [order.id]);
    assert.ok(!JSON.stringify(json).includes(otherOrder.id));
    const deleted = await req('/me', 'DELETE', token);
    assert.equal(deleted.status, 200);
    const cookies = deleted.headers.get('set-cookie') || '';
    assert.match(cookies, /foodmood_token=/);
    assert.match(cookies, /customerRefreshToken=/);
    const row = await db.customer.findUniqueOrThrow({ where: { id: customer.id } });
    assert.equal(row.isActive, false);
    assert.equal(row.email, null);
    assert.equal(row.passwordHash, null);
    assert.notEqual(row.phone, id);
    assert.equal(await db.customerSession.count({ where: { customerId: customer.id } }), 0);
    assert.equal((await db.rewardCode.findUniqueOrThrow({ where: { id: reward.id } })).status, 'EXPIRED');
    assert.equal(Number((await db.order.findUniqueOrThrow({ where: { id: order.id } })).totalAmount), 10);
    assert.equal((await req('/me/export', 'GET', token)).status, 404);
    assert.equal((await req('/me', 'DELETE', token)).status, 404);
    assert.equal((await db.customer.findUniqueOrThrow({ where: { id: other.id } })).isActive, true);
  } finally {
    await db.$disconnect();
  }
});
