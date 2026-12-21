import crypto from 'node:crypto';
import { db, type PaymentAttempt } from '@foodmart/database';
import { env } from '../../config/env';
import { decryptSecret } from '../../lib/crypto';

type Merchant = { keyId: string; keySecret: string };
type Attempt = Pick<PaymentAttempt, 'orderId' | 'receipt' | 'merchantKeyHash' | 'state' | 'lookups'>;
type ProviderOrder = {
  id: string; amount: number; currency: string; receipt: string; status: string;
};

export function merchantHash(keyId: string) {
  return crypto.createHash('sha256').update(keyId).digest('hex');
}

export function checkoutHash(
  restaurantId: string, sessionId: string | null, userId: string | undefined,
  body: {
    guestPhone?: string; guestName?: string; notes?: string;
    rewardCode?: string; redeemPoints?: number; skipAuto?: boolean;
    items: Array<{ menuItemId: string; quantity: number; notes?: string; selectedModifiers?: Array<{name: string}> }>;
  }
) {
  // Do not persist contact details or a recoverable phone-number hash in the attempt.
  const items = body.items.map(item => JSON.stringify([
    item.menuItemId, item.quantity, item.notes || '',
    (item.selectedModifiers || []).map(mod => mod.name).sort(),
  ])).sort();
  return crypto.createHmac('sha256', env.AUTH_PEPPER).update(JSON.stringify([
    restaurantId, sessionId, userId || '', body.guestPhone || '', body.guestName || '',
    body.notes || '', body.rewardCode || '', body.redeemPoints || 0, Boolean(body.skipAuto), items,
  ])).digest('hex');
}

async function request(merchant: Merchant, path: string, payload?: object) {
  if (!/^rzp_test_[A-Za-z0-9]+$/.test(merchant.keyId) || !merchant.keySecret.trim()) {
    throw new Error('Restaurant Razorpay test keys are required');
  }
  const auth = Buffer.from(`${merchant.keyId}:${merchant.keySecret}`).toString('base64');
  const res = await fetch('https://api.razorpay.com/v1/' + path, {
    method: payload ? 'POST' : 'GET',
    headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
    body: payload ? JSON.stringify(payload) : undefined,
    redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error('Provider request failed');
  }
  return res.json();
}

export async function inspectProviderPayment(keys: Merchant, paymentId: string) {
  if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) throw new Error('Invalid provider payment ID');
  const payment = await request(keys, 'payments/' + encodeURIComponent(paymentId));
  if (payment?.id !== paymentId || typeof payment.order_id !== 'string' ||
      !/^order_[A-Za-z0-9]+$/.test(payment.order_id) ||
      !Number.isSafeInteger(payment.amount) || payment.amount < 0 ||
      !Number.isSafeInteger(payment.amount_refunded) || payment.amount_refunded < 0 ||
      payment.amount_refunded > payment.amount || payment.currency !== 'INR' ||
      typeof payment.status !== 'string' || typeof payment.captured !== 'boolean') {
    throw new Error('Invalid provider payment response');
  }
  return {
    paymentId, providerOrderId: payment.order_id as string,
    amountPaise: payment.amount as number, refundedPaise: payment.amount_refunded as number,
    status: payment.status as string, captured: payment.captured as boolean,
  };
}

// Razorpay fetch-all uses substring matching for receipt. Require a single exact result.
// https://razorpay.com/docs/api/orders/fetch-all/
export function matchProviderOrder(items: ProviderOrder[], receipt: string, amount: number) {
  if (!Array.isArray(items) || items.length !== 1) return null;
  const order = items[0];
  return order && typeof order.id === 'string' && /^order_[A-Za-z0-9]+$/.test(order.id) &&
    order.receipt === receipt && order.amount === amount && order.currency === 'INR' &&
    ['created', 'attempted', 'paid'].includes(order.status) ? order : null;
}

export async function verifyProviderCapture(
  keys: Merchant, orderId: string, paymentId: string, amount: number
): Promise<string> {
  const payment = await request(keys, 'payments/' + encodeURIComponent(paymentId))
    .catch(() => { throw new Error('Payment verification pending. Check with staff before retrying.'); });
  if (payment?.id !== paymentId || payment.order_id !== orderId ||
      payment.status !== 'captured' || payment.captured !== true ||
      payment.currency !== 'INR' || payment.amount !== amount || payment.amount_refunded !== 0) {
    throw new Error('No matching capture. Check payment status before retrying.');
  }
  return payment.method;
}

export async function bindProviderOrder(
  attempt: Attempt, merchant: Merchant, amount: number, createNotes?: Record<string, string>
) {
  if (merchantHash(merchant.keyId) !== attempt.merchantKeyHash) {
    throw new Error('Merchant account changed. Reconcile this checkout before retrying.');
  }
  const lookup = !createNotes;
  let provider: ProviderOrder | null = null;
  try {
    if (lookup) {
      const response = await request(merchant, 'orders?receipt=' + encodeURIComponent(attempt.receipt) + '&count=2');
      provider = matchProviderOrder(response?.items, attempt.receipt, amount);
    } else {
      const response = await request(merchant, 'orders', {
        amount, currency: 'INR', receipt: attempt.receipt, notes: createNotes,
      });
      provider = matchProviderOrder([response], attempt.receipt, amount);
    }
  } catch {
    // A transport failure or unreadable response never proves the provider rejected the order.
  }
  const pending = { orderId: attempt.orderId, state: { in: ['CREATING', 'UNKNOWN'] } };
  if (!provider) {
    const exhausted = lookup && attempt.lookups >= 4;
    await db.paymentAttempt.updateMany({
      where: { ...pending, lookups: attempt.lookups },
      data: {
        state: exhausted ? 'REVIEW' : 'UNKNOWN', reason: lookup ? 'RECEIPT_UNRESOLVED' : 'CREATE_UNCERTAIN',
        nextLookupAt: new Date(Date.now() + (lookup ? 60000 * 2 ** attempt.lookups : 0)),
        updatedAt: new Date(),
      },
    });
    throw new Error('Checkout awaiting reconciliation. Retry this same checkout or contact staff.');
  }

  const { id, status } = provider;
  const linked = await db.$transaction(async tx => {
    const result = await tx.order.updateMany({
      where: { id: attempt.orderId, gatewayOrderId: attempt.receipt, status: 'RECEIVED', paymentStatus: 'PENDING' },
      data: { gatewayOrderId: id },
    });
    if (!result.count) {
      const order = await tx.order.findUniqueOrThrow({ where: { id: attempt.orderId } });
      if (order.gatewayOrderId === id) return false;
      await tx.paymentAttempt.updateMany({
        where: pending,
        data: { state: 'REVIEW', reason: 'ORDER_NO_LONGER_OPEN', providerOrderId: id, updatedAt: new Date() },
      });
      return false;
    }
    const saved = await tx.paymentAttempt.updateMany({
      where: pending,
      data: {
        providerOrderId: id, state: status === 'paid' ? 'REVIEW' : 'LINKED',
        reason: status === 'paid' ? 'PAID_WITHOUT_CAPTURE' : null, updatedAt: new Date(),
      },
    });
    if (!saved.count) throw new Error('Payment attempt changed. Check order status.');
    return status !== 'paid';
  });
  if (!linked) throw new Error('Check payment status with staff before retrying.');
  return id;
}

export async function recoverAttempt(attempt: PaymentAttempt, merchant: Merchant, amount: number) {
  // Lease the lookup. A dead process releases it by time alone. Never repeat the POST.
  const claim = await db.paymentAttempt.updateMany({
    where: {
      orderId: attempt.orderId, state: { in: ['CREATING', 'UNKNOWN'] },
      nextLookupAt: { lte: new Date() }, lookups: attempt.lookups,
    },
    data: { state: 'UNKNOWN', lookups: { increment: 1 }, nextLookupAt: new Date(Date.now() + 30000), updatedAt: new Date() },
  });
  if (!claim.count) throw new Error('Checkout is pending. Retry the same checkout shortly.');
  return bindProviderOrder({ ...attempt, lookups: attempt.lookups + 1 }, merchant, amount);
}

export async function reconcilePaymentAttempts() {
  const outstanding = await db.paymentAttempt.findMany({
    where: { state: { in: ['CREATING', 'UNKNOWN'] }, nextLookupAt: { lte: new Date() } },
    orderBy: { nextLookupAt: 'asc' }, take: 10, include: { order: { select: { restaurantId: true, totalAmount: true } } },
  });
  for (const attempt of outstanding) {
    try {
      const rest = await db.restaurant.findUnique({
        where: { id: attempt.order.restaurantId }, select: { razorpayKeyId: true, razorpaySecretEnc: true },
      });
      if (!rest?.razorpayKeyId || !rest.razorpaySecretEnc || merchantHash(rest.razorpayKeyId) !== attempt.merchantKeyHash) {
        await db.paymentAttempt.updateMany({
          where: { orderId: attempt.orderId, state: { in: ['CREATING', 'UNKNOWN'] } },
          data: { state: 'REVIEW', reason: 'MERCHANT_CHANGED', updatedAt: new Date() },
        });
        continue;
      }
      await recoverAttempt(attempt, {
        keyId: rest.razorpayKeyId, keySecret: decryptSecret(rest.razorpaySecretEnc),
      }, Math.round(Number(attempt.order.totalAmount) * 100));
    } catch {
      console.warn('[payments] Checkout needs reconciliation', { orderId: attempt.orderId });
    }
  }
}
