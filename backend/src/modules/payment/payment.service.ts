import crypto from 'crypto';
import { db } from '@foodmart/database';
import { env, isMockPaymentsAllowed } from '../../config/env';
import { decryptSecret } from '../../lib/crypto';
import { computeGstTotals, formatInvoiceNumber } from '../../lib/invoice';
import { resolveServerItemPricing } from '../../lib/pricing';
import { publish } from '../../lib/sse';
import { sendPushToRestaurantStaff } from '../../lib/push';
import { InventoryService } from '../inventory/inventory.service';
import { OrderRepository } from '../order/order.repository';
import { makeOrderAccessKey } from '../../lib/orderAccess';
import { evaluateCheckoutRewards, completeOrderLoyaltyRewards } from '../../lib/loyaltyEngine';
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
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  if (signature.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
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
    if (isMockPaymentsAllowed()) {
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

  private static async fetchRazorpayPaymentMethod(
    keyId: string,
    keySecret: string,
    razorpayPaymentId: string
  ): Promise<'UPI' | 'CARD' | 'CASH'> {
    try {
      const basic = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpayPaymentId)}`, {
        headers: { Authorization: `Basic ${basic}` },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) {
        const data = (await res.json()) as { method?: string };
        return mapRazorpayMethodToPaymentMethod(data?.method);
      }
    } catch {
      // Fallback safely to UPI when network fetch times out
    }
    return 'UPI';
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
    if (body.clientIdempotencyKey) {
      const existing = await db.order.findUnique({
        where: { clientIdempotencyKey: body.clientIdempotencyKey },
        include: {
          session: { select: { tableId: true } },
        },
      });
      if (existing && existing.gatewayOrderId) {
        const existingRest = await db.restaurant.findUniqueOrThrow({
          where: { id: existing.restaurantId },
          select: {
            id: true,
            name: true,
            razorpayKeyId: true,
            razorpaySecretEnc: true,
          },
        });
        const keys = PaymentService.resolveRestaurantRazorpayKeys(existingRest);
        const grandTotal = Number(existing.totalAmount);
        return {
          orderId: existing.id,
          razorpayOrderId: existing.gatewayOrderId,
          amountPaise: Math.round(grandTotal * 100),
          amountInr: grandTotal,
          discountAmount: Number(existing.discountAmount || 0),
          appliedRewardLabel: existing.appliedRewardLabel,
          keyId: keys.keyId,
          mockMode: keys.isMock,
          restaurantName: existingRest.name,
          tableId: existing.session?.tableId || null,
          orderAccessKey: existing.type === 'TAKEAWAY' ? makeOrderAccessKey(existing.id) : undefined,
        };
      }
    }

    let restaurantId = body.restaurantId || '';
    let sessionId: string | null = null;
    let tableId: string | null = null;
    let customerId: string | null = auth.userId || null;
    let orderType: 'DINE_IN' | 'TAKEAWAY' = 'TAKEAWAY';

    if (body.sessionId) {
      const session = await OrderRepository.findSessionWithTable(body.sessionId);
      if (!session || !['ACTIVE', 'BILL_REQUESTED'].includes(session.status)) {
        throw new Error('Table session is not active');
      }
      const okCust = Boolean(auth.userId && session.customerId === auth.userId);
      const okGuest = Boolean(auth.guestToken && session.guestToken === auth.guestToken);
      if (!okCust && !okGuest) {
        throw new Error('Forbidden: Invalid table session credentials');
      }
      restaurantId = session.table.floor.branch.restaurantId;
      sessionId = session.id;
      tableId = session.tableId;
      orderType = 'DINE_IN';
      customerId = session.customerId || customerId;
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

    if (body.guestPhone) {
      const cust = await OrderRepository.upsertGuestCustomer(body.guestName || 'Guest', body.guestPhone);
      customerId = cust.id;
      if (sessionId) {
        await OrderRepository.attachCustomerToSession(sessionId, cust.id, cust.name, cust.phone);
      }
    }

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
      customerId,
      items: evalItems,
      subtotal,
      manualRewardCode: body.rewardCode,
      skipAuto: body.skipAuto,
      redeemPoints: body.redeemPoints,
    });

    const taxConfig = await OrderRepository.findTaxConfig(restaurantId);
    const { discountAmount, cgstAmount, sgstAmount, taxAmount, grandTotal } = computeGstTotals(
      subtotal,
      taxConfig,
      rewardEval.discountAmount
    );
    const amountPaise = Math.round(grandTotal * 100);

    let razorpayOrderId = `order_prepaid_mock_${crypto.randomBytes(8).toString('hex')}`;

    if (!keys.isMock) {
      const basic = Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basic}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: `ord_${Date.now()}`,
          notes: { restaurantId, sessionId: sessionId || '', type: orderType },
        }),
      });
      if (!rzpRes.ok) {
        const text = await rzpRes.text();
        throw new Error(`Razorpay order creation failed: ${text}`);
      }
      const rzpData = (await rzpRes.json()) as { id: string };
      razorpayOrderId = rzpData.id;
    }

    const roundNumber = sessionId ? (await OrderRepository.countSessionOrders(sessionId)) + 1 : 1;

    const order = await db.order.create({
      data: {
        sessionId,
        customerId,
        restaurantId,
        type: orderType,
        source: orderType === 'TAKEAWAY' ? 'TAKEAWAY_ONLINE' : 'QR_GUEST',
        status: 'RECEIVED',
        paymentStatus: 'PENDING',
        gatewayOrderId: razorpayOrderId,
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
        totalAmount: grandTotal,
        notes: body.notes,
        items: { create: orderItemsData },
      },
      include: { items: true },
    });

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
    if (keys.isMock && !isMockPaymentsAllowed()) {
      throw new Error('Mock payment confirmation is disabled in this environment');
    }

    if (!keys.isMock && !params.skipSignatureCheck) {
      const expected = crypto
        .createHmac('sha256', keys.keySecret)
        .update(`${params.razorpayOrderId}|${params.razorpayPaymentId}`)
        .digest('hex');
      const sig = params.razorpaySignature || '';
      if (
        sig.length !== expected.length ||
        !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
      ) {
        throw new Error('Invalid Razorpay payment signature');
      }
    }

    const resolvedMethod: 'UPI' | 'CARD' | 'CASH' =
      params.paymentMethod ||
      (!keys.isMock
        ? await PaymentService.fetchRazorpayPaymentMethod(
            keys.keyId,
            keys.keySecret,
            params.razorpayPaymentId
          )
        : 'UPI');

    // Atomic conditional claim inside $transaction prevents verify-client + webhook race
    const txResult = await db.$transaction(async (tx) => {
      const claimed = await tx.order.updateMany({
        where: {
          id: order.id,
          paymentStatus: { not: 'CONFIRMED' },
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
        return { alreadyConfirmed: true, updatedOrder: existing };
      }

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

      if (order.session?.tableId) {
        await tx.table.update({
          where: { id: order.session.tableId },
          data: { status: 'ORDER_PENDING' },
        });
      }

      return { alreadyConfirmed: false, updatedOrder };
    });

    const confirmed = txResult.updatedOrder;
    const orderAccessKey = confirmed.type === 'TAKEAWAY' ? makeOrderAccessKey(confirmed.id) : undefined;
    const customerName = order.customer?.name || confirmed.orderedByName || 'Online Guest';
    const customerPhone = order.customer?.phone || '';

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

    InventoryService.deductForOrder(
      confirmed.id,
      confirmed.items.map((it) => ({ menuItemId: it.menuItemId, quantity: it.quantity }))
    ).catch(() => {});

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
      loyaltyToken: loyaltyResult.loyaltyToken,
      newlyUnlockedCodes: loyaltyResult.newlyUnlockedCodes,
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
    const razorpayPaymentId = entity?.id || `wh_${Date.now()}`;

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

      const confirmed = await PaymentService.confirmPrepaidOrder({
        razorpayOrderId,
        razorpayPaymentId,
        skipSignatureCheck: true,
        paymentMethod: mapRazorpayMethodToPaymentMethod(entity?.method),
      });
      return { confirmedOrderId: confirmed.id };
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
        const confirmed = await PaymentService.confirmPrepaidOrder({
          razorpayOrderId,
          razorpayPaymentId,
          skipSignatureCheck: true,
          paymentMethod: mapRazorpayMethodToPaymentMethod(entity?.method),
        });
        return { confirmedOrderId: confirmed.id };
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
    return res.count;
  }
}
