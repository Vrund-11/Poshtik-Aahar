import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { serve } from '@hono/node-server';
import { db } from '@foodmart/database';
import { encryptSecret } from '../lib/crypto';
import { signAccessToken } from '../lib/jwt';
import { merchantHash } from '../modules/payment/payment-attempts';
import { paymentRouter } from '../modules/payment/payment.controller';

test('refunds are tenant-scoped, capped, idempotent and reconciled against provider evidence', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_payment_refunds_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.ENABLE_TEST_REFUNDS, 'true');

  const keyId = 'rzp_test_refundfixture';
  const hookSecret = randomUUID();
  const restaurant = await db.restaurant.create({ data: {
    name: 'Refund test ' + randomUUID(), planExpiresAt: new Date(Date.now() + 86400_000),
    razorpayKeyId: keyId, razorpaySecretEnc: encryptSecret('refund-test-secret'),
    razorpayWebhookSecretEnc: encryptSecret(hookSecret),
    staff: { create: [
      { name: 'Owner 1', role: 'OWNER', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' },
      { name: 'Owner 2', role: 'OWNER', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' },
      { name: 'Chef', role: 'CHEF', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' },
      { name: 'Inactive', role: 'OWNER', isActive: false, email: randomUUID() + '@example.invalid', passwordHash: 'disabled' },
    ] },
  }, include: { staff: true } });
  const foreign = await db.restaurant.create({ data: {
    name: 'Foreign refund ' + randomUUID(), planExpiresAt: new Date(Date.now() + 86400_000),
    staff: { create: { name: 'Foreign owner', role: 'OWNER', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' } },
  }, include: { staff: true } });
  const owner1 = restaurant.staff[0];
  const owner2 = restaurant.staff[1];
  const chef = restaurant.staff[2];
  const inactive = restaurant.staff[3];
  const foreignOwner = foreign.staff[0];
  const providerPayments = new Map<string, { orderId: string; amount: number }>();
  const refunds = new Map<string, { id: string; payment_id: string; amount: number; currency: string; receipt: string; status: string }>();
  const posts: Array<{ paymentId: string; key: string | null; body: string }> = [];
  let refundNumber = 0;
  let timeoutPosts = 0;
  let releaseRetryPost!: () => void;
  const retryPostGate = new Promise<void>(resolve => { releaseRetryPost = resolve; });
  let announceRetryPost!: () => void;
  const retryPostStarted = new Promise<void>(resolve => { announceRetryPost = resolve; });

  async function makeOrder(label: string, late = false) {
    const gatewayOrderId = 'order_' + label + randomUUID().replaceAll('-', '');
    const paymentId = 'pay_' + label + randomUUID().replaceAll('-', '');
    const order = await db.order.create({ data: {
      restaurantId: restaurant.id, type: 'TAKEAWAY', source: 'TAKEAWAY_ONLINE',
      subtotal: 50, totalAmount: 50, gatewayOrderId,
      paymentStatus: late ? 'FAILED' : 'CONFIRMED', status: late ? 'CANCELLED' : 'RECEIVED',
      gatewayPaymentId: late ? null : paymentId,
      ...(late ? {} : { payment: { create: {
        amount: 50, method: 'UPI', status: 'CONFIRMED', confirmedAt: new Date(),
      } } }),
    } });
    const attempt = await db.paymentAttempt.create({ data: {
      receipt: 'fm_' + randomUUID(), orderId: order.id, requestHash: randomUUID(),
      merchantKeyHash: merchantHash(keyId), providerOrderId: gatewayOrderId,
      reviewPaymentId: late ? paymentId : null, state: late ? 'REVIEW' : 'CONFIRMED',
    } });
    if (late) await db.paymentReviewEvent.create({ data: {
      receipt: attempt.receipt, orderId: order.id, restaurantId: restaurant.id,
      eventType: 'CAPTURE_OBSERVED', paymentId, providerOrderId: gatewayOrderId,
      dedupeKey: attempt.receipt + ':capture:' + paymentId,
      reason: 'CAPTURE_AFTER_SESSION_CLOSE',
    } });
    providerPayments.set(paymentId, { orderId: gatewayOrderId, amount: 5000 });
    return { order, paymentId };
  }

  const normal = await makeOrder('normal');
  const uncertain = await makeOrder('timeout');
  const concurrent = await makeOrder('concurrent');
  const late = await makeOrder('late', true);
  const inflight = await makeOrder('inflight');
  const failure = await makeOrder('failure');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const parsed = new URL(request.url);
    if (parsed.origin !== 'https://api.razorpay.com') return originalFetch(input, init);
    const path = parsed.pathname;
    const paymentMatch = path.match(/^\/v1\/payments\/(pay_[A-Za-z0-9]+)$/);
    if (paymentMatch && request.method === 'GET') {
      const row = providerPayments.get(paymentMatch[1]);
      if (!row) return new Response('missing', { status: 404 });
      return Response.json({ id: paymentMatch[1], order_id: row.orderId, amount: row.amount,
        amount_refunded: 0, currency: 'INR', status: 'captured', captured: true });
    }
    const listMatch = path.match(/^\/v1\/payments\/(pay_[A-Za-z0-9]+)\/refunds$/);
    if (listMatch && request.method === 'GET') {
      return Response.json({ items: Array.from(refunds.values()).filter(row => row.payment_id === listMatch[1]) });
    }
    const createMatch = path.match(/^\/v1\/payments\/(pay_[A-Za-z0-9]+)\/refund$/);
    if (createMatch && request.method === 'POST') {
      const body = await request.text();
      posts.push({ paymentId: createMatch[1], key: request.headers.get('X-Refund-Idempotency'), body });
      if (createMatch[1] === uncertain.paymentId && timeoutPosts++ === 0) throw new Error('synthetic timeout');
      if (createMatch[1] === uncertain.paymentId && timeoutPosts === 2) {
        announceRetryPost();
        await retryPostGate;
      }
      const parsedBody = JSON.parse(body);
      const row = { id: 'rfnd_test' + ++refundNumber, payment_id: createMatch[1],
        amount: parsedBody.amount, currency: 'INR', receipt: parsedBody.receipt,
        status: createMatch[1] === normal.paymentId ? 'pending' : 'processed' };
      refunds.set(row.id, row);
      // Simulate provider acceptance while its original request is still in flight.
      if (createMatch[1] === inflight.paymentId) return new Response('in flight', { status: 409 });
      if (createMatch[1] === failure.paymentId) row.status = 'pending';
      return Response.json(row);
    }
    const getMatch = path.match(/^\/v1\/refunds\/(rfnd_[A-Za-z0-9]+)$/);
    if (getMatch && request.method === 'GET') {
      const row = refunds.get(getMatch[1]);
      if (!row) return new Response('missing', { status: 404 });
      return Response.json(row);
    }
    return new Response('unexpected provider path', { status: 500 });
  };

  const server = serve({ fetch: paymentRouter.fetch, hostname: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  t.after(async () => {
    server.close();
    globalThis.fetch = originalFetch;
    await db.paymentRefundEvent.deleteMany({ where: { refund: { restaurantId: restaurant.id } } });
    await db.paymentRefund.deleteMany({ where: { restaurantId: restaurant.id } });
    await db.paymentReviewEvent.deleteMany({ where: { restaurantId: restaurant.id } });
    await db.payment.deleteMany({ where: { order: { restaurantId: restaurant.id } } });
    await db.order.deleteMany({ where: { restaurantId: restaurant.id } });
    await db.restaurant.deleteMany({ where: { id: { in: [restaurant.id, foreign.id] } } });
    await db.$disconnect();
  });
  const base = 'http://127.0.0.1:' + address.port;
  const token = (staff: typeof owner1, restaurantId: string) =>
    signAccessToken({ userId: staff.id, restaurantId, email: staff.email, role: staff.role }, '5m');
  const request = (bearer: string | null, body: object) => fetch(base + '/refunds', {
    method: 'POST', headers: { 'Content-Type': 'application/json',
      ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}) },
    body: JSON.stringify(body),
  });
  const retry = (bearer: string, refundId: string) => fetch(base + '/refunds/' + refundId + '/retry', {
    method: 'POST', headers: { Authorization: 'Bearer ' + bearer },
  });
  const body = (orderId: string, paymentId: string, amountPaise: number, requestId = randomUUID()) => ({
    requestId, orderId, paymentId, amountPaise, reason: 'Customer approved refund',
  });
  const ownerToken = token(owner1, restaurant.id);
  const secondToken = token(owner2, restaurant.id);
  const preview = (bearer: string | null, orderId = normal.order.id, paymentId = normal.paymentId) =>
    fetch(base + '/refunds/preview', { method: 'POST', headers: { 'Content-Type': 'application/json',
      ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}) }, body: JSON.stringify({ orderId, paymentId }) });
  assert.equal((await preview(null)).status, 401);
  assert.equal((await preview(token(chef, restaurant.id))).status, 403);
  assert.equal((await preview(token(inactive, restaurant.id))).status, 403);
  assert.equal((await preview(token(foreignOwner, foreign.id))).status, 409);
  const initialPreview = await preview(ownerToken);
  assert.equal(initialPreview.status, 200);
  assert.equal((await initialPreview.json()).data.availablePaise, 5000);
  const firstBody = body(normal.order.id, normal.paymentId, 3000);
  assert.equal((await request(null, firstBody)).status, 401);
  assert.equal((await request(token(chef, restaurant.id), firstBody)).status, 403);
  assert.equal((await request(token(inactive, restaurant.id), firstBody)).status, 403);
  assert.equal((await request(token(foreignOwner, foreign.id), firstBody)).status, 409);
  assert.equal(posts.length, 0);

  const firstResponse = await request(ownerToken, firstBody);
  assert.equal(firstResponse.status, 200);
  const first = (await firstResponse.json()).data;
  assert.equal(first.state, 'PENDING');
  const afterPreview = (await (await preview(ownerToken)).json()).data;
  assert.equal(afterPreview.reservedPaise, 3000);
  assert.equal(afterPreview.availablePaise, 2000);
  assert.equal(posts.length, 1);
  const duplicate = await request(ownerToken, firstBody);
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).data.id, first.id);
  assert.equal(posts.length, 1);
  assert.equal((await request(ownerToken, { ...firstBody, amountPaise: 2000 })).status, 409);
  const secondResponse = await request(ownerToken, body(normal.order.id, normal.paymentId, 2000));
  assert.equal(secondResponse.status, 200);
  const second = (await secondResponse.json()).data;
  assert.equal(second.state, 'PENDING');
  const hookTime = Math.floor(Date.now() / 1000) - 1;
  const hookEntity = refunds.get(second.providerRefundId)!;
  hookEntity.status = 'processed';
  const hookPayload = JSON.stringify({ event: 'refund.processed', created_at: hookTime,
    payload: { refund: { entity: hookEntity } } });
  const hookUrl = base + '/razorpay/webhook/' + restaurant.id;
  const badHook = await fetch(hookUrl, { method: 'POST',
    headers: { 'x-razorpay-signature': '0'.repeat(64) }, body: hookPayload });
  assert.equal(badHook.status, 400);
  const hookSignature = createHmac('sha256', hookSecret).update(hookPayload).digest('hex');
  const validHook = () => fetch(hookUrl, { method: 'POST',
    headers: { 'x-razorpay-signature': hookSignature }, body: hookPayload });
  assert.equal((await validHook()).status, 200);
  assert.equal((await validHook()).status, 200);
  const secondAfter = await db.paymentRefund.findUniqueOrThrow({ where: { id: second.id } });
  assert.equal(secondAfter.state, 'PROCESSED');
  assert.equal(secondAfter.processedAt?.getTime(), hookTime * 1000);
  assert.equal(await db.paymentRefundEvent.count({ where: { refundId: second.id } }), 3);
  assert.equal((await request(ownerToken, body(normal.order.id, normal.paymentId, 1))).status, 409);
  assert.equal(posts.length, 2);
  refunds.get(first.providerRefundId)!.status = 'processed';
  const processed = await retry(ownerToken, first.id);
  assert.equal(processed.status, 200);
  assert.equal((await processed.json()).data.state, 'PROCESSED');
  assert.equal(await db.paymentRefundEvent.count({ where: { refundId: first.id } }), 3);

  const timeoutBody = body(uncertain.order.id, uncertain.paymentId, 1000);
  const timeoutResponse = await request(secondToken, timeoutBody);
  assert.equal(timeoutResponse.status, 200);
  const unknown = (await timeoutResponse.json()).data;
  assert.equal(unknown.state, 'UNKNOWN');
  const firstRetry = retry(secondToken, unknown.id);
  await retryPostStarted;
  const blockedRetry = await retry(secondToken, unknown.id);
  assert.equal(blockedRetry.status, 409);
  releaseRetryPost();
  const afterRetry = await firstRetry;
  assert.equal(afterRetry.status, 200);
  assert.equal((await afterRetry.json()).data.state, 'PROCESSED');
  const timeoutCalls = posts.filter(post => post.paymentId === uncertain.paymentId);
  assert.equal(timeoutCalls.length, 2);
  assert.equal(timeoutCalls[0].key, timeoutCalls[1].key);
  assert.equal(timeoutCalls[0].body, timeoutCalls[1].body);

  const concurrentBodies = [
    body(concurrent.order.id, concurrent.paymentId, 3000),
    body(concurrent.order.id, concurrent.paymentId, 3000),
  ];
  const concurrentResponses = await Promise.all(concurrentBodies.map(entry => request(secondToken, entry)));
  assert.deepEqual(concurrentResponses.map(response => response.status).sort(), [200, 409]);
  assert.equal(posts.filter(post => post.paymentId === concurrent.paymentId).length, 1);

  const inflightResponse = await request(secondToken, body(inflight.order.id, inflight.paymentId, 1000));
  const inflightRefund = (await inflightResponse.json()).data;
  assert.equal(inflightRefund.state, 'UNKNOWN');
  assert.equal((await (await retry(secondToken, inflightRefund.id)).json()).data.state, 'PROCESSED');
  assert.equal(posts.filter(post => post.paymentId === inflight.paymentId).length, 1);

  const failureResponse = await request(secondToken, body(failure.order.id, failure.paymentId, 1000));
  const failedRefund = (await failureResponse.json()).data;
  assert.equal(failedRefund.state, 'PENDING');
  const failedEntity = refunds.get(failedRefund.providerRefundId)!;
  failedEntity.status = 'failed';
  const failedPayload = JSON.stringify({ event: 'refund.failed', created_at: hookTime,
    payload: { refund: { entity: failedEntity } } });
  const failedSignature = createHmac('sha256', hookSecret).update(failedPayload).digest('hex');
  const failedWebhook = () => fetch(hookUrl, { method: 'POST',
    headers: { 'x-razorpay-signature': failedSignature }, body: failedPayload });
  assert.equal((await failedWebhook()).status, 200);
  assert.equal((await failedWebhook()).status, 200);
  assert.equal((await db.paymentRefund.findUniqueOrThrow({ where: { id: failedRefund.id } })).state, 'FAILED');
  assert.equal((await (await preview(secondToken, failure.order.id, failure.paymentId)).json()).data.availablePaise, 5000);

  const lateResponse = await request(secondToken, body(late.order.id, late.paymentId, 5000));
  assert.equal(lateResponse.status, 200);
  assert.equal((await lateResponse.json()).data.state, 'PROCESSED');
  assert.equal(await db.payment.count({ where: { orderId: late.order.id } }), 0);
  const normalAfter = await db.order.findUniqueOrThrow({ where: { id: normal.order.id }, include: { payment: true } });
  assert.equal(normalAfter.paymentStatus, 'CONFIRMED');
  assert.equal(normalAfter.gatewayPaymentId, normal.paymentId);
  assert.equal(Number(normalAfter.payment?.amount), 50);
  const lateAfter = await db.order.findUniqueOrThrow({ where: { id: late.order.id } });
  assert.equal(lateAfter.status, 'CANCELLED');
  assert.equal(lateAfter.paymentStatus, 'FAILED');

  const listed = await fetch(base + '/refunds', { headers: { Authorization: 'Bearer ' + ownerToken } });
  assert.equal(listed.status, 200);
  const rows = (await listed.json()).data;
  assert.equal(rows.length, 7);
  assert.ok(rows.every((row: { requestBody?: unknown; idempotencyKey?: unknown }) =>
    row.requestBody === undefined && row.idempotencyKey === undefined));
  const foreignList = await fetch(base + '/refunds', { headers: { Authorization: 'Bearer ' + token(foreignOwner, foreign.id) } });
  assert.equal((await foreignList.json()).data.length, 0);
});
