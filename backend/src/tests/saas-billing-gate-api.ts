import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { env } from '../config/env';
import { BillingService } from '../modules/billing/billing.service';

test('subscription plan activates only after captured Razorpay test payment', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_saas_billing_gate_20261216');
  assert.equal(process.env.NODE_ENV, 'test');
  const oldId = env.RAZORPAY_KEY_ID;
  const oldSecret = env.RAZORPAY_KEY_SECRET;
  const originalFetch = globalThis.fetch;
  const restaurant = await db.restaurant.create({
    data: { name: 'Billing gate ' + randomUUID(), planExpiresAt: new Date(Date.now() + 86400_000), plan: 'BASIC' },
  });
  t.after(async () => {
    env.RAZORPAY_KEY_ID = oldId;
    env.RAZORPAY_KEY_SECRET = oldSecret;
    globalThis.fetch = originalFetch;
    await db.subscriptionPayment.deleteMany({ where: { restaurantId: restaurant.id } });
    await db.restaurant.delete({ where: { id: restaurant.id } });
    await db.$disconnect();
  });

  env.RAZORPAY_KEY_ID = 'rzp_live_not_allowed';
  env.RAZORPAY_KEY_SECRET = 'live-secret';
  await assert.rejects(BillingService.createCheckout(restaurant.id, 'MONTHLY'), /Only Razorpay test/);
  assert.equal(await db.subscriptionPayment.count({ where: { restaurantId: restaurant.id } }), 0);

  env.RAZORPAY_KEY_ID = 'rzp_test_fixture';
  env.RAZORPAY_KEY_SECRET = 'fixture-secret';
  const providerOrderId = 'order_SAAS123';
  globalThis.fetch = async (_input, init) => {
    if (init?.method === 'POST') return Response.json({ id: providerOrderId });
    throw new Error('Unexpected provider request');
  };
  const checkout = await BillingService.createCheckout(restaurant.id, 'MONTHLY');
  assert.equal(checkout.razorpayOrderId, providerOrderId);
  assert.equal(checkout.amountPaise, 49900);
  const paymentId = 'pay_SAAS123';
  const signature = createHmac('sha256', env.RAZORPAY_KEY_SECRET)
    .update(providerOrderId + '|' + paymentId).digest('hex');
  const verify = () => BillingService.verifyCheckout(restaurant.id, {
    razorpayOrderId: providerOrderId, razorpayPaymentId: paymentId, razorpaySignature: signature,
  });
  globalThis.fetch = async () => Response.json({
    id: paymentId, order_id: providerOrderId, amount: 49900, currency: 'INR',
    status: 'authorized', captured: false, amount_refunded: 0, method: 'upi',
  });
  await assert.rejects(verify(), /No matching capture/);
  assert.equal((await db.restaurant.findUniqueOrThrow({ where: { id: restaurant.id } })).plan, 'BASIC');
  globalThis.fetch = async () => Response.json({
    id: paymentId, order_id: providerOrderId, amount: 49900, currency: 'INR',
    status: 'captured', captured: true, amount_refunded: 0, method: 'upi',
  });
  const settled = await verify();
  assert.equal(settled.status, 'CONFIRMED');
  assert.equal((await db.restaurant.findUniqueOrThrow({ where: { id: restaurant.id } })).plan, 'GROWTH');
  assert.equal((await BillingService.verifyCheckout(restaurant.id, {
    razorpayOrderId: providerOrderId, razorpayPaymentId: paymentId, razorpaySignature: signature,
  })).status, 'CONFIRMED');
});
