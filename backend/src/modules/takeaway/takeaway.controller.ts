import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';

import { db, Prisma } from '@foodmart/database';
import { RewardEvaluationError } from '../../lib/rewardEvaluationError';

import {
  placeTakeawayOrderSchema,
  paymentMethodSchema,
  hasStaffPermission,
  StaffPermissionKey,
} from '@foodmart/shared';
import { authMiddleware, optionalAuthMiddleware } from '../../middleware/auth';
import { publish } from '../../lib/sse';
import { resolveServerItemPricing } from '../../lib/pricing';
import { computeGstTotals } from '../../lib/invoice';
import { evaluateCheckoutRewards, completeOrderLoyaltyRewards } from '../../lib/loyaltyEngine';
import { enqueueInventoryOperation, inventoryPayloadForItems } from '../inventory/inventory-operations';
import { makeOrderAccessKey, verifyOrderAccessKey } from '../../lib/orderAccess';
import { lockMenuSnapshot } from '../order/order.repository';

const router = new Hono();

// Helper to generate takeaway token number
function generateTokenNumber(): string {
  const timestamp = Date.now().toString();
  return `TK-${timestamp.slice(-4)}`;
}

// Helper to sanitize order decimals
function sanitizeOrder(order: any) {
  return {
    ...order,
    subtotal: Number(order.subtotal),
    taxAmount: Number(order.taxAmount),
    totalAmount: Number(order.totalAmount),
    items: order.items?.map((item: any) => ({
      ...item,
      unitPrice: Number(item.unitPrice),
      totalPrice: Number(item.totalPrice),
      selectedModifiers: typeof item.selectedModifiers === 'string'
        ? JSON.parse(item.selectedModifiers)
        : item.selectedModifiers,
    })) || [],
  };
}

// Helper to verify staff + permission for restaurant
async function verifyStaffForRestaurant(
  userId: string,
  restaurantId: string,
  requiredPerm?: StaffPermissionKey,
  altPerm?: StaffPermissionKey
): Promise<boolean> {
  const staff = await db.staff.findUnique({
    where: { id: userId },
    include: { restaurant: { select: { rolePermissions: true } } },
  });
  if (!staff || staff.restaurantId !== restaurantId || !staff.isActive) return false;
  if (!requiredPerm) return true;
  const okPrimary = hasStaffPermission(
    staff.role,
    requiredPerm,
    staff.restaurant?.rolePermissions,
    staff.permissionsOverride
  );
  if (okPrimary) return true;
  if (altPerm) {
    return hasStaffPermission(
      staff.role,
      altPerm,
      staff.restaurant?.rolePermissions,
      staff.permissionsOverride
    );
  }
  return false;
}

// ─────────────────────────────────────────────
// POST /takeaway (Customer places takeaway order)
// ─────────────────────────────────────────────
router.post('/', optionalAuthMiddleware(), zValidator('json', placeTakeawayOrderSchema), async (c) => {
  const user = c.get('optionalUser') || c.get('user');
  const { restaurantId, items, notes, guestName, guestPhone, rewardCode, redeemPoints, skipAuto, clientIdempotencyKey } = c.req.valid('json');

  // Idempotent deduplication for double-tap protection
  if (clientIdempotencyKey) {
    const existing = await db.order.findUnique({
      where: { clientIdempotencyKey },
      include: {
        items: true,
        customer: { select: { id: true, name: true, phone: true } },
      },
    });
    if (existing) {
      if (existing.restaurantId !== restaurantId || existing.type !== 'TAKEAWAY' ||
          existing.source !== 'TAKEAWAY_ONLINE' || !user?.userId || Boolean(user.role) || existing.customerId !== user.userId) {
        return c.json({ success: false, message: 'Checkout key already used. Contact the restaurant if an order was placed.' }, 409);
      }
      const orderAccessKey = makeOrderAccessKey(existing.id);
      return c.json({
        success: true,
        message: 'Takeaway order already placed.',
        data: { ...sanitizeOrder(existing), orderAccessKey },
      });
    }
  }

  // Verify restaurant is active
  const restaurant = await db.restaurant.findUnique({
    where: { id: restaurantId },
  });

  if (!restaurant || !['ACTIVE', 'TRIAL'].includes(restaurant.status)) {
    c.status(400);
    return c.json({ success: false, message: 'Restaurant not found or inactive' });
  }

  if (!restaurant.allowTakeaway) {
    c.status(400);
    return c.json({ success: false, message: 'Takeaway ordering is not supported by this restaurant' });
  }

  // Fetch menu items from DB to prevent client-side price tampering
  const menuItemIds = items.map((i) => i.menuItemId);
  const dbMenuItems = await db.menuItem.findMany({
    where: {
      id: { in: menuItemIds },
      category: {
        menu: { restaurantId },
      },
      isAvailable: true,
    },
  });

  if (dbMenuItems.length !== new Set(menuItemIds).size) {
    c.status(400);
    return c.json({
      success: false,
      message: 'One or more menu items are invalid or currently unavailable',
    });
  }

  const menuItemsMap = new Map(dbMenuItems.map((item) => [item.id, item]));

  // Reject invalid selections before creating any order or payment.
  try {
    for (const item of items) resolveServerItemPricing(menuItemsMap.get(item.menuItemId)!, item.selectedModifiers);
  } catch (error) {
    return c.json({ success: false, message: error instanceof Error ? error.message : 'Invalid modifier selection' }, 400);
  }

  // Calculate subtotal using actual DB prices + validated modifier prices
  let subtotal = 0;
  const orderItemsData = items.map((item) => {
    const dbItem = menuItemsMap.get(item.menuItemId)!;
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

  // Retrieve Tax configuration + identify customer before reward evaluation
  const tokenNumber = generateTokenNumber();

  // Phone is contact information, not proof of ownership of an account.
  const customerId = user && !user.role ? user.userId : null;
  const displayCustomerName = customerId ? (user?.name || user?.email || 'Guest') : (guestName?.trim() || 'Guest');
  const displayCustomerPhone = guestPhone?.replace(/\D/g, '').slice(-10) || '';
  if (!customerId && displayCustomerPhone.length !== 10) {
    return c.json({ success: false, message: 'Please enter Name and 10-digit Phone to place takeaway order' }, 400);
  }

  const taxConfig = await db.taxConfig.findUnique({
    where: { restaurantId },
  });
  const evalItems = orderItemsData.map((it) => ({
    menuItemId: it.menuItemId,
    categoryId: menuItemsMap.get(it.menuItemId)?.categoryId || null,
    unitPrice: it.unitPrice,
    quantity: it.quantity,
    totalPrice: it.totalPrice,
  }));
  const rewardEval = await evaluateCheckoutRewards({
    restaurantId,
    customerId,
    items: evalItems,
    subtotal,
    manualRewardCode: rewardCode,
    skipAuto,
    redeemPoints,
  });
  const { discountAmount, cgstAmount, sgstAmount, taxAmount, grandTotal: totalAmount } = computeGstTotals(
    subtotal,
    taxConfig,
    rewardEval.discountAmount
  );

  // Create takeaway order
  const menuSnapshot = dbMenuItems.map(item => ({ id: item.id, name: item.name, price: item.price.toString(), modifiers: JSON.stringify(item.modifiers) }));
  const taxSnapshot = JSON.stringify(taxConfig);
  let order;
  try {
  order = await db.$transaction(async tx => {
    await lockMenuSnapshot(tx, restaurantId, menuSnapshot);
    const restaurants = await tx.$queryRaw<Array<{ id: string; status: string; allowTakeaway: boolean }>>`
      SELECT id, status, "allowTakeaway" FROM "Restaurant" WHERE id = ${restaurantId} FOR UPDATE`;
    if (!restaurants.length || !['ACTIVE', 'TRIAL'].includes(restaurants[0].status) || !restaurants[0].allowTakeaway) {
      throw new Error('Restaurant is no longer accepting takeaway orders.');
    }
    const currentTax = await tx.taxConfig.findUnique({ where: { restaurantId } });
    if (JSON.stringify(currentTax) !== taxSnapshot) throw new Error('Tax settings changed. Please refresh and retry your order.');
    const created = await tx.order.create({
    data: {
      customerId,
      restaurantId,
      type: 'TAKEAWAY',
      source: 'TAKEAWAY_ONLINE',
      status: 'RECEIVED',
      paymentStatus: 'PENDING',
      orderedByName: displayCustomerName,
      ...(!customerId && displayCustomerPhone ? { guestContact: { create: { phone: displayCustomerPhone } } } : {}),
      subtotal,
      discountAmount,
      appliedRewardCodeId: rewardEval.appliedRewardCode?.id || null,
      appliedRewardLabel: rewardEval.summaryLabel,
      loyaltyPointsUsed: rewardEval.pointsUsed,
      taxAmount,
      cgstAmount,
      sgstAmount,
      totalAmount,
      tokenNumber,
      notes,
      clientIdempotencyKey: clientIdempotencyKey || undefined,
      items: {
        create: orderItemsData,
      },
    },
    include: {
      items: true,
      customer: {
        select: { id: true, name: true, phone: true },
      },
    },
    });
    const payload = await inventoryPayloadForItems(tx, restaurantId, orderItemsData);
    await enqueueInventoryOperation(tx, { orderId: created.id, restaurantId, operation: 'DEDUCT', payload });
    return created;
  });

  } catch (error) {
    if (error instanceof Error && ['Menu is being updated. Please retry your order.',
      'Menu changed. Please refresh the menu and retry your order.',
      'Tax settings changed. Please refresh and retry your order.',
      'Restaurant is no longer accepting takeaway orders.'].includes(error.message)) {
      return c.json({ success: false, message: error.message }, 409);
    }
    throw error;
  }

  const orderAccessKey = makeOrderAccessKey(order.id);
  const sanitized = { ...sanitizeOrder(order), orderAccessKey };

  publish(`restaurant:${restaurantId}`, 'NEW_TAKEAWAY', {
    orderId: order.id,
    tokenNumber,
    customerName: order.customer?.name || displayCustomerName,
    customerPhone: order.customer?.phone || displayCustomerPhone,
    paymentStatus: order.paymentStatus,
    prepaid: false,
    totalAmount: sanitized.totalAmount,
    items: sanitized.items,
  });

  return c.json({
    success: true,
    message: 'Takeaway order placed successfully. Awaiting restaurant confirmation.',
    data: sanitized,
  });
});

// ─────────────────────────────────────────────
// PATCH /takeaway/:id/accept (Manager accepts)
// ─────────────────────────────────────────────
router.patch('/:id/accept', authMiddleware(), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const order = await db.order.findUnique({
    where: { id },
    include: { items: true },
  });

  if (!order || order.type !== 'TAKEAWAY') {
    c.status(404);
    return c.json({ success: false, message: 'Takeaway order not found' });
  }

  const isStaff = await verifyStaffForRestaurant(user.userId, order.restaurantId, 'TAKEAWAY');
  if (!isStaff) {
    c.status(403);
    return c.json({ success: false, message: 'Forbidden' });
  }

  if (order.status !== 'RECEIVED') {
    c.status(400);
    return c.json({ success: false, message: `Cannot accept order with status: ${order.status}` });
  }

  const changed = await db.order.updateMany({
    where: {
      id, type: 'TAKEAWAY', status: 'RECEIVED',
      OR: [{ gatewayOrderId: null }, { paymentStatus: 'CONFIRMED' }],
    },
    data: { status: 'PREPARING' },
  });
  if (changed.count !== 1) return c.json({ success: false, message: 'Payment pending or order state changed' }, 409);
  const updated = await db.order.findUniqueOrThrow({ where: { id }, include: { items: true } });

  const sanitized = sanitizeOrder(updated);

  // Publish to restaurant (KDS) and customer takeaway stream
  publish(`restaurant:${order.restaurantId}`, 'ORDER_STATUS_UPDATED', sanitized);
  publish(`takeaway:${order.id}`, 'ORDER_CONFIRMED', {
    orderId: order.id,
    status: 'PREPARING',
    tokenNumber: order.tokenNumber,
  });

  return c.json({
    success: true,
    message: 'Takeaway order accepted and sent to kitchen',
    data: sanitized,
  });
});

// ─────────────────────────────────────────────
// PATCH /takeaway/:id/reject (Manager rejects)
// ─────────────────────────────────────────────
router.patch('/:id/reject', authMiddleware(), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const order = await db.order.findUnique({ where: { id } });

  if (!order || order.type !== 'TAKEAWAY') {
    c.status(404);
    return c.json({ success: false, message: 'Takeaway order not found' });
  }

  const isStaff = await verifyStaffForRestaurant(user.userId, order.restaurantId, 'TAKEAWAY');
  if (!isStaff) {
    c.status(403);
    return c.json({ success: false, message: 'Forbidden' });
  }

  if (order.status !== 'RECEIVED') {
    c.status(400);
    return c.json({ success: false, message: `Cannot reject order with status: ${order.status}` });
  }

  const updated = await db.$transaction(async tx => {
    const changed = await tx.order.updateMany({
      where: { id, type: 'TAKEAWAY', status: 'RECEIVED', gatewayOrderId: null,
        paymentStatus: { not: 'CONFIRMED' },
        OR: [{ payment: { is: null } }, { payment: { is: { status: { not: 'CONFIRMED' } } } }] },
      data: { status: 'CANCELLED' },
    });
    if (changed.count !== 1) return null;
    await enqueueInventoryOperation(tx, { orderId: id, restaurantId: order.restaurantId, operation: 'REVERSE' });
    return tx.order.findUniqueOrThrow({ where: { id } });
  });
  if (!updated) return c.json({ success: false, message: 'Order changed or payment requires reconciliation before rejection' }, 409);

  publish(`restaurant:${order.restaurantId}`, 'ORDER_STATUS_UPDATED', { orderId: id, status: 'CANCELLED' });
  publish(`takeaway:${order.id}`, 'ORDER_CANCELLED', {
    orderId: order.id,
    status: 'CANCELLED',
    tokenNumber: order.tokenNumber,
  });

  return c.json({
    success: true,
    message: 'Takeaway order rejected',
    data: updated,
  });
});

// ─────────────────────────────────────────────
// PATCH /takeaway/:id/ready (Chef/Manager marks READY)
// ─────────────────────────────────────────────
router.patch('/:id/ready', authMiddleware(), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const order = await db.order.findUnique({ where: { id } });

  if (!order || order.type !== 'TAKEAWAY') {
    c.status(404);
    return c.json({ success: false, message: 'Takeaway order not found' });
  }

  const isStaff = await verifyStaffForRestaurant(user.userId, order.restaurantId, 'TAKEAWAY', 'KDS');
  if (!isStaff) {
    c.status(403);
    return c.json({ success: false, message: 'Forbidden' });
  }

  if (order.status !== 'PREPARING') {
    c.status(400);
    return c.json({ success: false, message: `Cannot mark ready for order with status: ${order.status}` });
  }

  const changed = await db.order.updateMany({
    where: {
      id, type: 'TAKEAWAY', status: 'PREPARING',
      OR: [{ gatewayOrderId: null }, { paymentStatus: 'CONFIRMED' }],
    },
    data: { status: 'READY' },
  });
  if (changed.count !== 1) return c.json({ success: false, message: 'Payment pending or order state changed' }, 409);
  const updated = await db.order.findUniqueOrThrow({ where: { id } });

  publish(`restaurant:${order.restaurantId}`, 'ORDER_STATUS_UPDATED', { orderId: id, status: 'READY' });
  publish(`takeaway:${order.id}`, 'ORDER_READY', {
    orderId: order.id,
    status: 'READY',
    tokenNumber: order.tokenNumber,
  });

  return c.json({
    success: true,
    message: 'Takeaway order marked as READY for pickup',
    data: updated,
  });
});

// ─────────────────────────────────────────────
// PATCH /takeaway/:id/paid (Manager marks paid + picked up)
// ─────────────────────────────────────────────
router.patch('/:id/paid', authMiddleware(), zValidator('json', paymentMethodSchema), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const { method } = c.req.valid('json');

  const order = await db.order.findUnique({
    where: { id },
    include: { items: true },
  });

  if (!order || order.type !== 'TAKEAWAY') {
    c.status(404);
    return c.json({ success: false, message: 'Takeaway order not found' });
  }

  const isStaff = await verifyStaffForRestaurant(user.userId, order.restaurantId, 'TAKEAWAY', 'SETTLE');
  if (!isStaff) {
    c.status(403);
    return c.json({ success: false, message: 'Forbidden' });
  }

  if (order.status !== 'READY' && order.status !== 'PREPARING') {
    c.status(400);
    return c.json({ success: false, message: `Cannot mark paid for order with status: ${order.status}` });
  }
  if (order.gatewayOrderId) {
    return c.json({ success: false, message: 'Online checkout must settle through the gateway reconciliation flow' }, 409);
  }

  // Preserve booked totals; reject stale rewards before recording counter payment.
  const points = new Prisma.Decimal(order.loyaltyPointsUsed || 0);
  const bookedRewards = points.gt(0) || Boolean(order.appliedRewardCodeId);
  let result;
  try {
    result = await db.$transaction(async (tx) => {
      // Deactivation and table settlement lock customer records first. A manual
      // reward can belong to a different customer, so lock both owners in order.
      const codeOwner = order.appliedRewardCodeId
        ? await tx.rewardCode.findUnique({ where: { id: order.appliedRewardCodeId }, select: { customerId: true } })
        : null;
      if (order.appliedRewardCodeId && !codeOwner) {
        throw new RewardEvaluationError('Reward changed. Reconcile the order before collecting payment.');
      }
      const owners = Array.from(new Set([order.customerId, codeOwner?.customerId].filter(
        (value): value is string => Boolean(value)
      ))).sort();
      let customerActive = !order.customerId;
      for (const ownerId of owners) {
        const rows = await tx.$queryRaw<Array<{ isActive: boolean }>>`
          SELECT "isActive" FROM "Customer" WHERE id = ${ownerId} FOR UPDATE`;
        if (ownerId === order.customerId) customerActive = rows[0]?.isActive === true;
        if (!rows[0]?.isActive && (bookedRewards || ownerId !== order.customerId)) {
          throw new RewardEvaluationError('Reward customer changed. Reconcile the order before collecting payment.');
        }
      }
      if (points.gt(0)) {
        if (!order.customerId) throw new RewardEvaluationError('Reward wallet missing. Reconcile the order before collecting payment.');
        const config = await tx.$queryRaw<Array<{ isActive: boolean }>>`
          SELECT "isActive" FROM "LoyaltyConfig" WHERE "restaurantId" = ${order.restaurantId} FOR SHARE`;
        const wallets = await tx.$queryRaw<Array<{ totalPoints: Prisma.Decimal }>>`
          SELECT "totalPoints" FROM "LoyaltyAccount" WHERE "customerId" = ${order.customerId} FOR UPDATE`;
        const held = await tx.rewardReservation.aggregate({
          where: { customerId: order.customerId, state: 'HELD' }, _sum: { points: true },
        });
        if (!config[0]?.isActive || !wallets[0] ||
            new Prisma.Decimal(wallets[0].totalPoints).minus(held._sum.points ?? 0).lt(points)) {
          throw new RewardEvaluationError('Reward balance changed. Reconcile the order before collecting payment.');
        }
      }
      if (order.appliedRewardCodeId) {
        const codes = await tx.$queryRaw<Array<{ customerId: string; restaurantId: string; status: string; expiresAt: Date | null }>>`
          SELECT "customerId", "restaurantId", status, "expiresAt" FROM "reward_codes"
          WHERE id = ${order.appliedRewardCodeId} FOR UPDATE`;
        const code = codes[0];
        const heldCode = await tx.rewardReservation.findFirst({
          where: { rewardCodeId: order.appliedRewardCodeId, state: 'HELD' }, select: { id: true },
        });
        if (!code || code.customerId !== codeOwner?.customerId || code.restaurantId !== order.restaurantId ||
            code.status !== 'ACTIVE' || (code.expiresAt && code.expiresAt.getTime() <= Date.now()) || heldCode) {
          throw new RewardEvaluationError('Reward code changed. Reconcile the order before collecting payment.');
        }
      }
      const changed = await tx.order.updateMany({
        where: {
          id, restaurantId: order.restaurantId, type: 'TAKEAWAY', gatewayOrderId: null,
          customerId: order.customerId, appliedRewardCodeId: order.appliedRewardCodeId,
          loyaltyPointsUsed: order.loyaltyPointsUsed, totalAmount: order.totalAmount,
          discountAmount: order.discountAmount, paymentStatus: order.paymentStatus,
          status: { in: ['READY', 'PREPARING'] },
        },
        data: { status: 'DELIVERED', paymentStatus: 'CONFIRMED' },
      });
      if (changed.count !== 1) throw new RewardEvaluationError('Order changed. Refresh before collecting payment.');
      const updatedOrder = await tx.order.findUniqueOrThrow({ where: { id }, include: { items: true } });

      const previousPayment = await tx.payment.findUnique({ where: { orderId: id } });
      await tx.payment.upsert({
        where: { orderId: id },
        create: {
          orderId: id,
          amount: order.totalAmount,
          method,
          status: 'CONFIRMED',
          confirmedAt: new Date(),
          confirmedBy: user.userId,
        },
        update: previousPayment?.status === 'CONFIRMED' && previousPayment.confirmedAt
          ? {}
          : { method, status: 'CONFIRMED', confirmedAt: new Date(), confirmedBy: user.userId },
      });

      // A deactivated customer may still collect an order without rewards.
      // Loyalty, payment and order state otherwise commit or roll back together.
      if (customerActive || bookedRewards) {
        await completeOrderLoyaltyRewards({
          restaurantId: order.restaurantId, customerId: order.customerId,
          grandTotal: Number(order.totalAmount),
          items: updatedOrder.items.map(it => ({ menuItemId: it.menuItemId, quantity: it.quantity, name: it.name })),
          appliedRewardCodeId: order.appliedRewardCodeId, pointsUsed: Number(points),
          orderId: order.id, tx,
        });
      }
      return updatedOrder;
    });
  } catch (error) {
    if (error instanceof RewardEvaluationError) {
      return c.json({ success: false, message: error.message }, 409);
    }
    throw error;
  }

  const sanitized = sanitizeOrder(result);

  publish(`restaurant:${order.restaurantId}`, 'ORDER_STATUS_UPDATED', { orderId: id, status: 'DELIVERED' });
  publish(`takeaway:${order.id}`, 'ORDER_COMPLETE', {
    orderId: order.id,
    status: 'DELIVERED',
    tokenNumber: order.tokenNumber,
    loyaltyToken: null,
    newlyUnlockedCodes: [],
  });

  return c.json({
    success: true,
    message: 'Takeaway order paid and picked up.',
    data: {
      ...sanitized,
      loyaltyToken: null,
      newlyUnlockedCodes: [],
    },
  });
});

// ─────────────────────────────────────────────
// GET /takeaway/restaurant/:restaurantId (Manager views active takeaway orders)
// ─────────────────────────────────────────────
router.get('/restaurant/:restaurantId', authMiddleware(), async (c) => {
  const user = c.get('user');
  const restaurantId = c.req.param('restaurantId');

  const isStaff = await verifyStaffForRestaurant(user.userId, restaurantId, 'TAKEAWAY', 'KDS');
  if (!isStaff) {
    c.status(403);
    return c.json({ success: false, message: 'Forbidden' });
  }

  const include = {
    guestContact: { select: { phone: true } },
    items: true,
    customer: {
      select: { id: true, name: true, phone: true, email: true },
    },
  };
  const [activeOrders, completedOrders] = await Promise.all([
    db.order.findMany({
      where: {
        restaurantId,
        type: 'TAKEAWAY',
        status: { notIn: ['DELIVERED', 'CANCELLED'] },
        OR: [{ gatewayOrderId: null }, { paymentStatus: 'CONFIRMED' }],
      },
      include,
      orderBy: { createdAt: 'asc' },
    }),
    db.order.findMany({
      where: { restaurantId, type: 'TAKEAWAY', status: 'DELIVERED' },
      include,
      orderBy: { updatedAt: 'desc' },
      take: 10,
    }),
  ]);

  const sanitizedOrders = [...activeOrders, ...completedOrders].map(({ guestContact, ...order }) => ({
    ...sanitizeOrder(order),
    guestPhone: guestContact?.phone || null,
  }));

  return c.json({
    success: true,
    data: sanitizedOrders,
  });
});

// ─────────────────────────────────────────────
// GET /takeaway/:id (Customer or staff views takeaway order)
// ─────────────────────────────────────────────
router.get('/:id', optionalAuthMiddleware(), async (c) => {
  const user = c.get('optionalUser') || c.get('user');
  const orderKey = c.req.query('key') || c.req.header('X-Order-Key') || '';
  const id = c.req.param('id');

  const order = await db.order.findUnique({
    where: { id },
    include: {
      items: {
        include: { menuItem: true },
      },
      payment: true,
      customer: {
        select: { id: true, name: true, phone: true },
      },
    },
  });

  if (!order || order.type !== 'TAKEAWAY') {
    c.status(404);
    return c.json({ success: false, message: 'Takeaway order not found' });
  }

  const keyValid = verifyOrderAccessKey(order.id, orderKey);
  const isStaff = user ? await verifyStaffForRestaurant(user.userId, order.restaurantId) : false;
  const isOwnerCustomer = Boolean(user && order.customerId && order.customerId === user.userId);
  if (!keyValid && !isOwnerCustomer && !isStaff && user?.role !== 'ADMIN') {
    c.status(user ? 403 : 401);
    return c.json({ success: false, message: user ? 'Forbidden' : 'Unauthorized' });
  }

  const sanitized = sanitizeOrder(order);
  // Only expose a minimal summary after the order access check above.
  const refundTotals = await db.paymentRefund.groupBy({
    by: ['state'],
    where: { orderId: order.id, restaurantId: order.restaurantId,
      state: { in: ['REQUESTED', 'UNKNOWN', 'PENDING', 'PROCESSED', 'FAILED'] } },
    _sum: { amountPaise: true },
    _count: { _all: true },
  });
  const processedPaise = refundTotals.find(row => row.state === 'PROCESSED')?._sum.amountPaise || 0;
  const checking = refundTotals.some(row => ['REQUESTED', 'UNKNOWN', 'PENDING'].includes(row.state));
  const failed = refundTotals.some(row => row.state === 'FAILED');

  return c.json({
    success: true,
    data: { ...sanitized, refundSummary: { processedPaise, checking, failed } },
  });
});

export const takeawayRouter = router;
