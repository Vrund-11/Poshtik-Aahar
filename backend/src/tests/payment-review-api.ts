import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { serve } from '@hono/node-server';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { encryptSecret } from '../lib/crypto';
import { merchantHash } from '../modules/payment/payment-attempts';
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
  const keyId = 'rzp_test_reviewfixture';
  await db.restaurant.update({ where: { id: one.id }, data: {
    razorpayKeyId: keyId, razorpaySecretEnc: encryptSecret(randomUUID()),
  } });
  await db.paymentAttempt.update({ where: { orderId: visible.id }, data: {
    providerOrderId: 'order_reviewfixture', reviewPaymentId: 'pay_reviewfixture',
    merchantKeyHash: merchantHash(keyId),
  } });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (new URL(request.url).origin !== 'https://api.razorpay.com') return originalFetch(input, init);
    const paymentId = new URL(request.url).pathname.split('/').at(-1);
    if (paymentId === 'pay_down') throw new Error('gateway unavailable');
    return Response.json({ id: paymentId, order_id: paymentId === 'pay_wrong' ? 'order_foreign' : 'order_reviewfixture',
      amount: 5000, amount_refunded: paymentId === 'pay_old' ? 5000 : 0, currency: 'INR',
      status: paymentId === 'pay_old' ? 'refunded' : 'captured', captured: true });
  };

  const server = serve({ fetch: paymentRouter.fetch, hostname: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  t.after(async () => {
    server.close();
    globalThis.fetch = originalFetch;
    await db.paymentReviewEvent.deleteMany({ where: { restaurantId: { in: [one.id, two.id] } } });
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

  const check = async (bearer: string, receipt: string, paymentId?: string) => {
    const response = await fetch(base + '/review/' + receipt + '/check', {
      method: 'POST', headers: { Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
      body: JSON.stringify(paymentId ? { paymentId } : {}),
    });
    return { status: response.status, body: await response.json() };
  };
  const visibleReceipt = (await db.paymentAttempt.findUniqueOrThrow({ where: { orderId: visible.id } })).receipt;
  assert.equal((await check(token(one.staff[1], one.id), visibleReceipt)).status, 403);
  assert.equal((await check(token(two.staff[0], two.id), visibleReceipt)).status, 404);
  const checked = await check(token(one.staff[0], one.id), visibleReceipt);
  assert.equal(checked.status, 200);
  assert.equal(checked.body.data.amountPaise, 5000);
  assert.equal(checked.body.data.captured, true);
  assert.equal((await check(token(one.staff[0], one.id), visibleReceipt)).status, 200);
  assert.equal((await check(token(one.staff[0], one.id), visibleReceipt, 'pay_wrong')).status, 409);
  assert.equal((await check(token(one.staff[0], one.id), visibleReceipt, 'pay_down')).status, 503);
  const events = await db.paymentReviewEvent.findMany({ where: { receipt: visibleReceipt } });
  assert.deepEqual(events.map(event => event.eventType).sort(),
    ['PROVIDER_CHECK', 'PROVIDER_CHECK', 'PROVIDER_CHECK_FAILED', 'PROVIDER_MISMATCH'].sort());
  assert.equal((await db.paymentAttempt.findUniqueOrThrow({ where: { receipt: visibleReceipt } })).state, 'REVIEW');
  const mismatch = events.find(event => event.eventType === 'PROVIDER_MISMATCH');
  assert.equal((mismatch?.evidence as { captured?: boolean })?.captured, true);
  await db.paymentReviewEvent.create({ data: {
    receipt: visibleReceipt, orderId: visible.id, restaurantId: one.id,
    eventType: 'CAPTURE_OBSERVED', paymentId: 'pay_old',
    dedupeKey: visibleReceipt + ':capture:pay_old', createdAt: new Date(Date.now() - 60000),
  } });
  await db.paymentReviewEvent.createMany({ data: Array.from({ length: 25 }, () => ({
    receipt: visibleReceipt, orderId: visible.id, restaurantId: one.id,
    eventType: 'PROVIDER_CHECK', paymentId: 'pay_reviewfixture',
  })) });
  const longHistory = await get(token(one.staff[0], one.id));
  assert.equal(longHistory.body.data[0].events.length, 20);
  assert.ok(longHistory.body.data[0].capturePaymentIds.includes('pay_old'));
  assert.ok(!longHistory.body.data[0].events.some((event: { paymentId: string }) => event.paymentId === 'pay_old'));

  const resolveCapture = async (bearer: string, paymentId: string) => {
    const response = await fetch(base + '/review/' + visibleReceipt + '/refunded-capture', {
      method: 'POST', headers: { Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentId }),
    });
    return { status: response.status, body: await response.json() };
  };
  assert.equal((await resolveCapture(token(one.staff[1], one.id), 'pay_old')).status, 403);
  assert.equal((await resolveCapture(token(two.staff[0], two.id), 'pay_old')).status, 404);
  assert.equal((await resolveCapture(token(one.staff[0], one.id), 'pay_unseen')).status, 404);
  await db.paymentReviewEvent.create({ data: { receipt: visibleReceipt, orderId: visible.id,
    restaurantId: one.id, eventType: 'CAPTURE_OBSERVED', paymentId: 'pay_reviewfixture' } });
  assert.equal((await resolveCapture(token(one.staff[0], one.id), 'pay_reviewfixture')).status, 409);
  const outcomes = await Promise.all([
    resolveCapture(token(one.staff[0], one.id), 'pay_old'),
    resolveCapture(token(one.staff[0], one.id), 'pay_old'),
  ]);
  assert.ok(outcomes.every(outcome => outcome.status === 200 && outcome.body.data.reviewOpen === true));
  assert.equal(await db.paymentReviewEvent.count({ where: { receipt: visibleReceipt,
    eventType: 'CAPTURE_FULLY_REFUNDED', paymentId: 'pay_old' } }), 1);
  assert.equal((await db.paymentAttempt.findUniqueOrThrow({ where: { receipt: visibleReceipt } })).state, 'REVIEW');

  await db.staff.update({ where: { id: one.staff[0].id }, data: { isActive: false } });
  assert.equal((await get(token(one.staff[0], one.id))).status, 403);
  assert.equal((await check(token(one.staff[0], one.id), visibleReceipt)).status, 403);
});
