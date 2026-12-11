import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';

import { db } from '@foodmart/database';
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
import { OrderRepository } from '../order/order.repository';
import { makeOrderAccessKey, verifyOrderAccessKey } from '../../lib/orderAccess';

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

  let customerId: string | null = user?.userId || null;
  let displayCustomerName = user?.name || user?.email || guestName || 'Guest';
  let displayCustomerPhone = guestPhone || '';
  if (!customerId && guestPhone) {
    const guestCust = await OrderRepository.upsertGuestCustomer(guestName || 'Guest', guestPhone);
    customerId = guestCust.id;
    displayCustomerName = guestCust.name;
    displayCustomerPhone = guestCust.phone;
  }
  if (!customerId) {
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
  const order = await db.order.create({
    data: {
      customerId,
      restaurantId,
      type: 'TAKEAWAY',
      source: 'TAKEAWAY_ONLINE',
      status: 'RECEIVED',
      orderedByName: displayCustomerName,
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

  const updated = await db.order.update({
    where: { id },
    data: { status: 'PREPARING' },
    include: { items: true },
  });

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

  const updated = await db.order.update({
    where: { id },
    data: { status: 'CANCELLED' },
  });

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

  const updated = await db.order.update({
    where: { id },
    data: { status: 'READY' },
  });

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

  // Transactionally: update order & create payment record (avoid duplicate Payment if prepaid)
  const result = await db.$transaction(async (tx) => {
    const updatedOrder = await tx.order.update({
      where: { id },
      data: {
        status: 'DELIVERED',
        paymentStatus: 'CONFIRMED',
      },
      include: { items: true },
    });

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

    return updatedOrder;
  });

  const loyaltyResult = await completeOrderLoyaltyRewards({
    restaurantId: order.restaurantId,
    customerId: order.customerId,
    grandTotal: Number(order.totalAmount),
    items: order.items.map((it) => ({
      menuItemId: it.menuItemId,
      quantity: it.quantity,
      name: it.name,
    })),
    appliedRewardCodeId: order.appliedRewardCodeId,
    pointsUsed: Number(order.loyaltyPointsUsed || 0),
    orderId: order.id,
  }).catch(() => ({ loyaltyToken: null, newlyUnlockedCodes: [] }));

  const sanitized = sanitizeOrder(result);

  publish(`restaurant:${order.restaurantId}`, 'ORDER_STATUS_UPDATED', { orderId: id, status: 'DELIVERED' });
  publish(`takeaway:${order.id}`, 'ORDER_COMPLETE', {
    orderId: order.id,
    status: 'DELIVERED',
    tokenNumber: order.tokenNumber,
    loyaltyToken: loyaltyResult.loyaltyToken,
    newlyUnlockedCodes: loyaltyResult.newlyUnlockedCodes,
  });

  return c.json({
    success: true,
    message: 'Takeaway order paid and picked up. Loyalty rewards processed.',
    data: {
      ...sanitized,
      loyaltyToken: loyaltyResult.loyaltyToken,
      newlyUnlockedCodes: loyaltyResult.newlyUnlockedCodes,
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

  const orders = await db.order.findMany({
    where: {
      restaurantId,
      type: 'TAKEAWAY',
      status: { notIn: ['DELIVERED', 'CANCELLED'] },
    },
    include: {
      items: true,
      customer: {
        select: { id: true, name: true, phone: true, email: true },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  const sanitizedOrders = orders.map(sanitizeOrder);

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

  return c.json({
    success: true,
    data: sanitized,
  });
});

export const takeawayRouter = router;
