import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { authMiddleware, optionalAuthMiddleware } from '../../middleware/auth';
import { db } from '@foodmart/database';
import { rateLimit, getClientIp } from '../../middleware/rateLimit';
import { TokenPayload } from '../../lib/jwt';
import { PaymentService } from './payment.service';
import { checkPaymentReview, recordRefundedCapture } from './payment-review.service';
import { PaymentRefundService } from './payment-refund.service';

const paymentRouter = new Hono();

const createOrderSchema = z.object({
  sessionId: z.string().optional(),
  restaurantId: z.string().optional(),
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1),
        quantity: z.number().int().min(1).max(50),
        notes: z.string().optional(),
        selectedModifiers: z
          .array(z.object({ name: z.string(), price: z.number(), group: z.string().optional(), groupName: z.string().optional() }))
          .optional(),
      })
    )
    .min(1),
  notes: z.string().optional(),
  guestName: z.string().optional(),
  guestPhone: z.string().optional(),
  rewardCode: z.string().max(24).optional(),
  redeemPoints: z.coerce.number().min(0).optional().default(0),
  skipAuto: z.boolean().optional(),
  clientIdempotencyKey: z.string().max(80).optional(),
});

const verifyClientSchema = z.object({
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().optional(),
});

paymentRouter.post(
  '/razorpay/create-order',
  rateLimit({
    keyPrefix: 'rzp_create',
    windowSec: 60,
    max: 120,
    keyFn: (c) => `${getClientIp(c)}:${c.req.header('X-Guest-Token') || 'anon'}`,
  }),
  optionalAuthMiddleware(),
  zValidator('json', createOrderSchema),
  async (c) => {
    const optionalUser = c.get('optionalUser') as TokenPayload | undefined;
    const guestToken = c.req.header('X-Guest-Token') || '';
    const body = c.req.valid('json');
    try {
      const data = await PaymentService.createRazorpayOrder(
        { userId: optionalUser?.userId, guestToken },
        body
      );
      return c.json({ success: true, data });
    } catch (err: any) {
      return c.json({ success: false, message: err.message }, 400);
    }
  }
);

// Staff review queue for payments that cannot safely settle automatically.
paymentRouter.get('/review', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await db.staff.findUnique({
    where: { id: user.userId },
    select: { restaurantId: true, role: true, isActive: true },
  });
  if (!staff?.isActive || !['OWNER', 'MANAGER'].includes(staff.role)) {
    return c.json({ success: false, message: 'Forbidden' }, 403);
  }
  const attempts = await db.paymentAttempt.findMany({
    where: { state: 'REVIEW', order: { restaurantId: staff.restaurantId } },
    include: {
      order: { select: {
        id: true, type: true, status: true, paymentStatus: true,
        totalAmount: true, createdAt: true, tokenNumber: true,
      } },
      reviewEvents: { orderBy: { createdAt: 'desc' }, take: 20 },
    },
    orderBy: { updatedAt: 'desc' },
    take: 100,
  });
  const captures = attempts.length ? await db.paymentReviewEvent.findMany({
    where: { receipt: { in: attempts.map(attempt => attempt.receipt) }, eventType: 'CAPTURE_OBSERVED' },
    select: { receipt: true, paymentId: true },
  }) : [];
  const capturePaymentIds = new Map<string, string[]>();
  for (const capture of captures) {
    if (!capture.paymentId) continue;
    const ids = capturePaymentIds.get(capture.receipt) || [];
    ids.push(capture.paymentId);
    capturePaymentIds.set(capture.receipt, ids);
  }
  return c.json({
    success: true,
    data: attempts.map(attempt => ({
      receipt: attempt.receipt,
      orderId: attempt.orderId,
      providerOrderId: attempt.providerOrderId,
      reviewPaymentId: attempt.reviewPaymentId,
      capturePaymentIds: capturePaymentIds.get(attempt.receipt) || [],
      reason: attempt.reason,
      updatedAt: attempt.updatedAt,
      events: attempt.reviewEvents.map(event => ({
        id: event.id, eventType: event.eventType, paymentId: event.paymentId,
        reason: event.reason, amountPaise: event.amountPaise,
        evidence: event.evidence, createdAt: event.createdAt,
      })),
      order: {
        ...attempt.order,
        totalAmount: Number(attempt.order.totalAmount),
      },
    })),
  });
});

// Owner-only provider recheck. A read from Razorpay is logged, but never settles or refunds an order.
paymentRouter.post('/review/:receipt/check', authMiddleware(),
  rateLimit({ keyPrefix: 'payment_review_check', windowSec: 60, max: 10,
    keyFn: c => (c.get('user') as TokenPayload).userId }),
  zValidator('json', z.object({ paymentId: z.string().regex(/^pay_[A-Za-z0-9]+$/).optional() })),
  async c => {
    const user = c.get('user') as TokenPayload;
    const staff = await db.staff.findUnique({
      where: { id: user.userId }, select: { restaurantId: true, role: true, isActive: true },
    });
    if (!staff?.isActive || staff.role !== 'OWNER') {
      return c.json({ success: false, message: 'Forbidden' }, 403);
    }
    try {
      const data = await checkPaymentReview({
        receipt: c.req.param('receipt'), restaurantId: staff.restaurantId,
        actorId: user.userId, paymentId: c.req.valid('json').paymentId,
      });
      return c.json({ success: true, data });
    } catch (err: any) {
      const message = err?.message || 'Provider check failed';
      const status = message === 'Payment review not found' ? 404 :
        message.startsWith('Provider check failed') ? 503 : 409;
      return c.json({ success: false, message }, status);
    }
  }
);

// Record a provider-verified outcome for one observed capture; the order review remains open.
paymentRouter.post('/review/:receipt/refunded-capture', authMiddleware(),
  rateLimit({ keyPrefix: 'payment_review_refunded', windowSec: 60, max: 10,
    keyFn: c => (c.get('user') as TokenPayload).userId }),
  zValidator('json', z.object({ paymentId: z.string().regex(/^pay_[A-Za-z0-9]+$/) })),
  async c => {
    const user = c.get('user') as TokenPayload;
    const staff = await db.staff.findUnique({ where: { id: user.userId },
      select: { restaurantId: true, role: true, isActive: true } });
    if (!staff?.isActive || staff.role !== 'OWNER') return c.json({ success: false, message: 'Forbidden' }, 403);
    try {
      const data = await recordRefundedCapture({ receipt: c.req.param('receipt'),
        restaurantId: staff.restaurantId, actorId: user.userId, paymentId: c.req.valid('json').paymentId });
      return c.json({ success: true, data });
    } catch (err: any) {
      const message = err?.message || 'Could not verify refunded capture';
      const status = message === 'Recorded capture not found' || message === 'Payment review not found' ? 404 :
        message.startsWith('Provider check failed') ? 503 : 409;
      return c.json({ success: false, message }, status);
    }
  }
);

function presentRefund<T extends { requestBody: string; idempotencyKey: string }>(row: T) {
  const { requestBody: _body, idempotencyKey: _key, ...publicRow } = row;
  return publicRow;
}

const refundRequestSchema = z.object({
  requestId: z.string().uuid(), orderId: z.string().min(1),
  paymentId: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  amountPaise: z.number().int().positive(), reason: z.string().trim().min(10).max(500),
});

paymentRouter.get('/refunds', authMiddleware(), async c => {
  const user = c.get('user') as TokenPayload;
  const staff = await db.staff.findUnique({ where: { id: user.userId },
    select: { restaurantId: true, role: true, isActive: true } });
  if (!staff?.isActive || !['OWNER', 'MANAGER'].includes(staff.role)) {
    return c.json({ success: false, message: 'Forbidden' }, 403);
  }
  const refunds = await db.paymentRefund.findMany({
    where: { restaurantId: staff.restaurantId },
    include: { events: { orderBy: { createdAt: 'desc' }, take: 20 } },
    orderBy: { createdAt: 'desc' }, take: 100,
  });
  return c.json({ success: true, data: refunds.map(presentRefund) });
});

paymentRouter.post('/refunds/preview', authMiddleware(),
  rateLimit({ keyPrefix: 'refund_preview', windowSec: 60, max: 10,
    keyFn: c => (c.get('user') as TokenPayload).userId }),
  zValidator('json', z.object({ orderId: z.string().min(1).max(200),
    paymentId: z.string().regex(/^pay_[A-Za-z0-9]+$/) })), async c => {
    const user = c.get('user') as TokenPayload;
    const staff = await db.staff.findUnique({ where: { id: user.userId },
      select: { restaurantId: true, role: true, isActive: true } });
    if (!staff?.isActive || staff.role !== 'OWNER') return c.json({ success: false, message: 'Forbidden' }, 403);
    try {
      const { orderId, paymentId } = c.req.valid('json');
      const data = await PaymentRefundService.preview(staff.restaurantId, orderId, paymentId);
      return c.json({ success: true, data });
    } catch (err: any) {
      return c.json({ success: false, message: err?.message || 'Refund balance check failed' }, 409);
    }
  }
);

paymentRouter.post('/refunds', authMiddleware(),
  rateLimit({ keyPrefix: 'refund_request', windowSec: 60, max: 5,
    keyFn: c => (c.get('user') as TokenPayload).userId }),
  zValidator('json', refundRequestSchema), async c => {
    const user = c.get('user') as TokenPayload;
    const staff = await db.staff.findUnique({ where: { id: user.userId },
      select: { restaurantId: true, role: true, isActive: true } });
    if (!staff?.isActive || staff.role !== 'OWNER') {
      return c.json({ success: false, message: 'Forbidden' }, 403);
    }
    try {
      const data = await PaymentRefundService.request({
        ...c.req.valid('json'), restaurantId: staff.restaurantId, actorId: user.userId,
      });
      return c.json({ success: true, data: presentRefund(data) });
    } catch (err: any) {
      return c.json({ success: false, message: err?.message || 'Refund request failed' }, 409);
    }
  }
);

paymentRouter.post('/refunds/:id/retry', authMiddleware(),
  rateLimit({ keyPrefix: 'refund_retry', windowSec: 60, max: 5,
    keyFn: c => (c.get('user') as TokenPayload).userId }), async c => {
    const user = c.get('user') as TokenPayload;
    const staff = await db.staff.findUnique({ where: { id: user.userId },
      select: { restaurantId: true, role: true, isActive: true } });
    if (!staff?.isActive || staff.role !== 'OWNER') {
      return c.json({ success: false, message: 'Forbidden' }, 403);
    }
    try {
      const data = await PaymentRefundService.retry(staff.restaurantId, user.userId, c.req.param('id'));
      return c.json({ success: true, data: presentRefund(data) });
    } catch (err: any) {
      return c.json({ success: false, message: err?.message || 'Refund retry failed' }, 409);
    }
  }
);

// Primary per-restaurant Razorpay webhook route
paymentRouter.post('/razorpay/webhook/:restaurantId', async (c) => {
  const restaurantId = c.req.param('restaurantId');
  const rawBody = await c.req.text();
  const signature = c.req.header('x-razorpay-signature') || '';
  try {
    const eventType = JSON.parse(rawBody)?.event;
    const data = typeof eventType === 'string' && eventType.startsWith('refund.')
      ? await PaymentRefundService.handleSignedWebhook(rawBody, signature, restaurantId)
      : await PaymentService.handleWebhook(rawBody, signature, restaurantId);
    return c.json({ success: true, data });
  } catch (err: any) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

// Platform SaaS & order-lookup webhook route
paymentRouter.post('/razorpay/webhook', async (c) => {
  const rawBody = await c.req.text();
  const signature = c.req.header('x-razorpay-signature') || '';
  try {
    const data = await PaymentService.handleWebhook(rawBody, signature);
    return c.json({ success: true, data });
  } catch (err: any) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

paymentRouter.post(
  '/razorpay/verify-client',
  rateLimit({
    keyPrefix: 'rzp_verify',
    windowSec: 60,
    max: 120,
    keyFn: (c) => `${getClientIp(c)}:${c.req.header('X-Guest-Token') || 'anon'}`,
  }),
  zValidator('json', verifyClientSchema),
  async (c) => {
    const body = c.req.valid('json');
    try {
      const data = await PaymentService.confirmPrepaidOrder(body);
      return c.json({ success: true, data });
    } catch (err: any) {
      return c.json({ success: false, message: err.message }, 400);
    }
  }
);

export { paymentRouter };
