import { db } from '@foodmart/database';
import { decryptSecret } from '../../lib/crypto';
import { inspectProviderPayment, merchantHash } from './payment-attempts';

export async function recordRefundedCapture(input: {
  receipt: string; restaurantId: string; actorId: string; paymentId: string;
}) {
  // A single payment lookup cannot establish that the entire provider order is resolved.
  // Only record an outcome for an already observed capture and keep the review open.
  const observed = await db.paymentReviewEvent.findFirst({ where: {
    receipt: input.receipt, restaurantId: input.restaurantId,
    eventType: 'CAPTURE_OBSERVED', paymentId: input.paymentId,
  } });
  if (!observed) throw new Error('Recorded capture not found');
  const provider = await checkPaymentReview(input);
  if (!provider.captured || provider.status !== 'refunded' || provider.refundedPaise !== provider.amountPaise) {
    throw new Error('Provider has not confirmed a full refund for this capture');
  }
  return db.$transaction(async tx => {
    const attempt = await tx.paymentAttempt.findUnique({ where: { receipt: input.receipt },
      include: { order: { select: { restaurantId: true } } } });
    if (!attempt || attempt.order.restaurantId !== input.restaurantId || attempt.state !== 'REVIEW') {
      throw new Error('Payment review is no longer open');
    }
    await tx.paymentReviewEvent.createMany({ data: [{
      receipt: attempt.receipt, orderId: attempt.orderId, restaurantId: input.restaurantId,
      eventType: 'CAPTURE_FULLY_REFUNDED', paymentId: input.paymentId,
      providerOrderId: provider.providerOrderId, amountPaise: provider.amountPaise,
      actorId: input.actorId, dedupeKey: `${attempt.receipt}:fully-refunded:${input.paymentId}`,
      evidence: { status: provider.status, refundedPaise: provider.refundedPaise },
    }], skipDuplicates: true });
    return { paymentId: input.paymentId, status: 'FULLY_REFUNDED', reviewOpen: true };
  });
}

export async function checkPaymentReview(input: {
  receipt: string; restaurantId: string; actorId: string; paymentId?: string;
}) {
  const attempt = await db.paymentAttempt.findUnique({
    where: { receipt: input.receipt },
    include: { order: { select: { restaurantId: true, totalAmount: true, status: true, paymentStatus: true } } },
  });
  if (!attempt || attempt.order.restaurantId !== input.restaurantId) {
    throw new Error('Payment review not found');
  }
  if (attempt.state !== 'REVIEW') throw new Error('Payment review is no longer open');
  const paymentId = input.paymentId || attempt.reviewPaymentId;
  if (!paymentId) throw new Error('A provider payment ID is required for this check');
  const providerOrderId = attempt.providerOrderId;
  if (!providerOrderId || !/^order_[A-Za-z0-9]+$/.test(providerOrderId)) {
    throw new Error('Provider order is not linked');
  }
  const restaurant = await db.restaurant.findUnique({
    where: { id: input.restaurantId },
    select: { razorpayKeyId: true, razorpaySecretEnc: true },
  });
  if (!restaurant?.razorpayKeyId || !restaurant.razorpaySecretEnc ||
      merchantHash(restaurant.razorpayKeyId) !== attempt.merchantKeyHash) {
    throw new Error('Merchant account changed; provider check requires reconciliation');
  }
  const keys = { keyId: restaurant.razorpayKeyId, keySecret: decryptSecret(restaurant.razorpaySecretEnc) };
  let provider;
  try {
    provider = await inspectProviderPayment(keys, paymentId);
  } catch (error) {
    const reason = error instanceof Error && error.message === 'Invalid provider payment response'
      ? 'INVALID_PROVIDER_RESPONSE' : 'PROVIDER_LOOKUP_FAILED';
    await db.paymentReviewEvent.create({ data: {
      receipt: attempt.receipt, orderId: attempt.orderId, restaurantId: input.restaurantId,
      eventType: 'PROVIDER_CHECK_FAILED', paymentId, providerOrderId,
      actorId: input.actorId, reason,
    } });
    throw new Error('Provider check failed; leave this review open and retry');
  }
  const expectedPaise = Math.round(Number(attempt.order.totalAmount) * 100);
  const matches = provider.providerOrderId === providerOrderId &&
    provider.amountPaise === expectedPaise;
  await db.paymentReviewEvent.create({ data: {
    receipt: attempt.receipt, orderId: attempt.orderId, restaurantId: input.restaurantId,
    eventType: matches ? 'PROVIDER_CHECK' : 'PROVIDER_MISMATCH',
    paymentId, providerOrderId: provider.providerOrderId, amountPaise: provider.amountPaise,
    actorId: input.actorId, reason: matches ? null : 'ORDER_OR_AMOUNT_MISMATCH',
    evidence: {
      status: provider.status, captured: provider.captured, refundedPaise: provider.refundedPaise,
      orderStatus: attempt.order.status, paymentStatus: attempt.order.paymentStatus,
    },
  } });
  if (!matches) throw new Error('Provider payment does not match this order');
  return {
    paymentId, providerOrderId, amountPaise: provider.amountPaise,
    status: provider.status, captured: provider.captured, refundedPaise: provider.refundedPaise,
    orderStatus: attempt.order.status, paymentStatus: attempt.order.paymentStatus,
  };
}
