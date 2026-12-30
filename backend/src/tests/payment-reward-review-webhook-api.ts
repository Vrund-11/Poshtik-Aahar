import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { encryptSecret } from '../lib/crypto';
import { merchantHash } from '../modules/payment/payment-attempts';
import { paymentRouter } from '../modules/payment/payment.controller';

test('captured legacy rewards are recorded and webhook acknowledged without confirming the order', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_reward_review_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const keyId = 'rzp_test_reviewfixture';
  const keySecret = 'test_provider_secret';
  const webhookSecret = 'test_webhook_secret';
  const restaurant = await db.restaurant.create({ data: {
    name: 'Reward review ' + randomUUID(), planExpiresAt: new Date(Date.now() + 86400_000),
    razorpayKeyId: keyId, razorpaySecretEnc: encryptSecret(keySecret),
    razorpayWebhookSecretEnc: encryptSecret(webhookSecret),
  } });
  const order = await db.order.create({ data: {
    restaurantId: restaurant.id, type: 'TAKEAWAY', source: 'TAKEAWAY_ONLINE',
    subtotal: 100, totalAmount: 90, loyaltyPointsUsed: 10, paymentStatus: 'PENDING', gatewayOrderId: 'order_reviewreward',
  } });
  const receipt = 'review_' + randomUUID();
  await db.paymentAttempt.create({ data: {
    receipt, orderId: order.id, requestHash: randomUUID(), merchantKeyHash: merchantHash(keyId), state: 'CREATED',
  } });
  const webhook = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: {
    id: 'pay_reviewreward', order_id: 'order_reviewreward', amount: 9000, currency: 'INR',
    status: 'captured', captured: true, amount_refunded: 0, method: 'upi',
  } } } });
  const signature = createHmac('sha256', webhookSecret).update(webhook).digest('hex');
  const deliver = (route: string, sig: string) => paymentRouter.request(route, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': sig }, body: webhook,
  });
  const invalid = await deliver('/razorpay/webhook/' + restaurant.id, '0'.repeat(64));
  assert.equal(invalid.status, 400);
  assert.equal(await db.paymentReviewEvent.count({ where: { orderId: order.id } }), 0);
  for (const route of ['/razorpay/webhook/' + restaurant.id, '/razorpay/webhook']) {
    const response = await deliver(route, signature);
    assert.equal(response.status, 200);
    const result = await response.json() as any;
    assert.equal(result.data.reviewRequired, true);
    assert.equal(result.data.confirmedOrderId, undefined);
  }
  const attempt = await db.paymentAttempt.findUniqueOrThrow({ where: { orderId: order.id } });
  assert.equal(attempt.providerOrderId, 'order_reviewreward');
  assert.equal(attempt.state, 'REVIEW');
  assert.equal(attempt.reviewPaymentId, 'pay_reviewreward');
  assert.equal(await db.paymentReviewEvent.count({ where: { orderId: order.id, eventType: 'CAPTURE_OBSERVED' } }), 1);
  assert.notEqual((await db.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus, 'CONFIRMED');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ id: 'pay_reviewreward', order_id: 'order_reviewreward',
    amount: 9000, currency: 'INR', status: 'captured', captured: true, amount_refunded: 0, method: 'upi' });
  try {
    const clientSignature = createHmac('sha256', keySecret).update('order_reviewreward|pay_reviewreward').digest('hex');
    const response = await paymentRouter.request('/razorpay/verify-client', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        razorpayOrderId: 'order_reviewreward', razorpayPaymentId: 'pay_reviewreward', razorpaySignature: clientSignature,
      }),
    });
    assert.equal(response.status, 400);
    assert.match((await response.json() as any).message, /manual reconciliation/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
