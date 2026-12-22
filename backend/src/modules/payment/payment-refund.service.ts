import crypto from 'node:crypto';
import { db, type PaymentRefund } from '@foodmart/database';
import { env } from '../../config/env';
import { decryptSecret } from '../../lib/crypto';
import { inspectProviderPayment, merchantHash } from './payment-attempts';
import {
  createProviderRefund, fetchProviderRefund, findProviderRefundByReceipt, parseRefund, type ProviderRefund,
} from './payment-refund-provider';
import { verifyRazorpayWebhookSignature } from './payment.service';

type RefundInput = {
  restaurantId: string; actorId: string; orderId: string; paymentId: string;
  amountPaise: number; reason: string; requestId: string;
};

function providerKeys(restaurant: { razorpayKeyId: string | null; razorpaySecretEnc: string | null }) {
  if (!restaurant.razorpayKeyId || !restaurant.razorpaySecretEnc ||
      !/^rzp_test_[A-Za-z0-9]+$/.test(restaurant.razorpayKeyId)) {
    throw new Error('Restaurant Razorpay test keys are required');
  }
  return { keyId: restaurant.razorpayKeyId, keySecret: decryptSecret(restaurant.razorpaySecretEnc) };
}

function assertRefundsEnabled() {
  if (env.ENABLE_TEST_REFUNDS !== 'true') throw new Error('Test refunds are not enabled');
}

function receiptFromBody(refund: PaymentRefund) {
  const body = JSON.parse(refund.requestBody);
  if (body.amount !== refund.amountPaise || typeof body.receipt !== 'string') {
    throw new Error('Saved refund request is invalid');
  }
  return body.receipt as string;
}

async function recordOutcome(refund: PaymentRefund, result: ProviderRefund, actorId?: string, observedAt?: Date) {
  if (result.paymentId !== refund.paymentId || result.amountPaise !== refund.amountPaise ||
      result.receipt !== receiptFromBody(refund) ||
      (refund.providerRefundId && refund.providerRefundId !== result.id)) {
    throw new Error('Provider refund does not match the saved request');
  }
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${refund.orderId} FOR UPDATE`;
    const current = await tx.paymentRefund.findUniqueOrThrow({ where: { id: refund.id } });
    if (current.providerRefundId && current.providerRefundId !== result.id) {
      throw new Error('Conflicting provider refund ID');
    }
    if (current.state === 'PROCESSED' || current.state === 'FAILED') {
      if (current.state !== result.status.toUpperCase()) {
        await tx.paymentRefundEvent.create({ data: {
          refundId: refund.id, eventType: 'PROVIDER_STATUS_CONFLICT', providerRefundId: result.id,
          providerStatus: result.status, actorId,
          reason: `Local terminal state ${current.state} conflicts with provider status`,
        } });
      }
      return current;
    }
    const state = result.status.toUpperCase();
    const updated = await tx.paymentRefund.update({ where: { id: refund.id }, data: {
      providerRefundId: result.id, state,
      errorCode: null, leaseUntil: null,
      ...(state === 'PROCESSED' ? { processedAt: current.processedAt || observedAt || new Date() } : {}),
    } });
    await tx.paymentRefundEvent.create({ data: {
      refundId: refund.id, eventType: 'PROVIDER_STATUS', providerRefundId: result.id,
      providerStatus: result.status, actorId,
      evidence: { amountPaise: result.amountPaise, receipt: result.receipt },
    } });
    return updated;
  });
}

async function markUncertain(refund: PaymentRefund, actorId?: string) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${refund.orderId} FOR UPDATE`;
    const current = await tx.paymentRefund.findUniqueOrThrow({ where: { id: refund.id } });
    if (current.state === 'PROCESSED' || current.state === 'FAILED') return current;
    const state = current.providerRefundId ? 'PENDING' : 'UNKNOWN';
    const updated = await tx.paymentRefund.update({ where: { id: refund.id }, data: {
      state, errorCode: 'PROVIDER_UNCERTAIN', leaseUntil: null,
    } });
    await tx.paymentRefundEvent.create({ data: {
      refundId: refund.id, eventType: 'PROVIDER_UNCERTAIN', actorId,
      reason: 'RETRY_SAME_IDEMPOTENCY_KEY',
    } });
    return updated;
  });
}

export class PaymentRefundService {
  static async preview(restaurantId: string, orderId: string, paymentId: string) {
    // The same capture validation is used on submission; the estimate is not a reservation.
    const order = await db.order.findFirst({
      where: { id: orderId, restaurantId }, include: { payment: true, paymentAttempt: true },
    });
    if (!order?.gatewayOrderId || !/^order_[A-Za-z0-9]+$/.test(order.gatewayOrderId)) throw new Error('Gateway order not found');
    const normal = order.gatewayPaymentId === paymentId && order.paymentStatus === 'CONFIRMED' &&
      order.payment?.status === 'CONFIRMED' && Number(order.payment.amount) === Number(order.totalAmount);
    const late = order.paymentAttempt?.state === 'REVIEW' && Boolean(await db.paymentReviewEvent.findFirst({
      where: { receipt: order.paymentAttempt.receipt, eventType: 'CAPTURE_OBSERVED', paymentId },
    }));
    if (!normal && !late) throw new Error('Provider capture is not linked to this order');
    const restaurant = await db.restaurant.findUniqueOrThrow({ where: { id: restaurantId },
      select: { razorpayKeyId: true, razorpaySecretEnc: true } });
    const keys = providerKeys(restaurant);
    if (!order.paymentAttempt || order.paymentAttempt.merchantKeyHash !== merchantHash(keys.keyId)) {
      throw new Error('Merchant account does not match the original checkout');
    }
    const payment = await inspectProviderPayment(keys, paymentId);
    const capturedPaise = Math.round(Number(order.totalAmount) * 100);
    if (payment.providerOrderId !== order.gatewayOrderId || payment.amountPaise !== capturedPaise ||
        !payment.captured || !['captured', 'refunded'].includes(payment.status)) {
      throw new Error('No matching captured provider payment');
    }
    const totals = await db.paymentRefund.groupBy({ by: ['state'], where: {
      restaurantId, paymentId, state: { in: ['REQUESTED', 'UNKNOWN', 'PENDING', 'PROCESSED'] },
    }, _sum: { amountPaise: true } });
    const reservedPaise = totals.filter(row => row.state !== 'PROCESSED')
      .reduce((sum, row) => sum + (row._sum.amountPaise || 0), 0);
    const processedPaise = totals.find(row => row.state === 'PROCESSED')?._sum.amountPaise || 0;
    return { orderId, paymentId, capturedPaise, providerRefundedPaise: payment.refundedPaise,
      reservedPaise, processedPaise,
      availablePaise: Math.max(0, capturedPaise - Math.max(payment.refundedPaise, processedPaise) - reservedPaise),
      checkedAt: new Date().toISOString() };
  }

  static async request(input: RefundInput) {
    assertRefundsEnabled();
    if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0 ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.requestId)) {
      throw new Error('Invalid refund request');
    }
    const idempotencyKey = 'fm_refund_' + input.requestId.replaceAll('-', '');
    const existing = await db.paymentRefund.findUnique({ where: { idempotencyKey } });
    if (existing) {
      if (existing.restaurantId !== input.restaurantId || existing.orderId !== input.orderId ||
          existing.paymentId !== input.paymentId || existing.amountPaise !== input.amountPaise ||
          existing.reason !== input.reason) throw new Error('Refund request details changed');
      return existing;
    }
    const order = await db.order.findFirst({
      where: { id: input.orderId, restaurantId: input.restaurantId },
      include: { payment: true, paymentAttempt: true },
    });
    if (!order || !order.gatewayOrderId || !/^order_[A-Za-z0-9]+$/.test(order.gatewayOrderId)) {
      throw new Error('Gateway order not found');
    }
    const normalCapture = order.gatewayPaymentId === input.paymentId &&
      order.paymentStatus === 'CONFIRMED' && order.payment?.status === 'CONFIRMED' &&
      Number(order.payment.amount) === Number(order.totalAmount);
    const lateCapture = order.paymentAttempt?.state === 'REVIEW' &&
      Boolean(await db.paymentReviewEvent.findFirst({ where: {
        receipt: order.paymentAttempt.receipt, eventType: 'CAPTURE_OBSERVED',
        paymentId: input.paymentId,
      } }));
    if (!normalCapture && !lateCapture) throw new Error('Provider capture is not linked to this order');
    const restaurant = await db.restaurant.findUniqueOrThrow({
      where: { id: input.restaurantId },
      select: { razorpayKeyId: true, razorpaySecretEnc: true },
    });
    const keys = providerKeys(restaurant);
    if (!order.paymentAttempt || order.paymentAttempt.merchantKeyHash !== merchantHash(keys.keyId)) {
      throw new Error('Merchant account does not match the original checkout');
    }
    const payment = await inspectProviderPayment(keys, input.paymentId);
    const capturedPaise = Math.round(Number(order.totalAmount) * 100);
    if (payment.providerOrderId !== order.gatewayOrderId ||
        payment.amountPaise !== capturedPaise || !payment.captured ||
        !['captured', 'refunded'].includes(payment.status)) {
      throw new Error('No matching captured provider payment');
    }
    const refundId = crypto.randomUUID();
    const receipt = 'fm_rf_' + input.requestId.replaceAll('-', '');
    const requestBody = JSON.stringify({
      amount: input.amountPaise, speed: 'normal', receipt,
      notes: { foodmart_order_id: order.id, foodmart_refund_id: refundId },
    });
    const refund = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${order.id} FOR UPDATE`;
      const duplicate = await tx.paymentRefund.findUnique({ where: { idempotencyKey } });
      if (duplicate) {
        if (duplicate.restaurantId !== input.restaurantId || duplicate.orderId !== input.orderId ||
            duplicate.paymentId !== input.paymentId || duplicate.amountPaise !== input.amountPaise ||
            duplicate.reason !== input.reason) throw new Error('Refund request details changed');
        return { row: duplicate, created: false };
      }
      const refundTotals = await tx.paymentRefund.groupBy({
        by: ['state'],
        where: { restaurantId: input.restaurantId, paymentId: input.paymentId,
          state: { in: ['REQUESTED', 'UNKNOWN', 'PENDING', 'PROCESSED'] } },
        _sum: { amountPaise: true },
      });
      const reservedPaise = refundTotals.filter(row => row.state !== 'PROCESSED')
        .reduce((sum, row) => sum + (row._sum.amountPaise || 0), 0);
      const processedPaise = refundTotals.find(row => row.state === 'PROCESSED')?._sum.amountPaise || 0;
      const available = capturedPaise - Math.max(payment.refundedPaise, processedPaise) - reservedPaise;
      if (input.amountPaise > available) throw new Error('Refund exceeds the unrefunded captured amount');
      const row = await tx.paymentRefund.create({ data: {
        id: refundId, restaurantId: input.restaurantId, orderId: order.id,
        paymentId: input.paymentId, amountPaise: input.amountPaise, idempotencyKey,
        requestBody, state: 'REQUESTED', reason: input.reason, requestedById: input.actorId,
        leaseUntil: new Date(Date.now() + 120000),
      } });
      await tx.paymentRefundEvent.create({ data: {
        refundId: row.id, eventType: 'REQUESTED', actorId: input.actorId,
        evidence: { capturedPaise, providerRefundedPaise: payment.refundedPaise,
          reservedPaise, processedPaise },
      } });
      return { row, created: true };
    });
    if (!refund.created) return refund.row;
    try {
      const result = await createProviderRefund(keys, input.paymentId, idempotencyKey, requestBody);
      return await recordOutcome(refund.row, result, input.actorId);
    } catch {
      return markUncertain(refund.row, input.actorId);
    }
  }

  static async retry(restaurantId: string, actorId: string, refundId: string) {
    const refund = await db.paymentRefund.findFirst({ where: { id: refundId, restaurantId } });
    if (!refund) throw new Error('Refund not found');
    if (refund.state === 'PROCESSED' || refund.state === 'FAILED') return refund;
    const order = await db.order.findUniqueOrThrow({
      where: { id: refund.orderId }, include: { paymentAttempt: true },
    });
    const restaurant = await db.restaurant.findUniqueOrThrow({
      where: { id: restaurantId }, select: { razorpayKeyId: true, razorpaySecretEnc: true },
    });
    const keys = providerKeys(restaurant);
    if (!order.paymentAttempt || order.paymentAttempt.merchantKeyHash !== merchantHash(keys.keyId)) {
      throw new Error('Merchant account does not match the original checkout');
    }
    const receipt = receiptFromBody(refund);
    const claimed = await db.paymentRefund.updateMany({
      where: { id: refund.id, restaurantId, state: { in: ['REQUESTED', 'UNKNOWN', 'PENDING'] },
        OR: [{ leaseUntil: null }, { leaseUntil: { lte: new Date() } }] },
      data: { leaseUntil: new Date(Date.now() + 120000) },
    });
    if (!claimed.count) throw new Error('Refund retry is already in progress');
    try {
      let result = refund.providerRefundId
        ? await fetchProviderRefund(keys, refund.providerRefundId, refund.paymentId, refund.amountPaise, receipt)
        : await findProviderRefundByReceipt(keys, refund.paymentId, refund.amountPaise, receipt);
      if (!result) {
        if (env.ENABLE_TEST_REFUNDS !== 'true') throw new Error('New refund submissions are disabled');
        result = await createProviderRefund(keys, refund.paymentId, refund.idempotencyKey, refund.requestBody);
      }
      return await recordOutcome(refund, result, actorId);
    } catch {
      return markUncertain(refund, actorId);
    }
  }

  static async reconcilePending() {
    if (env.ENABLE_TEST_REFUNDS !== 'true') return;
    const due = await db.paymentRefund.findMany({
      where: { state: { in: ['REQUESTED', 'UNKNOWN', 'PENDING'] },
        updatedAt: { lt: new Date(Date.now() - 60000) },
        OR: [{ leaseUntil: null }, { leaseUntil: { lte: new Date() } }] },
      orderBy: { updatedAt: 'asc' }, take: 10,
    });
    for (const refund of due) {
      try {
        await PaymentRefundService.retry(refund.restaurantId, 'SYSTEM', refund.id);
      } catch (error) {
        console.warn('[payments] Refund needs reconciliation', { refundId: refund.id });
      }
    }
  }

  static async handleSignedWebhook(rawBody: string, signature: string, restaurantId: string) {
    const restaurant = await db.restaurant.findUnique({
      where: { id: restaurantId }, select: { razorpayWebhookSecretEnc: true },
    });
    if (!restaurant?.razorpayWebhookSecretEnc || !verifyRazorpayWebhookSignature(
      rawBody, signature, decryptSecret(restaurant.razorpayWebhookSecretEnc)
    )) throw new Error('Invalid restaurant refund webhook signature');
    let event: any;
    try { event = JSON.parse(rawBody); } catch { throw new Error('Malformed refund webhook JSON'); }
    if (!['refund.created', 'refund.processed', 'refund.failed'].includes(event?.event)) {
      return { ignored: true };
    }
    const entity = event?.payload?.refund?.entity;
    const providerRefundId = entity?.id;
    const providerReceipt = entity?.receipt;
    if (typeof providerRefundId !== 'string' || !/^rfnd_[A-Za-z0-9]+$/.test(providerRefundId) ||
        typeof providerReceipt !== 'string') throw new Error('Invalid refund webhook entity');
    const suffix = /^fm_rf_([a-f0-9]{32})$/.exec(providerReceipt)?.[1];
    const byProviderId = await db.paymentRefund.findFirst({ where: { restaurantId, providerRefundId } });
    const byReceipt = suffix ? await db.paymentRefund.findFirst({ where: {
      restaurantId, idempotencyKey: 'fm_refund_' + suffix,
    } }) : null;
    if (byProviderId && byReceipt && byProviderId.id !== byReceipt.id) {
      throw new Error('Refund webhook identifiers match different requests');
    }
    const refund = byProviderId || byReceipt;
    if (!refund) throw new Error('Refund webhook has no matching request');
    const result = parseRefund(entity, refund.paymentId, refund.amountPaise, receiptFromBody(refund));
    if ((event.event === 'refund.processed' && result.status !== 'processed') ||
        (event.event === 'refund.failed' && result.status !== 'failed')) {
      throw new Error('Refund webhook event and status disagree');
    }
    const eventTime = Number.isSafeInteger(event.created_at) &&
      event.created_at >= 1577836800 && event.created_at <= Date.now() / 1000 + 300
      ? new Date(event.created_at * 1000) : undefined;
    const updated = await recordOutcome(refund, result, undefined,
      event.event === 'refund.processed' ? eventTime : undefined);
    return { refundId: updated.id, state: updated.state };
  }
}
