import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { Hono } from 'hono';
import { signAccessToken } from '../lib/jwt';
import { loyaltyRouter } from '../modules/loyalty/loyalty.controller';
import { reserveOrderRewards, transitionOrderRewardReservation } from '../lib/rewardReservation';

test('experimental transitions settle atomically, replay safely, and fail closed', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_reward_reservation_transition_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const restaurant = await db.restaurant.create({ data: {
    name: 'Transitions', planExpiresAt: new Date(Date.now() + 86400000),
    loyaltyConfig: { create: { isActive: true } },
  } });
  async function fixture() {
    const customer = await db.customer.create({ data: {
      name: 'Customer', phone: randomUUID(), loyaltyAccount: { create: { totalPoints: 100 } },
    } });
    const code = await db.rewardCode.create({ data: {
      restaurantId: restaurant.id, customerId: customer.id, code: randomUUID(),
      title: 'Test', sourceType: 'TEST', rewardType: 'FIXED', rewardValue: 10,
    } });
    const order = await db.order.create({ data: {
      restaurantId: restaurant.id, customerId: customer.id, type: 'TAKEAWAY',
      paymentStatus: 'PENDING', subtotal: 500, totalAmount: 410,
      discountAmount: 90, loyaltyPointsUsed: 80, appliedRewardCodeId: code.id,
    } });
    await db.$transaction(tx => reserveOrderRewards(tx, order.id));
    return { customer, order, code };
  }
  const transition = (id: string, target: 'CONSUMED' | 'RELEASED') =>
    db.$transaction(tx => transitionOrderRewardReservation(tx, id, target));
  async function paid(id: string, amount = 410) {
    await db.order.update({ where: { id }, data: { status: 'DELIVERED', paymentStatus: 'CONFIRMED',
      payment: { create: { amount, method: 'CASH', status: 'CONFIRMED', confirmedAt: new Date() } },
    } });
  }

  const first = await fixture();
  await paid(first.order.id);
  const retries = await Promise.all([
    transition(first.order.id, 'CONSUMED'), transition(first.order.id, 'CONSUMED'),
  ]);
  assert.ok(retries.every(row => row.state === 'CONSUMED'));
  assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { customerId: first.customer.id } })).totalPoints), 20);
  assert.equal(await db.loyaltyTransaction.count({ where: { orderId: first.order.id, type: 'REDEEMED' } }), 1);
  const redeemed = await db.rewardCode.findUniqueOrThrow({ where: { id: first.code.id } });
  assert.equal(redeemed.status, 'REDEEMED');
  assert.equal(redeemed.redeemedOrderId, first.order.id);
  await assert.rejects(transition(first.order.id, 'RELEASED'), /finalized differently/);

  const release = await fixture();
  await assert.rejects(transition(release.order.id, 'RELEASED'), /unpaid cancelled/);
  await db.order.update({ where: { id: release.order.id }, data: { status: 'CANCELLED' } });
  await Promise.all([transition(release.order.id, 'RELEASED'), transition(release.order.id, 'RELEASED')]);
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: release.order.id } })).state, 'RELEASED');
  await assert.rejects(transition(release.order.id, 'CONSUMED'), /finalized differently/);
  // Evidence discovered after release must be reported, not treated as a safe replay.
  await db.paymentAttempt.create({ data: {
    orderId: release.order.id, receipt: randomUUID(), requestHash: 'test', merchantKeyHash: 'test',
  } });
  await assert.rejects(transition(release.order.id, 'RELEASED'), /reconciliation/);
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: release.order.id } })).state, 'RELEASED');

  await db.order.update({ where: { id: first.order.id }, data: { gatewayPaymentId: randomUUID() } });
  await assert.rejects(transition(first.order.id, 'CONSUMED'), /reconciliation/);
  assert.equal(await db.loyaltyTransaction.count({ where: { orderId: first.order.id, type: 'REDEEMED' } }), 1);

  // An extant pending payment is unresolved evidence, even without a gateway ID.
  const pendingPayment = await fixture();
  await db.order.update({ where: { id: pendingPayment.order.id }, data: {
    status: 'CANCELLED', payment: { create: { amount: 410, method: 'UPI', status: 'PENDING' } },
  } });
  await assert.rejects(transition(pendingPayment.order.id, 'RELEASED'), /unpaid cancelled/);
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: pendingPayment.order.id } })).state, 'HELD');

  const changedRelease = await fixture();
  await db.order.update({ where: { id: changedRelease.order.id }, data: { status: 'CANCELLED' } });
  await transition(changedRelease.order.id, 'RELEASED');
  await db.payment.create({ data: { orderId: changedRelease.order.id, amount: 410, method: 'UPI', status: 'PENDING' } });
  await assert.rejects(transition(changedRelease.order.id, 'RELEASED'), /reconciliation/);

  const changedConsume = await fixture();
  await paid(changedConsume.order.id);
  await transition(changedConsume.order.id, 'CONSUMED');
  await db.payment.update({ where: { orderId: changedConsume.order.id }, data: { amount: 409 } });
  await assert.rejects(transition(changedConsume.order.id, 'CONSUMED'), /reconciliation/);
  assert.equal(await db.loyaltyTransaction.count({ where: { orderId: changedConsume.order.id, type: 'REDEEMED' } }), 1);

  const badAmount = await fixture();
  await paid(badAmount.order.id, 409);
  await assert.rejects(transition(badAmount.order.id, 'CONSUMED'), /confirmed full/);
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: badAmount.order.id } })).state, 'HELD');

  const rollback = await fixture();
  await paid(rollback.order.id);
  await db.loyaltyAccount.update({ where: { customerId: rollback.customer.id }, data: { totalPoints: 1 } });
  await assert.rejects(transition(rollback.order.id, 'CONSUMED'), /balance requires review/);
  assert.equal((await db.rewardCode.findUniqueOrThrow({ where: { id: rollback.code.id } })).status, 'ACTIVE');
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: rollback.order.id } })).state, 'HELD');
  assert.equal(await db.loyaltyTransaction.count({ where: { orderId: rollback.order.id } }), 0);

  // Historical redemption against any account requires reconciliation.
  const conflictingDebit = await fixture();
  await paid(conflictingDebit.order.id);
  const otherCustomer = await db.customer.create({ data: {
    name: 'Other', phone: randomUUID(), loyaltyAccount: { create: { totalPoints: 100 } },
  }, include: { loyaltyAccount: true } });
  await db.loyaltyTransaction.create({ data: {
    accountId: otherCustomer.loyaltyAccount!.id, restaurantId: restaurant.id,
    orderId: conflictingDebit.order.id, points: 80, type: 'REDEEMED',
  } });
  await assert.rejects(transition(conflictingDebit.order.id, 'CONSUMED'), /Existing reward debit/);
  assert.equal((await db.rewardCode.findUniqueOrThrow({ where: { id: conflictingDebit.code.id } })).status, 'ACTIVE');
  assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { customerId: conflictingDebit.customer.id } })).totalPoints), 100);
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: conflictingDebit.order.id } })).state, 'HELD');

  // Deactivation cannot cause a held reward to be silently consumed.
  const deactivated = await fixture();
  await db.customer.update({ where: { id: deactivated.customer.id }, data: { isActive: false } });
  await paid(deactivated.order.id);
  await assert.rejects(transition(deactivated.order.id, 'CONSUMED'), /Inactive reward owner/);
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: deactivated.order.id } })).state, 'HELD');
  assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { customerId: deactivated.customer.id } })).totalPoints), 100);
  assert.equal((await db.rewardCode.findUniqueOrThrow({ where: { id: deactivated.code.id } })).status, 'ACTIVE');

  // Deactivation commits first while consumption waits on the same owner row.
  const race = await fixture();
  await paid(race.order.id);
  let locked!: () => void;
  let unlock!: () => void;
  const rowLocked = new Promise<void>(resolve => { locked = resolve; });
  const finishDeactivation = new Promise<void>(resolve => { unlock = resolve; });
  const deactivate = db.$transaction(async tx => {
    await tx.customer.update({ where: { id: race.customer.id }, data: { isActive: false } });
    locked();
    await finishDeactivation;
  });
  await rowLocked;
  const consume = transition(race.order.id, 'CONSUMED');
  unlock();
  await deactivate;
  await assert.rejects(consume, /Inactive reward owner/);
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: race.order.id } })).state, 'HELD');
  assert.equal(await db.loyaltyTransaction.count({ where: { orderId: race.order.id } }), 0);

  // Consumption obtains the owner lock first; later deactivation preserves its debit.
  const reverse = await fixture();
  await paid(reverse.order.id);
  let consumedLocked!: () => void;
  let finishConsume!: () => void;
  const consumedRowLocked = new Promise<void>(resolve => { consumedLocked = resolve; });
  const releaseConsume = new Promise<void>(resolve => { finishConsume = resolve; });
  const firstConsume = db.$transaction(async tx => {
    const result = await transitionOrderRewardReservation(tx, reverse.order.id, 'CONSUMED');
    consumedLocked();
    await releaseConsume;
    return result;
  });
  await consumedRowLocked;
  const laterDeactivate = db.customer.update({ where: { id: reverse.customer.id }, data: { isActive: false } });
  finishConsume();
  await firstConsume;
  await laterDeactivate;
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: reverse.customer.id } })).isActive, false);
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: reverse.order.id } })).state, 'CONSUMED');
  assert.equal(await db.loyaltyTransaction.count({ where: { orderId: reverse.order.id, type: 'REDEEMED' } }), 1);

  // Exercise the real self-service deactivation route against a held reward.
  const routeCase = await fixture();
  const routeEmail = randomUUID() + '@example.invalid';
  await db.customer.update({ where: { id: routeCase.customer.id }, data: { email: routeEmail } });
  const routeToken = signAccessToken({ userId: routeCase.customer.id, email: routeEmail });
  const app = new Hono();
  app.route('/loyalty', loyaltyRouter);
  await paid(routeCase.order.id);
  const deactivateResponse = await app.request('/loyalty/me', {
    method: 'DELETE', headers: { authorization: 'Bearer ' + routeToken },
  });
  assert.equal(deactivateResponse.status, 200);
  await assert.rejects(transition(routeCase.order.id, 'CONSUMED'), /Inactive reward owner/);
  assert.equal((await db.rewardCode.findUniqueOrThrow({ where: { id: routeCase.code.id } })).status, 'EXPIRED');
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: routeCase.order.id } })).state, 'HELD');

  // An ACTIVE code with prior redemption evidence must not be overwritten.
  const conflictingCode = await fixture();
  await paid(conflictingCode.order.id);
  await db.rewardCode.update({ where: { id: conflictingCode.code.id }, data: {
    redeemedOrderId: 'historical-order', redeemedAt: new Date(),
  } });
  await assert.rejects(transition(conflictingCode.order.id, 'CONSUMED'), /Reward code requires review/);
  const preservedCode = await db.rewardCode.findUniqueOrThrow({ where: { id: conflictingCode.code.id } });
  assert.equal(preservedCode.redeemedOrderId, 'historical-order');
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: conflictingCode.order.id } })).state, 'HELD');

  const uncertain = await fixture();
  await db.order.update({ where: { id: uncertain.order.id }, data: { status: 'CANCELLED' } });
  await db.paymentAttempt.create({ data: {
    orderId: uncertain.order.id, receipt: randomUUID(), requestHash: 'test', merchantKeyHash: 'test',
  } });
  await assert.rejects(transition(uncertain.order.id, 'RELEASED'), /reconciliation/);
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: uncertain.order.id } })).state, 'HELD');

  const outerRollback = await fixture();
  await paid(outerRollback.order.id);
  await assert.rejects(db.$transaction(async tx => {
    await transitionOrderRewardReservation(tx, outerRollback.order.id, 'CONSUMED');
    throw new Error('forced outer rollback');
  }), /forced outer rollback/);
  assert.equal((await db.rewardCode.findUniqueOrThrow({ where: { id: outerRollback.code.id } })).status, 'ACTIVE');
  assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { customerId: outerRollback.customer.id } })).totalPoints), 100);
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: outerRollback.order.id } })).state, 'HELD');
  assert.equal(await db.loyaltyTransaction.count({ where: { orderId: outerRollback.order.id } }), 0);

  const gateway = await fixture();
  await db.order.update({ where: { id: gateway.order.id }, data: { status: 'CANCELLED', gatewayOrderId: randomUUID() } });
  await assert.rejects(transition(gateway.order.id, 'RELEASED'), /reconciliation/);
  assert.equal((await db.rewardReservation.findUniqueOrThrow({ where: { orderId: gateway.order.id } })).state, 'HELD');
});
