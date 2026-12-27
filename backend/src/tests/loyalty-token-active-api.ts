import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { signLoyaltyToken } from '../lib/loyaltyEngine';
import { loyaltyRouter } from '../modules/loyalty/loyalty.controller';

// Run only on this disposable local database; drop it after the test.
test('deactivated customer loyalty tokens cannot reveal or redeem the wallet', async () => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_loyalty_token_active_ci');
  assert.equal(process.env.NODE_ENV, 'test');

  const restaurant = await db.restaurant.create({
    data: {
      name: 'Loyalty test',
      planExpiresAt: new Date(Date.now() + 86400000),
      branches: { create: { name: 'Main', address: 'Test',
        floors: { create: { name: 'Main', tables: { create: { number: 1, capacity: 2, status: 'SEATED' } } } } } },
    },
    include: { branches: { include: { floors: { include: { tables: true } } } } },
  });
  await db.loyaltyConfig.create({ data: { restaurantId: restaurant.id, isActive: true } });
  const customer = await db.customer.create({ data: { name: 'Diner', phone: randomUUID() } });
  await db.loyaltyAccount.create({ data: { customerId: customer.id, totalPoints: 100 } });
  const table = restaurant.branches[0].floors[0].tables[0];
  const session = await db.tableSession.create({
    data: { tableId: table.id, customerId: customer.id, verifyCode: '00', status: 'ACTIVE' },
  });
  await db.order.create({
    data: { restaurantId: restaurant.id, customerId: customer.id, sessionId: session.id,
      type: 'DINE_IN', subtotal: 100, totalAmount: 100 },
  });
  const token = signLoyaltyToken(customer.id, restaurant.id);
  const rewards = () => loyaltyRouter.request('/public-rewards?restaurantId=' + restaurant.id, {
    headers: { 'X-Loyalty-Token': token },
  });
  const preview = () => loyaltyRouter.request('/preview', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ restaurantId: restaurant.id, loyaltyToken: token, subtotal: 100, items: [], redeemPoints: 10 }),
  });
  const apply = () => loyaltyRouter.request('/apply-to-session', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Guest-Token': session.guestToken },
    body: JSON.stringify({ sessionId: session.id, loyaltyToken: token, redeemPoints: 10 }),
  });
  try {
    let response = await rewards();
    assert.equal(response.status, 200);
    let body: any = await response.json();
    assert.equal(body.data.recognized, true);
    assert.equal(body.data.pointsBalance, 100);
    response = await preview();
    assert.equal(response.status, 200);
    body = await response.json();
    assert.equal(body.data.pointsUsed, 10);
    response = await apply();
    assert.equal(response.status, 200);
    body = await response.json();
    assert.equal(body.data.evaluation.pointsUsed, 10);

    await db.customer.update({ where: { id: customer.id }, data: { isActive: false } });
    response = await rewards();
    assert.equal(response.status, 200);
    body = await response.json();
    assert.equal(body.data.recognized, false);
    assert.equal(body.data.pointsBalance, 0);
    response = await preview();
    assert.equal(response.status, 200);
    body = await response.json();
    assert.equal(body.data.pointsUsed, 0);
    response = await apply();
    assert.equal(response.status, 200);
    body = await response.json();
    assert.equal(body.data.evaluation.pointsUsed, 0);
    assert.equal(Number((await db.tableSession.findUniqueOrThrow({ where: { id: session.id } })).loyaltyPointsUsed), 0);
  } finally {
    await db.$disconnect();
  }
});
