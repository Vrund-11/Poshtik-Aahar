import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { reserveOrderRewards } from '../lib/rewardReservation';

// Isolated core test only: production order paths do not yet use this helper.
test('reservation core serializes wallet holds and reserves a code once', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_reward_reservation_core_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const restaurant = await db.restaurant.create({ data: {
    name: 'Reservation test', planExpiresAt: new Date(Date.now() + 86400000),
  } });
  await db.loyaltyConfig.create({ data: { restaurantId: restaurant.id, isActive: true } });
  const walletOwner = await db.customer.create({ data: {
    name: 'Wallet', phone: randomUUID(), loyaltyAccount: { create: { totalPoints: 100 } },
  } });
  const codeOwner = await db.customer.create({ data: { name: 'Code owner', phone: randomUUID() } });
  const code = await db.rewardCode.create({ data: {
    restaurantId: restaurant.id, customerId: codeOwner.id,
    code: randomUUID(), title: 'Test', sourceType: 'TEST', rewardType: 'FIXED', rewardValue: 10,
  } });
  const makeOrder = (points: number, rewardCodeId?: string) => db.order.create({ data: {
    restaurantId: restaurant.id, customerId: walletOwner.id, type: 'TAKEAWAY', paymentStatus: 'PENDING',
    subtotal: 500, totalAmount: 500 - points - (rewardCodeId ? 10 : 0),
    discountAmount: points + (rewardCodeId ? 10 : 0), loyaltyPointsUsed: points,
    appliedRewardCodeId: rewardCodeId,
  } });
  const one = await makeOrder(80);
  const two = await makeOrder(80);
  const results = await Promise.allSettled([
    db.$transaction(tx => reserveOrderRewards(tx, one.id)),
    db.$transaction(tx => reserveOrderRewards(tx, two.id)),
  ]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter(r => r.status === 'rejected').length, 1);
  const held = await db.rewardReservation.findMany({ where: { customerId: walletOwner.id, state: 'HELD' } });
  assert.equal(held.length, 1);
  assert.equal(Number(held[0].points), 80);
  const retry = await db.$transaction(tx => reserveOrderRewards(tx, held[0].orderId));
  assert.equal(retry?.id, held[0].id);
  assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { customerId: walletOwner.id } })).totalPoints), 100);

  const first = await makeOrder(0, code.id);
  const second = await makeOrder(0, code.id);
  const codes = await Promise.allSettled([
    db.$transaction(tx => reserveOrderRewards(tx, first.id)),
    db.$transaction(tx => reserveOrderRewards(tx, second.id)),
  ]);
  assert.equal(codes.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(codes.filter(r => r.status === 'rejected').length, 1);
  assert.equal(await db.rewardReservation.count({ where: { rewardCodeId: code.id, state: 'HELD' } }), 1);
});
