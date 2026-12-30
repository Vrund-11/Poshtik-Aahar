import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomInt } from 'node:crypto';
import { db } from '@foodmart/database';
import { PaymentService } from '../modules/payment/payment.service';
import { TableService } from '../modules/table/table.service';

// Isolated local mock-provider regression. Never use real gateway credentials.
test('prepaid reward containment preserves observed capture and table wallet', { timeout: 20000 }, async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_prepaid_wallet_race_ci');
  assert.equal(process.env.NODE_ENV, 'development');
  assert.equal(process.env.ALLOW_MOCK_PAYMENTS, 'true');
  t.after(async () => { await db.$disconnect(); });

  const customer = await db.customer.create({ data: {
    name: 'Wallet owner', phone: String(randomInt(1000000000, 10000000000)),
    loyaltyAccount: { create: { totalPoints: 100 } },
  } });
  const restaurant = await db.restaurant.create({ data: {
    name: 'Prepaid wallet test', planExpiresAt: new Date(Date.now() + 86400000),
    loyaltyConfig: { create: { isActive: true, pointsPerHundred: 0 } },
    staff: { create: { name: 'Owner', email: randomUUID() + '@example.invalid', role: 'OWNER', passwordHash: 'disabled' } },
    branches: { create: { name: 'Main', address: 'Test', floors: { create: {
      name: 'Floor', tables: { create: { number: 1, capacity: 2, status: 'SEATED' } },
    } } } },
    menus: { create: { name: 'Menu', categories: { create: { name: 'Food',
      items: { create: { name: 'Meal', price: 500 } },
    } } } },
  }, include: {
    staff: true, branches: { include: { floors: { include: { tables: true } } } },
    menus: { include: { categories: { include: { items: true } } } },
  } });
  const menuItemId = restaurant.menus[0].categories[0].items[0].id;
  const key = randomUUID();
  const body = { restaurantId: restaurant.id, items: [{ menuItemId, quantity: 1 }],
    redeemPoints: 80, clientIdempotencyKey: key };
  const ordersBefore = await db.order.count();
  const attemptsBefore = await db.paymentAttempt.count();
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
    fetchCalls++;
    return originalFetch(...args);
  }) as typeof fetch;
  try {
    await assert.rejects(PaymentService.createRazorpayOrder({ userId: customer.id }, body), /Prepaid reward redemption is temporarily unavailable/);
    assert.equal(await db.order.count(), ordersBefore, 'blocked checkout must create no order');
    assert.equal(await db.paymentAttempt.count(), attemptsBefore, 'blocked checkout must create no attempt');
    assert.equal(fetchCalls, 0, 'blocked checkout must make no provider request');
  } finally {
    globalThis.fetch = originalFetch;
  }

  // A manual reward code must be rejected before creating an attempt as well.
  const reward = await db.rewardCode.create({ data: {
    restaurantId: restaurant.id, customerId: customer.id, code: 'TEST-' + randomUUID().toUpperCase(),
    title: 'Manual code', sourceType: 'TEST', rewardType: 'FIXED', rewardValue: 20,
  } });
  await assert.rejects(PaymentService.createRazorpayOrder({ userId: customer.id }, {
    ...body, redeemPoints: 0, rewardCode: reward.code, clientIdempotencyKey: randomUUID(),
  }), /Prepaid reward redemption is temporarily unavailable/);
  assert.equal(await db.order.count(), ordersBefore);
  assert.equal(await db.paymentAttempt.count(), attemptsBefore);
  await db.rewardCode.update({ where: { id: reward.id }, data: { status: 'EXPIRED' } });

  // A normal no-reward checkout still works and its idempotent retry returns it.
  const normalBody = { ...body, redeemPoints: 0, clientIdempotencyKey: randomUUID() };
  const normal = await PaymentService.createRazorpayOrder({ userId: customer.id }, normalBody);
  const normalRetry = await PaymentService.createRazorpayOrder({ userId: customer.id }, normalBody);
  assert.equal(normalRetry.orderId, normal.orderId);

  // Unrestricted prepaid checkout and capture continue to work.
  const plain = await PaymentService.createRazorpayOrder({ userId: customer.id }, {
    ...normalBody, clientIdempotencyKey: randomUUID(),
  });
  const plainPaymentId = 'pay_mock_' + (Date.now() + 3000);
  const firstCapture = await PaymentService.confirmPrepaidOrder({
    razorpayOrderId: plain.razorpayOrderId, razorpayPaymentId: plainPaymentId,
  });
  assert.equal(firstCapture.alreadyConfirmed, false);
  const plainOrder = await db.order.findUniqueOrThrow({ where: { id: plain.orderId } });
  assert.equal(plainOrder.paymentStatus, 'CONFIRMED');
  const plainTotal = Number(plainOrder.totalAmount);

  // Emulate a previously confirmed legacy discount. Exact capture replay must
  // remain idempotent, without creating a new review or changing booked amounts.
  await db.order.update({ where: { id: plain.orderId }, data: { loyaltyPointsUsed: 10 } });
  const confirmedReplay = await PaymentService.confirmPrepaidOrder({
    razorpayOrderId: plain.razorpayOrderId, razorpayPaymentId: plainPaymentId,
  });
  assert.equal(confirmedReplay.alreadyConfirmed, true);
  assert.notEqual((await db.paymentAttempt.findUniqueOrThrow({ where: { orderId: plain.orderId } })).state, 'REVIEW');
  assert.equal(await db.paymentReviewEvent.count({ where: { orderId: plain.orderId, eventType: 'CAPTURE_OBSERVED' } }), 0);
  assert.equal(Number((await db.order.findUniqueOrThrow({ where: { id: plain.orderId } })).totalAmount), plainTotal);

  // Emulate a pre-existing legacy booked discount; never create it via new checkout.
  const booked = await db.order.update({ where: { id: normal.orderId }, data: {
    loyaltyPointsUsed: 80, discountAmount: 80, totalAmount: 420,
  } });
  const bookedTotal = Number(booked.totalAmount);
  const table = restaurant.branches[0].floors[0].tables[0];
  const session = await db.tableSession.create({ data: {
    tableId: table.id, customerId: customer.id, verifyCode: '00', status: 'ACTIVE',
  } });
  await db.order.create({ data: {
    restaurantId: restaurant.id, customerId: customer.id, sessionId: session.id,
    type: 'DINE_IN', subtotal: 500, totalAmount: 500,
  } });
  await TableService.confirmPayment(session.id, restaurant.staff[0].id, {
    clientIdempotencyKey: randomUUID(), redeemPoints: 80,
  }, 'OWNER');
  const captureId = 'pay_mock_' + Date.now();
  await PaymentService.confirmPrepaidOrder({
    razorpayOrderId: normal.razorpayOrderId, razorpayPaymentId: captureId,
  }).catch(() => undefined);

  const after = await db.order.findUniqueOrThrow({ where: { id: normal.orderId } });
  const account = await db.loyaltyAccount.findUniqueOrThrow({ where: { customerId: customer.id } });
  const attempt = await db.paymentAttempt.findUniqueOrThrow({ where: { orderId: normal.orderId } });
  const payment = await db.payment.findUnique({ where: { orderId: normal.orderId } });
  assert.equal(Number(after.totalAmount), bookedTotal, 'booked amount must never be repriced');
  assert.equal(Number(account.totalPoints), 20, 'legacy capture must not debit an already spent wallet');
  assert.equal(attempt.state, 'REVIEW');
  assert.equal(attempt.reviewPaymentId, captureId, 'observed capture must be retained for review');
  assert.notEqual(payment?.status, 'CONFIRMED', 'legacy capture cannot silently confirm an unsafe discount');
  await PaymentService.confirmPrepaidOrder({
    razorpayOrderId: normal.razorpayOrderId, razorpayPaymentId: captureId,
  }).catch(() => undefined);
  assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { customerId: customer.id } })).totalPoints), 20);
  assert.equal((await db.paymentAttempt.findUniqueOrThrow({ where: { orderId: normal.orderId } })).reviewPaymentId, captureId);
  assert.equal(await db.paymentReviewEvent.count({ where: { orderId: normal.orderId, eventType: 'CAPTURE_OBSERVED' } }), 1);

  // A duplicate observation must not reopen a resolved review; a distinct capture must.
  await db.paymentAttempt.update({ where: { orderId: normal.orderId }, data: { state: 'RESOLVED' } });
  await PaymentService.confirmPrepaidOrder({
    razorpayOrderId: normal.razorpayOrderId, razorpayPaymentId: captureId,
  }).catch(() => undefined);
  assert.equal((await db.paymentAttempt.findUniqueOrThrow({ where: { orderId: normal.orderId } })).state, 'RESOLVED');
  const distinctId = 'pay_mock_' + (Date.now() + 1000);
  await PaymentService.confirmPrepaidOrder({
    razorpayOrderId: normal.razorpayOrderId, razorpayPaymentId: distinctId,
  }).catch(() => undefined);
  const reopened = await db.paymentAttempt.findUniqueOrThrow({ where: { orderId: normal.orderId } });
  assert.equal(reopened.state, 'REVIEW');
  assert.equal(reopened.reviewPaymentId, distinctId);
  assert.equal(await db.paymentReviewEvent.count({ where: { orderId: normal.orderId, eventType: 'CAPTURE_OBSERVED' } }), 2);

  // Historical orders may have no PaymentAttempt: preserve a clearly synthetic
  // local receipt and never claim it came from the payment provider.
  const legacy = await PaymentService.createRazorpayOrder({ userId: customer.id }, {
    ...normalBody, clientIdempotencyKey: randomUUID(),
  });
  await db.paymentAttempt.delete({ where: { orderId: legacy.orderId } });
  await db.order.update({ where: { id: legacy.orderId }, data: {
    loyaltyPointsUsed: 10, discountAmount: 10, totalAmount: 490,
  } });
  const legacyId = 'pay_mock_' + (Date.now() + 2000);
  await PaymentService.confirmPrepaidOrder({
    razorpayOrderId: legacy.razorpayOrderId, razorpayPaymentId: legacyId,
  }).catch(() => undefined);
  const legacyAttempt = await db.paymentAttempt.findUniqueOrThrow({ where: { orderId: legacy.orderId } });
  assert.equal(legacyAttempt.state, 'REVIEW');
  assert.equal(legacyAttempt.reviewPaymentId, legacyId);
  assert.match(legacyAttempt.receipt, /^legacy_reward_review:/);
  const legacyEvent = await db.paymentReviewEvent.findFirstOrThrow({ where: {
    orderId: legacy.orderId, eventType: 'CAPTURE_OBSERVED', paymentId: legacyId,
  } });
  assert.equal((legacyEvent.evidence as any).syntheticLegacyReceipt, true);
  assert.equal(Number((await db.order.findUniqueOrThrow({ where: { id: legacy.orderId } })).totalAmount), 490);
});
