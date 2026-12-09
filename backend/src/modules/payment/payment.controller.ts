import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { optionalAuthMiddleware } from '../../middleware/auth';
import { rateLimit, getClientIp } from '../../middleware/rateLimit';
import { TokenPayload } from '../../lib/jwt';
import { PaymentService } from './payment.service';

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
          .array(z.object({ name: z.string(), price: z.number() }))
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

// Primary per-restaurant Razorpay webhook route
paymentRouter.post('/razorpay/webhook/:restaurantId', async (c) => {
  const restaurantId = c.req.param('restaurantId');
  const rawBody = await c.req.text();
  const signature = c.req.header('x-razorpay-signature') || '';
  try {
    const data = await PaymentService.handleWebhook(rawBody, signature, restaurantId);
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
