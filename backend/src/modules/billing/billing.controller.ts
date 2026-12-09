import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { db } from '@foodmart/database';
import { authMiddleware } from '../../middleware/auth';
import { TokenPayload } from '../../lib/jwt';
import { BillingService, SAAS_PLANS } from './billing.service';

const billingRouter = new Hono();

const checkoutSchema = z.object({
  billingCycle: z.enum(['MONTHLY', 'YEARLY']),
});

const verifySchema = z.object({
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().optional(),
});

billingRouter.get('/plans', (c) => {
  return c.json({ success: true, data: SAAS_PLANS });
});

billingRouter.get('/status', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  try {
    const staff = await db.staff.findUnique({
      where: { id: user.userId },
      select: { restaurantId: true, role: true, isActive: true },
    });
    if (!staff || !staff.isActive) {
      return c.json({ success: false, message: 'Forbidden' }, 403);
    }
    const data = await BillingService.getStatus(staff.restaurantId);
    return c.json({ success: true, data });
  } catch (err: any) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

billingRouter.post('/checkout', authMiddleware(), zValidator('json', checkoutSchema), async (c) => {
  const user = c.get('user') as TokenPayload;
  const { billingCycle } = c.req.valid('json');
  try {
    const staff = await db.staff.findUnique({
      where: { id: user.userId },
      select: { restaurantId: true, role: true, isActive: true },
    });
    if (!staff || !staff.isActive || staff.role !== 'OWNER') {
      return c.json({ success: false, message: 'Only restaurant owner can manage billing' }, 403);
    }
    const data = await BillingService.createCheckout(staff.restaurantId, billingCycle);
    return c.json({ success: true, data });
  } catch (err: any) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

billingRouter.post('/verify', authMiddleware(), zValidator('json', verifySchema), async (c) => {
  const user = c.get('user') as TokenPayload;
  const body = c.req.valid('json');
  try {
    const staff = await db.staff.findUnique({
      where: { id: user.userId },
      select: { restaurantId: true, role: true, isActive: true },
    });
    if (!staff || !staff.isActive || staff.role !== 'OWNER') {
      return c.json({ success: false, message: 'Only restaurant owner can verify billing' }, 403);
    }
    const data = await BillingService.verifyCheckout(staff.restaurantId, body);
    return c.json({ success: true, message: 'Plan activated successfully', data });
  } catch (err: any) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

export { billingRouter };
