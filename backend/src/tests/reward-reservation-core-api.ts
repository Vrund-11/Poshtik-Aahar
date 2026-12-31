import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { lockRewardOwnersForNewOrder, reserveOrderRewards } from '../lib/rewardReservation';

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

  // Removing rewards from an existing order must not orphan its durable hold.
  await db.order.update({ where: { id: held[0].orderId }, data: { loyaltyPointsUsed: 0 } });
  await assert.rejects(db.$transaction(tx => reserveOrderRewards(tx, held[0].orderId)), /different details/);
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: held[0].orderId } })).state, 'HELD');
  await db.order.update({ where: { id: held[0].orderId }, data: { loyaltyPointsUsed: 80 } });

  const cancelled = await makeOrder(20);
  await db.order.update({ where: { id: cancelled.id }, data: { status: 'CANCELLED' } });
  await assert.rejects(db.$transaction(tx => reserveOrderRewards(tx, cancelled.id)), /Cancelled order/);
  assert.equal(await db.rewardReservation.count({ where: { orderId: cancelled.id } }), 0);
  const noRewards = await makeOrder(0);
  assert.equal(await db.$transaction(tx => reserveOrderRewards(tx, noRewards.id)), null);

  const inconsistentCode = await db.rewardCode.create({ data: {
    restaurantId: restaurant.id, customerId: codeOwner.id, code: randomUUID(),
    title: 'Inconsistent', sourceType: 'TEST', rewardType: 'FIXED', rewardValue: 10,
    redeemedOrderId: 'historical-order',
  } });
  const inconsistentOrder = await makeOrder(0, inconsistentCode.id);
  await assert.rejects(db.$transaction(tx => reserveOrderRewards(tx, inconsistentOrder.id)), /Reward code changed/);
  assert.equal(await db.rewardReservation.count({ where: { orderId: inconsistentOrder.id } }), 0);
  assert.equal((await db.rewardCode.findUniqueOrThrow({ where: { id: inconsistentCode.id } })).redeemedOrderId, 'historical-order');

  const first = await makeOrder(0, code.id);
  const second = await makeOrder(0, code.id);
  const codes = await Promise.allSettled([
    db.$transaction(tx => reserveOrderRewards(tx, first.id)),
    db.$transaction(tx => reserveOrderRewards(tx, second.id)),
  ]);
  assert.equal(codes.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(codes.filter(r => r.status === 'rejected').length, 1);
  assert.equal(await db.rewardReservation.count({ where: { rewardCodeId: code.id, state: 'HELD' } }), 1);

  // Unlike the existing-order fixture above, this exercises order insertion
  // and the hold together while both requests compete for one wallet.
  const secondRestaurant = await db.restaurant.create({ data: {
    name: 'Second restaurant', planExpiresAt: new Date(Date.now() + 86400000),
    loyaltyConfig: { create: { isActive: true } },
  } });
  const secondWallet = await db.customer.create({ data: {
    name: 'Shared wallet', phone: randomUUID(), loyaltyAccount: { create: { totalPoints: 100 } },
  } });
  const createAndHold = (restaurantId: string) => db.$transaction(async tx => {
    await lockRewardOwnersForNewOrder(tx, secondWallet.id, null);
    const created = await tx.order.create({ data: {
      restaurantId, customerId: secondWallet.id, type: 'TAKEAWAY', paymentStatus: 'PENDING',
      subtotal: 500, totalAmount: 420, discountAmount: 80, loyaltyPointsUsed: 80,
    } });
    await reserveOrderRewards(tx, created.id);
    return created.id;
  });
  const competing = await Promise.allSettled([
    createAndHold(restaurant.id), createAndHold(secondRestaurant.id),
  ]);
  assert.equal(competing.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(competing.filter(r => r.status === 'rejected').length, 1);
  const rejected = competing.find((r): r is PromiseRejectedResult => r.status === 'rejected')!;
  assert.match(String(rejected.reason?.message), /Reward balance changed/);
  assert.equal(await db.order.count({ where: { customerId: secondWallet.id } }), 1);
  const heldAcrossRestaurants = await db.rewardReservation.aggregate({
    where: { customerId: secondWallet.id, state: 'HELD' }, _sum: { points: true },
  });
  assert.equal(Number(heldAcrossRestaurants._sum.points), 80);
});
