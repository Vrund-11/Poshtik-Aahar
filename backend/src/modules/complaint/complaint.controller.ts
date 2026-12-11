import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';

import { db } from '@foodmart/database';
import { submitComplaintSchema } from '@foodmart/shared';
import { authMiddleware, optionalAuthMiddleware } from '../../middleware/auth';
import { rbacMiddleware } from '../../middleware/rbac';
import { rateLimit } from '../../middleware/rateLimit';
import { analyzeComplaint } from '../../jobs/analyzeComplaint';
import { verifyOrderAccessKey } from '../../lib/orderAccess';

const router = new Hono();

// ─────────────────────────────────────────────
// POST /complaints (Authenticated Customer OR Verified X-Guest-Token Session)
// ─────────────────────────────────────────────
router.post('/', rateLimit({ keyPrefix: 'complaint_post', windowSec: 60, max: 6 }), optionalAuthMiddleware(), zValidator('json', submitComplaintSchema), async (c) => {
  const user = c.get('user');
  const guestToken = c.req.header('X-Guest-Token') || undefined;
  const { restaurantId, orderId, menuItemId, rawText, rating } = c.req.valid('json');

  // Verify restaurant exists
  const restaurant = await db.restaurant.findUnique({
    where: { id: restaurantId },
  });

  if (!restaurant) {
    c.status(404);
    return c.json({ success: false, message: 'Restaurant not found' });
  }

  const customerId = user && !user.role ? user.userId : null;
  const order = orderId ? await db.order.findFirst({
    where: { id: orderId, restaurantId },
    select: { id: true, type: true, customerId: true, sessionId: true, items: { select: { menuItemId: true } } },
  }) : null;
  if (orderId && !order) return c.json({ success: false, message: 'Order not found' }, 404);

  const session = guestToken ? await db.tableSession.findFirst({
    where: { guestToken, table: { floor: { branch: { restaurantId } } } },
    select: { id: true, customerId: true },
  }) : null;
  const customerAuthorized = Boolean(customerId && (!order || order.customerId === customerId));
  const guestAuthorized = Boolean(session && (!order || order.sessionId === session.id));
  const keyAuthorized = Boolean(order?.type === 'TAKEAWAY' &&
    verifyOrderAccessKey(order.id, c.req.header('X-Order-Key')));
  if (!customerAuthorized && !guestAuthorized && !keyAuthorized) {
    return c.json({ success: false, message: 'Verified customer, table session or takeaway key required' }, 403);
  }
  if (menuItemId && !order?.items.some(item => item.menuItemId === menuItemId)) {
    return c.json({ success: false, message: 'Dish was not part of this order' }, 400);
  }
  const verifiedCustomerId = order?.customerId ?? (guestAuthorized ? session?.customerId : customerId) ?? null;

  // Save complaint immediately
  const complaint = await db.complaint.create({
    data: {
      restaurantId,
      customerId: verifiedCustomerId,
      orderId: orderId || null,
      menuItemId: menuItemId || null,
      rawText,
      rating: rating || null,
      isAnalyzed: false,
      isResolved: false,
    },
  });

  // Trigger local rating-based triage (fire-and-forget)
  // This runs asynchronously and does not block the response
  analyzeComplaint(complaint.id).catch((err) => {
    console.error(`[Complaint] Background analysis failed for ${complaint.id}:`, err);
  });

  c.status(201);
  return c.json({
    success: true,
    message: 'Complaint submitted successfully. Your feedback is available for review.',
    data: {
      id: complaint.id,
      restaurantId: complaint.restaurantId,
      rawText: complaint.rawText,
      rating: complaint.rating,
      createdAt: complaint.createdAt,
    },
  });
});

// ─────────────────────────────────────────────
// GET /complaints/restaurant/:restaurantId (Owner views complaints)
// ─────────────────────────────────────────────
router.get('/restaurant/:restaurantId', authMiddleware(), rbacMiddleware(['OWNER']), async (c) => {
  const user = c.get('user');
  const restaurantId = c.req.param('restaurantId');

  // Verify owner belongs to this restaurant
  const staff = await db.staff.findUnique({
    where: { id: user.userId },
  });

  if (!staff || !staff.isActive || staff.restaurantId !== restaurantId) {
    c.status(403);
    return c.json({ success: false, message: 'Forbidden' });
  }

  // Build filters from query params
  const whereClause: any = { restaurantId };

  const categoryFilter = c.req.query('category');
  if (categoryFilter) {
    whereClause.category = categoryFilter;
  }

  const urgencyFilter = c.req.query('urgency');
  if (urgencyFilter) {
    whereClause.urgency = urgencyFilter;
  }

  const resolvedFilter = c.req.query('isResolved');
  if (resolvedFilter === 'true') {
    whereClause.isResolved = true;
  } else if (resolvedFilter === 'false') {
    whereClause.isResolved = false;
  }

  const page = parseInt(c.req.query('page') || '1');
  const limit = parseInt(c.req.query('limit') || '20');
  const skip = (page - 1) * limit;

  const [complaints, total] = await Promise.all([
    db.complaint.findMany({
      where: whereClause,
      include: {
        customer: {
          select: { id: true, name: true, phone: true, email: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    db.complaint.count({
      where: whereClause,
    }),
  ]);

  return c.json({
    success: true,
    data: complaints,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
});

// ─────────────────────────────────────────────
// PATCH /complaints/:id/resolve (Owner resolves complaint)
// ─────────────────────────────────────────────
router.patch('/:id/resolve', authMiddleware(), rbacMiddleware(['OWNER']), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const complaint = await db.complaint.findUnique({
    where: { id },
  });

  if (!complaint) {
    c.status(404);
    return c.json({ success: false, message: 'Complaint not found' });
  }

  // Verify owner
  const staff = await db.staff.findUnique({
    where: { id: user.userId },
  });

  if (!staff || !staff.isActive || staff.restaurantId !== complaint.restaurantId) {
    c.status(403);
    return c.json({ success: false, message: 'Forbidden' });
  }

  if (complaint.isResolved) {
    c.status(400);
    return c.json({ success: false, message: 'Complaint is already resolved' });
  }

  const updated = await db.complaint.update({
    where: { id },
    data: {
      isResolved: true,
      resolvedAt: new Date(),
      resolvedBy: user.userId,
    },
  });

  return c.json({
    success: true,
    message: 'Complaint marked as resolved',
    data: updated,
  });
});

export const complaintRouter = router;
