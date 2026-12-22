import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { encryptSecret } from '../lib/crypto';
import { PaymentService } from '../modules/payment/payment.service';
import { reconcilePaymentAttempts } from '../modules/payment/payment-attempts';

// An isolated, freshly migrated database only. Intercept every provider request in process.
const enabled = process.env.ALLOW_SEEDED_DB_TESTS === 'true' && process.env.NODE_ENV === 'development';

test('concurrent creates, lost responses, duplicate capture and late payment reconciliation', { skip: !enabled }, async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.match(url.pathname, /^\/foodmart_payment_attempts_\d+$/);
  const original = globalThis.fetch;
  const keySecret = randomUUID();
  const hookSecret = randomUUID();
  const restaurant = await db.restaurant.create({
    data: {
      name: 'Test provider ' + randomUUID(), planExpiresAt: new Date(Date.now() + 86400000),
      onlinePayEnabled: true, razorpayKeyId: 'rzp_test_fixture',
      razorpaySecretEnc: encryptSecret(keySecret), razorpayWebhookSecretEnc: encryptSecret(hookSecret),
      menus: { create: { name: 'Test', categories: { create: { name: 'Food',
        items: { create: { name: 'Idli', price: 100 } } } } } },
    },
    include: { menus: { include: { categories: { include: { items: true } } } } },
  });
  const restaurantId = restaurant.id;
  t.after(async () => {
    globalThis.fetch = original;
    try {
      await db.paymentReviewEvent.deleteMany({ where: { restaurantId } });
      await db.payment.deleteMany({ where: { order: { restaurantId } } });
      await db.orderItem.deleteMany({ where: { order: { restaurantId } } });
      await db.order.deleteMany({ where: { restaurantId } });
      await db.restaurant.delete({ where: { id: restaurantId } });
    } finally { await db.$disconnect(); }
  });
  const menuItemId = restaurant.menus[0].categories[0].items[0].id;
  const body = { restaurantId, items: [{ menuItemId, quantity: 1 }], clientIdempotencyKey: randomUUID() };
  const create = () => PaymentService.createRazorpayOrder({}, body);
  const records: Array<{ id: string; amount: number; currency: string; receipt: string; status: string }> = [];
  let lookups = 0;
  const payment = (i: number) => ({
    id: 'pay_' + i, order_id: records[i].id, status: 'captured', captured: true,
    amount: records[i].amount, currency: 'INR', amount_refunded: 0, method: 'card',
  });
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    const endpoint = new URL(req.url);
    assert.equal(endpoint.origin, 'https://api.razorpay.com');
    if (endpoint.pathname === '/v1/payments/pay_0') return Response.json(payment(0));
    assert.equal(endpoint.pathname, '/v1/orders');
    if (req.method === 'POST') {
      const request = await req.json();
      // The durable reservation is visible from a different transaction before any gateway write.
      const saved = await db.paymentAttempt.findUniqueOrThrow({ where: { receipt: request.receipt } });
      assert.equal(saved.state, 'CREATING');
      records.push({ ...request, status: 'created', id: 'order_' + records.length });
      if (records.length !== 2) throw new Error('connection lost after provider accepted the order');
      return Response.json(records[1]);
    }
    assert.equal(req.method, 'GET');
    lookups++;
    return Response.json({ items: records.filter(row => row.receipt === endpoint.searchParams.get('receipt')) });
  };
  const webhook = (i: number) => {
    const payload = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: payment(i) } } });
    return PaymentService.handleWebhook(payload, createHmac('sha256', hookSecret).update(payload).digest('hex'), restaurantId);
  };

  await Promise.allSettled([create(), create(), create()]);
  assert.equal(records.length, 1);
  assert.equal(await db.order.count({ where: { restaurantId } }), 1);
  await assert.rejects(PaymentService.createRazorpayOrder({}, { ...body, notes: 'different' }), /details changed/);
  const saved = await create();
  assert.equal(saved.razorpayOrderId, 'order_0');
  assert.equal(records.length, 1);
  assert.equal(lookups, 1);
  assert.ok(!saved.orderAccessKey);

  const clientSig = createHmac('sha256', keySecret).update('order_0|pay_0').digest('hex');
  await Promise.all([
    PaymentService.confirmPrepaidOrder({ razorpayOrderId: 'order_0', razorpayPaymentId: 'pay_0', razorpaySignature: clientSig }),
    webhook(0), webhook(0),
  ]);
  assert.equal(await db.payment.count({ where: { orderId: saved.orderId } }), 1);
  const after = await db.restaurant.findUniqueOrThrow({ where: { id: restaurantId } });
  assert.equal(after.invoiceSeq, restaurant.invoiceSeq + 1);
  assert.equal(after.kotSeq, restaurant.kotSeq + 1);
  const read = (orderId: string) => db.paymentAttempt.findUniqueOrThrow({ where: { orderId } });
  assert.equal((await read(saved.orderId)).state, 'CONFIRMED');
  await assert.rejects(create(), /already confirmed/);

  body.clientIdempotencyKey = randomUUID();
  const second = await create();
  await db.order.update({ where: { id: second.orderId }, data: { createdAt: new Date(Date.now() - 3600000) } });
  await PaymentService.cleanupAbandonedPrepaidOrders();
  await assert.rejects(webhook(1), /manual reconciliation/);
  const late = await read(second.orderId);
  assert.equal(late.state, 'REVIEW');
  assert.equal(late.reviewPaymentId, 'pay_1');
  assert.equal(await db.payment.count({ where: { orderId: second.orderId } }), 0);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: second.orderId } })).status, 'CANCELLED');
  const conflictingPayload = JSON.stringify({ event: 'payment.captured', payload: { payment: {
    entity: { ...payment(1), id: 'pay_2' },
  } } });
  const conflictingSignature = createHmac('sha256', hookSecret).update(conflictingPayload).digest('hex');
  // Simulate a future manual resolution while retaining the first capture's review ID.
  await db.paymentAttempt.update({ where: { orderId: second.orderId }, data: { state: 'RESOLVED' } });
  await assert.rejects(PaymentService.handleWebhook(conflictingPayload, conflictingSignature, restaurantId), /manual reconciliation/);
  assert.equal((await read(second.orderId)).state, 'REVIEW');
  assert.equal((await read(second.orderId)).reviewPaymentId, 'pay_1');
  await assert.rejects(PaymentService.handleWebhook(conflictingPayload, conflictingSignature, restaurantId), /manual reconciliation/);
  const observed = await db.paymentReviewEvent.findMany({ where: { orderId: second.orderId }, orderBy: { paymentId: 'asc' } });
  assert.deepEqual(observed.map(event => event.paymentId), ['pay_1', 'pay_2']);
  assert.ok(observed.every(event => event.eventType === 'CAPTURE_OBSERVED'));

  body.clientIdempotencyKey = randomUUID();
  await assert.rejects(create(), /awaiting reconciliation/);
  await Promise.all([reconcilePaymentAttempts(), reconcilePaymentAttempts()]);
  assert.equal((await create()).razorpayOrderId, 'order_2');
  assert.equal(records.length, 3);
  assert.equal(lookups, 2);
});
