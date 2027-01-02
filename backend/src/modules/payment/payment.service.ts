import crypto from 'crypto';
import { db } from '@foodmart/database';
import { env, isMockPaymentsAllowed } from '../../config/env';
import { decryptSecret } from '../../lib/crypto';
import { computeGstTotals, formatInvoiceNumber } from '../../lib/invoice';
import { resolveServerItemPricing } from '../../lib/pricing';
import { publish } from '../../lib/sse';
import { sendPushToRestaurantStaff } from '../../lib/push';
import { enqueueInventoryOperation, inventoryPayloadForItems } from '../inventory/inventory-operations';
import { lockMenuSnapshot, OrderRepository } from '../order/order.repository';
import { makeOrderAccessKey } from '../../lib/orderAccess';
import { evaluateCheckoutRewards, completeOrderLoyaltyRewards } from '../../lib/loyaltyEngine';
import {
  bindProviderOrder, checkoutHash, merchantHash, reconcilePaymentAttempts, recoverAttempt, verifyProviderCapture,
} from './payment-attempts';
import { BillingService } from '../billing/billing.service';

export function mapRazorpayMethodToPaymentMethod(method?: string | null): 'UPI' | 'CARD' | 'CASH' {
  const m = (method || '').toLowerCase();
  if (m === 'card' || m === 'emi' || m === 'paylater') return 'CARD';
  return 'UPI';
}

export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signature: string,
  secret: string
): boolean {
  if (!secret || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  if (signature.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

function assertCapturedWebhook(entity: any, paymentId: unknown, orderId: unknown) {
  if (typeof paymentId !== 'string' || !paymentId || entity.order_id !== orderId ||
      entity.status !== 'captured' || entity.captured !== true || (entity.amount_refunded ?? 0) !== 0) {
    throw new Error('A captured payment is required for reconciliation');
  }
}

class RecordedRewardReviewError extends Error {
  constructor() {
    super('Payment needs manual reconciliation. Contact the restaurant.');
  }
}

export class PaymentService {
  /**
   * Guest food orders MUST use the restaurant's own Razorpay merchant keys (zero platform funds-holding).
   * Platform keys are strictly reserved for SaaS subscription billing in BillingService.
   */
  private static resolveRestaurantRazorpayKeys(restaurant: {
    razorpayKeyId: string | null;
    razorpaySecretEnc: string | null;
  }) {
    if (restaurant.razorpayKeyId && restaurant.razorpaySecretEnc) {
      return {
        keyId: restaurant.razorpayKeyId,
        keySecret: decryptSecret(restaurant.razorpaySecretEnc),
        isMock: false,
      };
    }
    if (!restaurant.razorpayKeyId && !restaurant.razorpaySecretEnc && isMockPaymentsAllowed()) {
      return {
        keyId: 'rzp_test_mock_mode',
        keySecret: 'mock_secret',
        isMock: true,
      };
    }
    throw new Error(
      'Online Razorpay checkout is not configured for this restaurant. Please use Direct UPI QR or counter payment.'
    );
  }

  static async createRazorpayOrder(
    auth: { userId?: string; guestToken?: string },
    body: {
      sessionId?: string;
      restaurantId?: string;
      items: Array<{
        menuItemId: string;
        quantity: number;
        notes?: string;
        selectedModifiers?: Array<{ name: string; price: number }>;
      }>;
      notes?: string;
      guestName?: string;
      guestPhone?: string;
      rewardCode?: string;
      redeemPoints?: number;
      skipAuto?: boolean;
      clientIdempotencyKey?: string;
    }
  ) {
    let restaurantId = body.restaurantId || '';
    let sessionId: string | null = null;
    let tableId: string | null = null;
    let customerId: string | null = auth.userId || null;
    let orderType: 'DINE_IN' | 'TAKEAWAY' = 'TAKEAWAY';
    let sessionCanAcceptOrders = true;

    if (body.sessionId) {
      const session = await OrderRepository.findSessionWithTable(body.sessionId);
      if (!session) throw new Error('Table session not found');
      sessionCanAcceptOrders = ['ACTIVE', 'BILL_REQUESTED'].includes(session.status);
      const okCust = Boolean(auth.userId && session.customerId === auth.userId);
      const okGuest = Boolean(auth.guestToken && session.guestToken === auth.guestToken);
      if (!okCust && !okGuest) {
        throw new Error('Forbidden: Invalid table session credentials');
      }
      restaurantId = session.table.floor.branch.restaurantId;
      sessionId = session.id;
      tableId = session.tableId;
      orderType = 'DINE_IN';
      // An authenticated order belongs to the principal whose wallet is priced.
      // A guest token may grant session access without transferring account identity.
      customerId = auth.userId || null;
    }

    if (!restaurantId) {
      throw new Error('Restaurant or table session is required');
    }

    const restaurant = await db.restaurant.findUnique({
      where: { id: restaurantId },
      select: {
        id: true,
        name: true,
        invoicePrefix: true,
        razorpayKeyId: true,
        razorpaySecretEnc: true,
        onlinePayEnabled: true,
      },
    });
    if (!restaurant) throw new Error('Restaurant not found');

    // Enforce restaurant-owned Razorpay keys upfront before writing any order rows
    const keys = PaymentService.resolveRestaurantRazorpayKeys(restaurant);

    const requestHash = checkoutHash(restaurantId, sessionId, auth.userId, body);
    if (body.clientIdempotencyKey) {
      const existing = await db.order.findUnique({
        where: { clientIdempotencyKey: body.clientIdempotencyKey },
        include: { session: { select: { tableId: true } }, paymentAttempt: true },
      });
      if (existing) {
        if (existing.restaurantId !== restaurantId || existing.sessionId !== sessionId ||
            existing.type !== orderType || !existing.gatewayOrderId ||
            (auth.userId && existing.customerId !== auth.userId)) {
          throw new Error('Forbidden: Payment retry key belongs to a different order context');
        }
        const grandTotal = Number(existing.totalAmount);
        const attempt = existing.paymentAttempt;
        if (attempt && (attempt.requestHash !== requestHash || attempt.merchantKeyHash !== merchantHash(keys.keyId))) {
          throw new Error('Checkout details changed. Check the original payment before retrying.');
        }
        if (existing.status === 'CANCELLED' || existing.paymentStatus === 'FAILED' || attempt?.state === 'REVIEW') {
          throw new Error('Checkout requires reconciliation. Contact the restaurant before retrying.');
        }
        if (existing.paymentStatus === 'CONFIRMED') {
          throw new Error('Payment already confirmed. Check your order before placing another.');
        }
        const providerId = attempt && ['CREATING', 'UNKNOWN'].includes(attempt.state)
          ? await recoverAttempt(attempt, keys, Math.round(grandTotal * 100))
          : existing.gatewayOrderId;
        return {
          orderId: existing.id,
          razorpayOrderId: providerId,
          amountPaise: Math.round(grandTotal * 100),
          amountInr: grandTotal,
          discountAmount: Number(existing.discountAmount || 0),
          appliedRewardLabel: existing.appliedRewardLabel,
          keyId: keys.keyId,
          mockMode: keys.isMock,
          restaurantName: restaurant.name,
          tableId: existing.session?.tableId || null,
          // A takeaway retry key is not proof of ownership of the order tracker.
          orderAccessKey: existing.type === 'TAKEAWAY' && Boolean(auth.userId) && auth.userId === existing.customerId
            ? makeOrderAccessKey(existing.id) : undefined,
        };
      }
    }

    if (!sessionCanAcceptOrders) throw new Error('Table session is not active');

    if (!body.clientIdempotencyKey?.trim()) throw new Error('A checkout retry key is required');
    if (!keys.isMock && (!restaurant.onlinePayEnabled || !/^rzp_test_[a-zA-Z0-9]+$/.test(keys.keyId))) {
      throw new Error('Restaurant test checkout is unavailable');
    }

    // A contact phone is never proof of customer identity. Store anonymous
    // contact information separately without looking up or linking a profile.
    const guestPhone = !auth.userId && body.guestPhone
      ? body.guestPhone.replace(/\D/g, '').slice(-10)
      : null;
    if (guestPhone !== null && guestPhone.length !== 10) throw new Error('Invalid guest phone');
    const guestName = !auth.userId ? body.guestName?.trim() || null : null;

    const menuItemIds = body.items.map((i) => i.menuItemId);
    const dbItems = await OrderRepository.findMenuItemsForRestaurant(menuItemIds, restaurantId);
    if (dbItems.length !== new Set(menuItemIds).size) {
      throw new Error('One or more items are invalid or unavailable');
    }
    const itemMap = new Map(dbItems.map((i) => [i.id, i]));

    let subtotal = 0;
    const orderItemsData = body.items.map((item) => {
      const dbItem = itemMap.get(item.menuItemId)!;
      const { unitPrice, normalizedModifiers } = resolveServerItemPricing(dbItem, item.selectedModifiers);
      const totalPrice = Number((unitPrice * item.quantity).toFixed(2));
      subtotal += totalPrice;
      return {
        menuItemId: item.menuItemId,
        name: dbItem.name,
        quantity: item.quantity,
        unitPrice,
        totalPrice,
        notes: item.notes,
        selectedModifiers: JSON.stringify(normalizedModifiers),
      };
    });

    const evalItems = orderItemsData.map((it) => ({
      menuItemId: it.menuItemId,
      categoryId: itemMap.get(it.menuItemId)?.categoryId || null,
      unitPrice: it.unitPrice,
      quantity: it.quantity,
      totalPrice: it.totalPrice,
    }));

    const rewardEval = await evaluateCheckoutRewards({
      restaurantId,
      customerId: auth.userId || null,
      items: evalItems,
      subtotal,
      manualRewardCode: body.rewardCode,
      skipAuto: body.skipAuto,
      redeemPoints: body.redeemPoints,
    });

    // Until rewards can be reserved and reconciled across every payment path,
    // do not create a new prepaid charge with wallet or reward-code redemption.
    if (rewardEval.pointsUsed > 0 || rewardEval.appliedRewardCode) {
      throw new Error('Prepaid reward redemption is temporarily unavailable. Skip automatic rewards and remove points to continue.');
    }

    const taxConfig = await OrderRepository.findTaxConfig(restaurantId);
    const { discountAmount, serviceCharge, cgstAmount, sgstAmount, taxAmount, roundOff, grandTotal } = computeGstTotals(
      subtotal,
      taxConfig,
      rewardEval.discountAmount
    );
    const amountPaise = Math.round(grandTotal * 100);

    if (!Number.isSafeInteger(amountPaise) || amountPaise < 100) throw new Error('Invalid checkout amount');
    // Persist the unique receipt and complete, priced basket under the table lock
    // before contacting the gateway. An ambiguous response can only trigger GET.
    const receipt = 'fm_' + crypto.randomUUID();
    const reservedId = keys.isMock ? 'order_prepaid_mock_' + crypto.randomBytes(8).toString('hex') : receipt;

    const order = await db.$transaction(async (tx) => {
      if (sessionId) {
        // Match the table lock used by administrative reset. A reset that wins
        // first must prevent a late payment intent from reopening the session.
        const active = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT s.id FROM "TableSession" s
          JOIN "Table" t ON t.id = s."tableId"
          JOIN "Floor" f ON f.id = t."floorId"
          JOIN "Branch" b ON b.id = f."branchId"
          WHERE s.id = ${sessionId}
            AND b."restaurantId" = ${restaurantId}
            AND s.status IN ('ACTIVE', 'BILL_REQUESTED')
            AND t."isActive" = true
          FOR UPDATE OF t, s
        `;
        if (active.length !== 1) throw new Error('Table session is no longer active');
        if (guestPhone) await tx.tableSession.update({
          where: { id: sessionId },
          data: { guestPhone, ...(guestName ? { guestName } : {}) },
        });
      }
      // Match QR/counter lock order and reject stale snapshots before persisting
      // an attempt or contacting a payment provider.
      await lockMenuSnapshot(tx, restaurantId, dbItems.map(item => ({
        id: item.id, name: item.name, price: item.price.toString(), modifiers: JSON.stringify(item.modifiers),
      })));
      const lockedRestaurant = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "Restaurant" WHERE id = ${restaurantId} FOR UPDATE`;
      if (!lockedRestaurant.length) throw new Error('Restaurant no longer available');
      const currentTax = await tx.taxConfig.findUnique({ where: { restaurantId } });
      if (JSON.stringify(currentTax) !== JSON.stringify(taxConfig)) {
        throw new Error('Tax settings changed. Please refresh and retry your order.');
      }
      const roundNumber = sessionId
        ? ((await tx.order.aggregate({ where: { sessionId }, _max: { roundNumber: true } }))._max.roundNumber || 0) + 1
        : 1;
      return tx.order.create({
        data: {
          sessionId,
          customerId,
          restaurantId,
          orderedByName: guestName,
          ...(guestPhone ? { guestContact: { create: { phone: guestPhone } } } : {}),
          type: orderType,
          source: orderType === 'TAKEAWAY' ? 'TAKEAWAY_ONLINE' : 'QR_GUEST',
          status: 'RECEIVED',
          paymentStatus: 'PENDING',
          gatewayOrderId: reservedId,
          clientIdempotencyKey: body.clientIdempotencyKey || undefined,
          roundNumber,
          subtotal,
          discountAmount,
          appliedRewardCodeId: rewardEval.appliedRewardCode?.id || null,
          appliedRewardLabel: rewardEval.summaryLabel,
          loyaltyPointsUsed: rewardEval.pointsUsed,
          taxAmount,
          cgstAmount,
          sgstAmount,
          serviceCharge,
          roundOff,
          totalAmount: grandTotal,
          notes: body.notes,
          items: { create: orderItemsData },
          paymentAttempt: { create: {
            receipt, requestHash, merchantKeyHash: merchantHash(keys.keyId),
            state: keys.isMock ? 'LINKED' : 'CREATING',
            providerOrderId: keys.isMock ? reservedId : null,
            nextLookupAt: new Date(Date.now() + 30000),
          } },
        },
        select: { id: true, paymentAttempt: true },
      });
    }).catch(err => {
      if (err?.code === 'P2002') throw new Error('Checkout already in progress. Retry the same checkout shortly.');
      throw err;
    });

    const razorpayOrderId = keys.isMock ? reservedId : await bindProviderOrder(
      order.paymentAttempt!, keys, amountPaise, { restaurantId, sessionId: sessionId || '', type: orderType }
    );

    return {
      orderId: order.id,
      razorpayOrderId,
      amountPaise,
      amountInr: grandTotal,
      discountAmount,
      appliedRewardLabel: rewardEval.summaryLabel,
      keyId: keys.keyId,
      mockMode: keys.isMock,
      restaurantName: restaurant.name,
      tableId,
      orderAccessKey: orderType === 'TAKEAWAY' ? makeOrderAccessKey(order.id) : undefined,
    };
  }

  static async confirmPrepaidOrder(params: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature?: string;
    skipSignatureCheck?: boolean;
    paymentMethod?: 'UPI' | 'CARD' | 'CASH';
  }) {
    const order = await db.order.findUnique({
      where: { gatewayOrderId: params.razorpayOrderId },
      include: {
        items: true,
        paymentAttempt: true,
        guestContact: { select: { phone: true } },
        customer: {
          select: { name: true, phone: true },
        },
        session: {
          include: { table: true },
        },
      },
    });
    if (!order) {
      throw new Error('Prepaid order not found');
    }

    const restaurant = await db.restaurant.findUnique({
      where: { id: order.restaurantId },
      select: {
        id: true,
        invoicePrefix: true,
        razorpayKeyId: true,
        razorpaySecretEnc: true,
      },
    });
    if (!restaurant) throw new Error('Restaurant not found');

    const keys = PaymentService.resolveRestaurantRazorpayKeys(restaurant);
    if (params.razorpayOrderId.startsWith('fm_') ||
        (keys.isMock !== params.razorpayOrderId.startsWith('order_prepaid_mock_')) ||
        (keys.isMock && (!/^pay_mock_\d+$/.test(params.razorpayPaymentId) || params.skipSignatureCheck)) ||
        (order.paymentAttempt && order.paymentAttempt.merchantKeyHash !== merchantHash(keys.keyId))) {
      throw new Error('Payment does not match this checkout');
    }

    if (!keys.isMock && !params.skipSignatureCheck) {
      const expected = crypto
        .createHmac('sha256', keys.keySecret)
        .update(`${params.razorpayOrderId}|${params.razorpayPaymentId}`)
        .digest('hex');
      const sig = params.razorpaySignature || '';
      if (
        !/^[a-f0-9]{64}$/.test(sig) ||
        !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
      ) {
        throw new Error('Invalid Razorpay payment signature');
      }
    }

    const duplicate = order.paymentStatus === 'CONFIRMED' && order.gatewayPaymentId === params.razorpayPaymentId;
    const resolvedMethod = keys.isMock || duplicate ? 'UPI' : params.skipSignatureCheck
      ? params.paymentMethod || 'UPI'
      : mapRazorpayMethodToPaymentMethod(await verifyProviderCapture(
          keys, params.razorpayOrderId, params.razorpayPaymentId, Math.round(Number(order.totalAmount) * 100)
        ));

    // Atomic conditional claim inside $transaction prevents verify-client + webhook race
    const txResult = await db.$transaction(async (tx) => {
      // A legacy reward-discounted capture cannot safely consume a wallet that
      // was never reserved. Preserve verified capture evidence for review instead
      // of changing the booked total or silently double-spending rewards.
      if (Number(order.loyaltyPointsUsed || 0) > 0 || order.appliedRewardCodeId) {
        await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${order.id} FOR UPDATE`;
        const current = await tx.order.findUniqueOrThrow({
          where: { id: order.id }, include: { items: true },
        });
        if (current.paymentStatus === 'CONFIRMED' && current.gatewayPaymentId === params.razorpayPaymentId) {
          return { alreadyConfirmed: true, updatedOrder: current };
        }

        // Older orders can predate PaymentAttempt. The synthetic receipt is
        // explicitly labelled; it is not a reconstructed provider receipt.
        const syntheticReceipt = `legacy_reward_review:${order.id}`;
        const attempt = await tx.paymentAttempt.upsert({
          where: { orderId: order.id },
          create: {
            receipt: syntheticReceipt, orderId: order.id,
            requestHash: 'LEGACY_REWARD_REVIEW_NO_REQUEST_HASH',
            merchantKeyHash: merchantHash(keys.keyId),
            providerOrderId: params.razorpayOrderId,
            state: 'REVIEW', reason: 'REWARD_RECONCILIATION_REQUIRED',
            reviewPaymentId: params.razorpayPaymentId,
          },
          update: {},
        });
        // Preserve an existing binding. Only link an unbound attempt if no other
        // attempt owns this provider order; never overwrite conflicting evidence.
        if (!attempt.providerOrderId) {
          const owner = await tx.paymentAttempt.findUnique({ where: { providerOrderId: params.razorpayOrderId } });
          if (!owner) {
            await tx.paymentAttempt.updateMany({
              where: { orderId: order.id, providerOrderId: null },
              data: { providerOrderId: params.razorpayOrderId },
            });
          }
        }
        const observation = await tx.paymentReviewEvent.createMany({
          data: [{
            receipt: attempt.receipt, orderId: order.id, restaurantId: order.restaurantId,
            eventType: 'CAPTURE_OBSERVED', paymentId: params.razorpayPaymentId,
            providerOrderId: params.razorpayOrderId,
            amountPaise: Math.round(Number(order.totalAmount) * 100),
            evidence: {
              source: keys.isMock ? 'local_mock' : params.skipSignatureCheck ? 'signed_webhook' : 'provider_fetch',
              syntheticLegacyReceipt: attempt.receipt === syntheticReceipt,
            },
            dedupeKey: `${attempt.receipt}:capture:${params.razorpayPaymentId}`,
            reason: 'REWARD_RECONCILIATION_REQUIRED',
          }],
          skipDuplicates: true,
        });
        // A newly observed capture reopens review; a duplicate does not reopen
        // an already resolved observation.
        if (observation.count) {
          await tx.paymentAttempt.update({
            where: { orderId: order.id },
            data: { state: 'REVIEW', reason: 'REWARD_RECONCILIATION_REQUIRED',
              reviewPaymentId: params.razorpayPaymentId, updatedAt: new Date() },
          });
        }
        return { rewardReviewRecorded: true as const };
      }
      let activeTableId: string | undefined;
      if (order.sessionId) {
        const [active] = await tx.$queryRaw<Array<{ tableId: string }>>`
          SELECT s."tableId" FROM "TableSession" s
          JOIN "Table" t ON t.id = s."tableId"
          JOIN "Floor" f ON f.id = t."floorId"
          JOIN "Branch" b ON b.id = f."branchId"
          WHERE s.id = ${order.sessionId} AND b."restaurantId" = ${order.restaurantId}
            AND s.status IN ('ACTIVE', 'BILL_REQUESTED', 'PAYMENT_PENDING') AND t."isActive"
          FOR UPDATE OF t, s`;
        if (!active) {
          const current = await tx.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true } });
          if (current.paymentStatus === 'CONFIRMED' && current.gatewayPaymentId === params.razorpayPaymentId) {
            return { alreadyConfirmed: true, updatedOrder: current };
          }
          await tx.paymentAttempt.updateMany({
            where: { orderId: order.id, reviewPaymentId: null },
            data: { state: 'REVIEW', reason: 'CAPTURE_AFTER_SESSION_CLOSE',
              reviewPaymentId: params.razorpayPaymentId, updatedAt: new Date() },
          });
          if (order.paymentAttempt) {
            const observation = await tx.paymentReviewEvent.createMany({
              data: [{
                receipt: order.paymentAttempt.receipt, orderId: order.id, restaurantId: order.restaurantId,
                eventType: 'CAPTURE_OBSERVED', paymentId: params.razorpayPaymentId,
                providerOrderId: params.razorpayOrderId,
                amountPaise: Math.round(Number(order.totalAmount) * 100),
                evidence: { source: keys.isMock ? 'local_mock' : params.skipSignatureCheck ? 'signed_webhook' : 'provider_fetch' },
                dedupeKey: `${order.paymentAttempt.receipt}:capture:${params.razorpayPaymentId}`,
                reason: 'CAPTURE_AFTER_SESSION_CLOSE',
              }], skipDuplicates: true,
            });
            // A newly observed capture must be visible even if an earlier review was closed.
            if (observation.count) await tx.paymentAttempt.updateMany({
              where: { orderId: order.id, state: { not: 'REVIEW' } },
              data: { state: 'REVIEW', reason: 'CAPTURE_AFTER_SESSION_CLOSE', updatedAt: new Date() },
            });
          }
          return null;
        }
        activeTableId = active.tableId;
      }
      const claimed = await tx.order.updateMany({
        where: {
          id: order.id,
          sessionId: order.sessionId,
          paymentStatus: 'PENDING',
          status: 'RECEIVED',
          gatewayOrderId: params.razorpayOrderId,
        },
        data: {
          paymentStatus: 'CONFIRMED',
          gatewayPaymentId: params.razorpayPaymentId,
        },
      });

      if (claimed.count === 0) {
        const existing = await tx.order.findUniqueOrThrow({
          where: { id: order.id },
          include: { items: true },
        });
        if (existing.paymentStatus !== 'CONFIRMED' || existing.gatewayPaymentId !== params.razorpayPaymentId) {
          await tx.paymentAttempt.updateMany({
            where: { orderId: order.id, reviewPaymentId: null },
            data: { state: 'REVIEW', reason: 'LATE_OR_CONFLICTING_CAPTURE',
              reviewPaymentId: params.razorpayPaymentId, updatedAt: new Date() },
          });
          if (order.paymentAttempt) {
            const observation = await tx.paymentReviewEvent.createMany({
              data: [{
                receipt: order.paymentAttempt.receipt, orderId: order.id, restaurantId: order.restaurantId,
                eventType: 'CAPTURE_OBSERVED', paymentId: params.razorpayPaymentId,
                providerOrderId: params.razorpayOrderId,
                amountPaise: Math.round(Number(order.totalAmount) * 100),
                evidence: { source: keys.isMock ? 'local_mock' : params.skipSignatureCheck ? 'signed_webhook' : 'provider_fetch' },
                dedupeKey: `${order.paymentAttempt.receipt}:capture:${params.razorpayPaymentId}`,
                reason: 'LATE_OR_CONFLICTING_CAPTURE',
              }], skipDuplicates: true,
            });
            // A newly observed capture must be visible even if an earlier review was closed.
            if (observation.count) await tx.paymentAttempt.updateMany({
              where: { orderId: order.id, state: { not: 'REVIEW' } },
              data: { state: 'REVIEW', reason: 'LATE_OR_CONFLICTING_CAPTURE', updatedAt: new Date() },
            });
          }
          return null;
        }
        return { alreadyConfirmed: true, updatedOrder: existing };
      }

      await tx.paymentAttempt.updateMany({
        where: { orderId: order.id, providerOrderId: params.razorpayOrderId },
        data: { state: 'CONFIRMED', reason: null, updatedAt: new Date() },
      });
      const seqUpdate = await tx.restaurant.update({
        where: { id: order.restaurantId },
        data: {
          kotSeq: { increment: 1 },
          ...(order.type === 'TAKEAWAY' ? { invoiceSeq: { increment: 1 } } : {}),
        },
        select: { kotSeq: true, invoiceSeq: true, invoicePrefix: true },
      });

      const takeawayExtra =
        order.type === 'TAKEAWAY'
          ? {
              tokenNumber: `T-${String(seqUpdate.kotSeq).padStart(3, '0')}`,
              invoiceNumber: formatInvoiceNumber(seqUpdate.invoicePrefix || 'INV', seqUpdate.invoiceSeq),
              billToken: crypto.randomUUID(),
            }
          : {};

      const updatedOrder = await tx.order.update({
        where: { id: order.id },
        data: {
          kotNumber: seqUpdate.kotSeq,
          ...takeawayExtra,
          payment: {
            upsert: {
              create: {
                amount: order.totalAmount,
                method: resolvedMethod,
                status: 'CONFIRMED',
                confirmedAt: new Date(),
                confirmedBy: 'RAZORPAY',
              },
              update: {
                method: resolvedMethod,
                status: 'CONFIRMED',
                confirmedAt: new Date(),
                confirmedBy: 'RAZORPAY',
              },
            },
          },
        },
        include: { items: true },
      });

      const inventoryPayload = await inventoryPayloadForItems(
        tx,
        order.restaurantId,
        updatedOrder.items.map((item: any) => ({ menuItemId: item.menuItemId, quantity: item.quantity }))
      );
      await enqueueInventoryOperation(tx, {
        orderId: updatedOrder.id,
        restaurantId: order.restaurantId,
        operation: 'DEDUCT',
        payload: inventoryPayload,
      });

      if (activeTableId) {
        await tx.table.update({
          where: { id: activeTableId },
          data: { status: 'ORDER_PENDING' },
        });
      }

      return { alreadyConfirmed: false, updatedOrder };
    });

    if (!txResult) throw new Error('Payment needs manual reconciliation. Contact the restaurant.');
    if ('rewardReviewRecorded' in txResult) throw new RecordedRewardReviewError();
    const confirmed = txResult.updatedOrder;
    const orderAccessKey = confirmed.type === 'TAKEAWAY' ? makeOrderAccessKey(confirmed.id) : undefined;
    const customerName = order.customer?.name || confirmed.orderedByName || 'Online Guest';
    const customerPhone = order.customer?.phone || order.guestContact?.phone || '';

    const sanitized = {
      ...confirmed,
      orderAccessKey,
      customer: order.customer || undefined,
      subtotal: Number(confirmed.subtotal),
      taxAmount: Number(confirmed.taxAmount),
      cgstAmount: Number(confirmed.cgstAmount),
      sgstAmount: Number(confirmed.sgstAmount),
      totalAmount: Number(confirmed.totalAmount),
      items: confirmed.items.map((item: any) => ({
        ...item,
        unitPrice: Number(item.unitPrice),
        totalPrice: Number(item.totalPrice),
        selectedModifiers:
          typeof item.selectedModifiers === 'string'
            ? JSON.parse(item.selectedModifiers)
            : item.selectedModifiers,
      })),
    };

    if (txResult.alreadyConfirmed) {
      return {
        ...sanitized,
        alreadyConfirmed: true,
      };
    }

    const tableNumber = order.session?.table?.number || 0;

    if (order.sessionId) {
      publish(`table:${order.sessionId}`, 'ORDER_RECEIVED', sanitized);
    } else {
      publish(`takeaway:${order.id}`, 'ORDER_CONFIRMED', sanitized);
      publish(`restaurant:${order.restaurantId}`, 'NEW_TAKEAWAY', {
        orderId: confirmed.id,
        tokenNumber: confirmed.tokenNumber,
        customerName,
        customerPhone,
        paymentStatus: 'CONFIRMED',
        prepaid: true,
        source: 'TAKEAWAY_ONLINE',
        totalAmount: sanitized.totalAmount,
        items: sanitized.items,
      });
    }

    publish(`restaurant:${order.restaurantId}`, 'NEW_ORDER', {
      orderId: confirmed.id,
      tokenNumber: confirmed.tokenNumber,
      customerName,
      customerPhone,
      paymentStatus: 'CONFIRMED',
      roundNumber: confirmed.roundNumber,
      kotNumber: confirmed.kotNumber,
      tableNumber,
      type: confirmed.type,
      prepaid: true,
      order: sanitized,
    });

    const loyaltyResult = await completeOrderLoyaltyRewards({
      restaurantId: order.restaurantId,
      customerId: order.customerId,
      grandTotal: Number(confirmed.totalAmount),
      items: confirmed.items.map((it) => ({
        menuItemId: it.menuItemId,
        quantity: it.quantity,
        name: it.name,
      })),
      appliedRewardCodeId: order.appliedRewardCodeId,
      pointsUsed: Number(order.loyaltyPointsUsed || 0),
      orderId: confirmed.id,
      sessionId: order.sessionId || null,
    }).catch(() => ({ loyaltyToken: null, newlyUnlockedCodes: [] }));

    sendPushToRestaurantStaff(order.restaurantId, {
      title: tableNumber ? `Prepaid Order · Table ${tableNumber}` : `Prepaid Takeaway ${confirmed.tokenNumber || ''}`,
      body: `${confirmed.items.length} item(s) · ₹${sanitized.totalAmount}`,
      url: '/kitchen',
    }).catch(() => {});

    return {
      ...sanitized,
      alreadyConfirmed: false,
      loyaltyToken: null,
      newlyUnlockedCodes: [],
    };
  }

  static async handleWebhook(rawBody: string, signature: string, restaurantIdParam?: string) {
    let event: any;
    try {
      event = JSON.parse(rawBody);
    } catch {
      throw new Error('Malformed webhook JSON payload');
    }

    const eventType = event.event;
    const entity = event.payload?.payment?.entity || event.payload?.order?.entity;
    const razorpayOrderId = entity?.order_id || event.payload?.order?.entity?.id;
    const razorpayPaymentId = event.payload?.payment?.entity?.id;

    // 1. Restaurant-scoped webhook route: verify using ONLY that restaurant's decrypted webhook secret
    if (restaurantIdParam) {
      const restaurant = await db.restaurant.findUnique({
        where: { id: restaurantIdParam },
        select: { id: true, razorpayWebhookSecretEnc: true },
      });
      if (!restaurant || !restaurant.razorpayWebhookSecretEnc) {
        throw new Error('Restaurant Razorpay webhook secret not configured');
      }
      const webhookSecret = decryptSecret(restaurant.razorpayWebhookSecretEnc);
      if (!verifyRazorpayWebhookSignature(rawBody, signature, webhookSecret)) {
        throw new Error('Invalid Razorpay webhook signature');
      }

      if (eventType !== 'payment.captured' && eventType !== 'order.paid') {
        return { ignored: true, eventType };
      }
      if (!razorpayOrderId) {
        return { ignored: true, reason: 'missing razorpayOrderId' };
      }

      const order = await db.order.findUnique({
        where: { gatewayOrderId: razorpayOrderId },
        select: { id: true, restaurantId: true, totalAmount: true },
      });
      if (!order || order.restaurantId !== restaurantIdParam) {
        throw new Error('Prepaid order does not match webhook restaurant');
      }

      const paidPaise = Number(
        eventType === 'order.paid' ? (entity?.amount_paid ?? entity?.amount) : entity?.amount
      );
      const expectedPaise = Math.round(Number(order.totalAmount) * 100);
      const currency = String(entity?.currency || '').toUpperCase();
      if (currency !== 'INR' || !Number.isFinite(paidPaise) || paidPaise !== expectedPaise) {
        console.error(
          `[SECURITY ALERT] Razorpay webhook amount/currency mismatch for order ${order.id}: paid=${paidPaise} ${currency}, expected=${expectedPaise} INR`
        );
        throw new Error('Webhook payment amount or currency mismatch');
      }

      assertCapturedWebhook(entity, razorpayPaymentId, razorpayOrderId);
      try {
        const confirmed = await PaymentService.confirmPrepaidOrder({
          razorpayOrderId, razorpayPaymentId, skipSignatureCheck: true,
          paymentMethod: mapRazorpayMethodToPaymentMethod(entity?.method),
        });
        return { confirmedOrderId: confirmed.id };
      } catch (error) {
        if (error instanceof RecordedRewardReviewError) return { reviewRequired: true };
        throw error;
      }
    }

    // 2. Legacy / order-lookup route
    if (razorpayOrderId) {
      const order = await db.order.findUnique({
        where: { gatewayOrderId: razorpayOrderId },
      });
      if (order) {
        const orderRest = await db.restaurant.findUnique({
          where: { id: order.restaurantId },
          select: { id: true, razorpayWebhookSecretEnc: true },
        });
        if (!orderRest?.razorpayWebhookSecretEnc) {
          throw new Error('Restaurant Razorpay webhook secret not configured');
        }
        const secret = decryptSecret(orderRest.razorpayWebhookSecretEnc);
        if (!verifyRazorpayWebhookSignature(rawBody, signature, secret)) {
          throw new Error('Invalid Razorpay webhook signature');
        }
        if (eventType !== 'payment.captured' && eventType !== 'order.paid') {
          return { ignored: true, eventType };
        }
        const paidPaise = Number(
          eventType === 'order.paid' ? (entity?.amount_paid ?? entity?.amount) : entity?.amount
        );
        const expectedPaise = Math.round(Number(order.totalAmount) * 100);
        const currency = String(entity?.currency || '').toUpperCase();
        if (currency !== 'INR' || !Number.isFinite(paidPaise) || paidPaise !== expectedPaise) {
          console.error(
            `[SECURITY ALERT] Razorpay webhook amount/currency mismatch for order ${order.id}: paid=${paidPaise} ${currency}, expected=${expectedPaise} INR`
          );
          throw new Error('Webhook payment amount or currency mismatch');
        }
        assertCapturedWebhook(entity, razorpayPaymentId, razorpayOrderId);
        try {
          const confirmed = await PaymentService.confirmPrepaidOrder({
            razorpayOrderId, razorpayPaymentId, skipSignatureCheck: true,
            paymentMethod: mapRazorpayMethodToPaymentMethod(entity?.method),
          });
          return { confirmedOrderId: confirmed.id };
        } catch (error) {
          if (error instanceof RecordedRewardReviewError) return { reviewRequired: true };
          throw error;
        }
      }
    }

    // 3. Platform SaaS subscription webhook (NEVER falls back to RAZORPAY_KEY_SECRET)
    const platformWebhookSecret = env.RAZORPAY_WEBHOOK_SECRET || '';
    if (!platformWebhookSecret) {
      throw new Error('Platform Razorpay webhook secret not configured');
    }
    if (!verifyRazorpayWebhookSignature(rawBody, signature, platformWebhookSecret)) {
      throw new Error('Invalid Razorpay webhook signature');
    }

    if (eventType !== 'payment.captured' && eventType !== 'order.paid') {
      return { ignored: true, eventType };
    }
    if (!razorpayOrderId) {
      return { ignored: true, reason: 'missing razorpayOrderId' };
    }

    const sub = await db.subscriptionPayment.findUnique({
      where: { razorpayOrderId },
    });
    if (!sub) {
      return { ignored: true, reason: 'order not found' };
    }

    const paidPaise = Number(
      eventType === 'order.paid' ? (entity?.amount_paid ?? entity?.amount) : entity?.amount
    );
    const expectedPaise = Math.round(Number(sub.amountInr) * 100);
    const currency = String(entity?.currency || '').toUpperCase();
    if (currency !== 'INR' || !Number.isFinite(paidPaise) || paidPaise !== expectedPaise) {
      console.error(
        `[SECURITY ALERT] SaaS webhook mismatch for sub ${sub.id}: paid=${paidPaise} ${currency}, expected=${expectedPaise} INR`
      );
      throw new Error('Webhook subscription amount or currency mismatch');
    }

    assertCapturedWebhook(entity, razorpayPaymentId, razorpayOrderId);
    const updated = await BillingService.verifyCheckout(sub.restaurantId, {
      razorpayOrderId,
      razorpayPaymentId,
      skipSignatureCheck: true,
    });
    return { confirmedSubscriptionId: updated.id };
  }

  /** Cancel abandoned unpaid prepaid draft orders older than `olderThanMinutes`. */
  static async cleanupAbandonedPrepaidOrders(olderThanMinutes = 30) {
    const cutoff = new Date(Date.now() - olderThanMinutes * 60 * 1000);
    await reconcilePaymentAttempts();
    const res = await db.order.updateMany({
      where: {
        paymentStatus: 'PENDING',
        gatewayOrderId: { not: null },
        status: 'RECEIVED',
        createdAt: { lt: cutoff },
      },
      data: {
        status: 'CANCELLED',
        paymentStatus: 'FAILED',
        cancelReason: 'Abandoned unpaid checkout expired (>30m)',
      },
    });
    await db.paymentAttempt.updateMany({
      where: {
        state: { in: ['LINKED', 'CREATING', 'UNKNOWN'] },
        order: { paymentStatus: 'FAILED', status: 'CANCELLED' },
      },
      data: { state: 'REVIEW', reason: 'EXPIRED_UNCONFIRMED', updatedAt: new Date() },
    });
    return res.count;
  }
}
