import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { evaluateCheckoutRewards } from '../lib/loyaltyEngine';
import { RewardEvaluationError } from '../lib/rewardEvaluationError';
import { Hono } from 'hono';
import { errorHandler } from '../middleware/error';
import { loyaltyRouter } from '../modules/loyalty/loyalty.controller';
import { signAccessToken } from '../lib/jwt';

test('reward evaluation rejects unavailable points and capped reward overconsumption', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_reward_evaluation_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const restaurant = await db.restaurant.create({ data: {
    name: 'Reward evaluation test', planExpiresAt: new Date(Date.now() + 86400000),
  } });
  const customer = await db.customer.create({ data: { name: 'Diner', phone: randomUUID() } });
  await db.loyaltyAccount.create({ data: { customerId: customer.id, totalPoints: 100 } });
  const input = { restaurantId: restaurant.id, customerId: customer.id,
    items: [], subtotal: 100, redeemPoints: 10 };
  await assert.rejects(evaluateCheckoutRewards(input), RewardEvaluationError);
  const app = new Hono();
  app.onError(errorHandler);
  app.get('/reward', async c => c.json(await evaluateCheckoutRewards(input)));
  app.get('/unexpected', () => { throw new Error('unexpected failure'); });
  app.route('/loyalty', loyaltyRouter);
  const token = signAccessToken({ userId: customer.id, email: '' });
  const response = await app.request('/reward');
  assert.equal(response.status, 400);
  assert.match((await response.json() as any).message, /unavailable/i);
  const preview = await app.request('/loyalty/preview', { method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ restaurantId: restaurant.id, subtotal: 100, redeemPoints: 10, items: [] }),
  });
  assert.equal(preview.status, 400);
  assert.match((await preview.json() as any).message, /unavailable/i);
  assert.equal((await app.request('/unexpected')).status, 500);
  const config = await db.loyaltyConfig.create({ data: { restaurantId: restaurant.id, isActive: false } });
  await assert.rejects(evaluateCheckoutRewards(input), /unavailable/i);
  await db.loyaltyConfig.update({ where: { id: config.id }, data: { isActive: true } });
  const normal = await evaluateCheckoutRewards(input);
  assert.equal(normal.discountAmount, 10);
  assert.equal(normal.pointsUsed, 10);

  const offer = await db.offer.create({ data: { restaurantId: restaurant.id,
    title: 'Offer', discountType: 'FLAT', discountValue: 40 } });
  const reward = await db.rewardCode.create({ data: { restaurantId: restaurant.id,
    customerId: customer.id, code: 'CAP-' + randomUUID().toUpperCase(), title: 'Reward',
    sourceType: 'TEST', rewardType: 'FIXED', rewardValue: 20 } });
  await assert.rejects(evaluateCheckoutRewards({ ...input, manualRewardCode: reward.code }), /discount limit/i);
  await assert.rejects(evaluateCheckoutRewards({ ...input, redeemPoints: 0, manualRewardCode: reward.code }), /discount limit/i);
  await db.rewardCode.update({ where: { id: reward.id }, data: { status: 'EXPIRED' } });
  const exact = await evaluateCheckoutRewards(input);
  assert.equal(exact.discountAmount, 50);
  assert.equal(exact.pointsUsed, 10);
  assert.equal(exact.appliedOfferId, offer.id);
  await db.offer.update({ where: { id: offer.id }, data: { discountValue: 0.1 } });
  await db.rewardCode.update({ where: { id: reward.id }, data: { status: 'ACTIVE', rewardValue: 0.2 } });
  const fractional = await evaluateCheckoutRewards({ ...input, subtotal: 1, redeemPoints: 0.2, manualRewardCode: reward.code });
  assert.equal(fractional.discountAmount, 0.5);
  assert.equal(fractional.pointsUsed, 0.2);
});
