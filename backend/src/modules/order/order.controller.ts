import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';

import {
  placeOrderSchema,
  posOrderSchema,
  voidOrderSchema,
  updateOrderStatusSchema,
} from '@foodmart/shared';
import { authMiddleware, optionalAuthMiddleware } from '../../middleware/auth';
import { rateLimit, getClientIp } from '../../middleware/rateLimit';
import { TokenPayload } from '../../lib/jwt';
import { OrderService } from './order.service';

const router = new Hono();

// ─────────────────────────────────────────────
// POST /orders (QR Guest or Logged-in Customer places order)
// ─────────────────────────────────────────────
router.post(
  '/',
  rateLimit({
    keyPrefix: 'place_order',
    windowSec: 60,
    max: 120,
    keyFn: (c) => `${getClientIp(c)}:${c.req.header('X-Guest-Token') || 'anon'}`,
  }),
  optionalAuthMiddleware(),
  zValidator('json', placeOrderSchema),
  async (c) => {
  const optionalUser = c.get('optionalUser');
  const guestToken = c.req.header('X-Guest-Token') || '';
  const body = c.req.valid('json');

  try {
    const data = await OrderService.placeOrder(
      { userId: optionalUser?.userId, guestToken },
      body
    );
    return c.json({
      success: true,
      message: 'Order placed successfully',
      data,
    });
  } catch (err: any) {
    if (err.message.includes('Forbidden')) {
      c.status(403);
    } else {
      c.status(400);
    }
    return c.json({
      success: false,
      message: err.message,
    });
  }
});

// ─────────────────────────────────────────────
// POST /orders/counter (Staff Walk-In Dine-In & Parcel POS)
// ─────────────────────────────────────────────
router.post('/counter', authMiddleware(), zValidator('json', posOrderSchema), async (c) => {
  const user = c.get('user') as TokenPayload;
  const body = c.req.valid('json');

  try {
    const data = await OrderService.placeCounterOrder(user.userId, body);
    return c.json({
      success: true,
      message: 'Counter order sent to kitchen',
      data,
    });
  } catch (err: any) {
    if (err.message.includes('Forbidden')) {
      c.status(403);
    } else {
      c.status(400);
    }
    return c.json({
      success: false,
      message: err.message,
    });
  }
});

// ─────────────────────────────────────────────
// POST /orders/:id/void (Staff cancels/voids KOT with reason)
// ─────────────────────────────────────────────
router.post('/:id/void', authMiddleware(), zValidator('json', voidOrderSchema), async (c) => {
  const user = c.get('user') as TokenPayload;
  const id = c.req.param('id');
  const { reason } = c.req.valid('json');

  try {
    const data = await OrderService.voidOrder(user.userId, user.role || 'STAFF', id, reason);
    return c.json({
      success: true,
      message: 'Order voided',
      data,
    });
  } catch (err: any) {
    if (err.message.includes('Forbidden')) {
      c.status(403);
    } else if (err.message.includes('not found')) {
      c.status(404);
    } else {
      c.status(400);
    }
    return c.json({
      success: false,
      message: err.message,
    });
  }
});

// ─────────────────────────────────────────────
// PATCH /orders/:id/status (Staff updates order status)
// ─────────────────────────────────────────────
router.patch('/:id/status', authMiddleware(), zValidator('json', updateOrderStatusSchema), async (c) => {
  const user = c.get('user') as TokenPayload;
  const id = c.req.param('id');
  const { status } = c.req.valid('json');

  try {
    const data = await OrderService.updateOrderStatus(user.userId, user.role || 'CUSTOMER', id, status);
    return c.json({
      success: true,
      message: `Order status updated to ${status}`,
      data,
    });
  } catch (err: any) {
    if (err.message.includes('Forbidden')) {
      c.status(403);
    } else if (err.message.includes('not found')) {
      c.status(404);
    } else {
      c.status(400);
    }
    return c.json({
      success: false,
      message: err.message,
    });
  }
});

// ─────────────────────────────────────────────
// GET /orders/restaurant/:restaurantId (Active staff KDS)
// ─────────────────────────────────────────────
router.get('/restaurant/:restaurantId', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const restaurantId = c.req.param('restaurantId');

  try {
    const data = await OrderService.getRestaurantActiveOrders(user.userId, user.role || 'CUSTOMER', restaurantId);
    return c.json({
      success: true,
      data,
    });
  } catch (err: any) {
    if (err.message.includes('Forbidden')) {
      c.status(403);
    } else {
      c.status(400);
    }
    return c.json({
      success: false,
      message: err.message,
    });
  }
});

// ─────────────────────────────────────────────
// GET /orders/history (Customer's past orders — paginated)
// ─────────────────────────────────────────────
router.get('/history', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const page = parseInt(c.req.query('page') || '1');
  const limit = parseInt(c.req.query('limit') || '20');

  try {
    const { orders, pagination } = await OrderService.getCustomerOrderHistory(user.userId, page, limit);
    return c.json({
      success: true,
      data: orders,
      pagination,
    });
  } catch (err: any) {
    c.status(400);
    return c.json({
      success: false,
      message: err.message,
    });
  }
});

// ─────────────────────────────────────────────
// GET /orders/:id (Retrieve order details — Guest or Customer or Staff)
// ─────────────────────────────────────────────
router.get('/:id', optionalAuthMiddleware(), async (c) => {
  const optionalUser = c.get('optionalUser');
  const guestToken = c.req.header('X-Guest-Token') || c.req.query('guestToken') || '';
  const id = c.req.param('id');

  try {
    const data = await OrderService.getOrderDetails(
      { userId: optionalUser?.userId, role: optionalUser?.role, guestToken },
      id
    );
    return c.json({
      success: true,
      data,
    });
  } catch (err: any) {
    if (err.message.includes('Forbidden')) {
      c.status(403);
    } else {
      c.status(404);
    }
    return c.json({
      success: false,
      message: err.message,
    });
  }
});

// ─────────────────────────────────────────────
// GET /orders/:id/upsell (Customer gets upsell prompts)
// ─────────────────────────────────────────────
router.get('/:id/upsell', optionalAuthMiddleware(), async (c) => {
  const optionalUser = c.get('optionalUser');
  const guestToken = c.req.header('X-Guest-Token') || c.req.query('guestToken') || '';
  const id = c.req.param('id');

  try {
    const data = await OrderService.getOrderUpsellPrompts(
      { userId: optionalUser?.userId, guestToken },
      id
    );
    return c.json({
      success: true,
      data,
    });
  } catch (err: any) {
    if (err.message.includes('Forbidden')) {
      c.status(403);
    } else {
      c.status(404);
    }
    return c.json({
      success: false,
      message: err.message,
    });
  }
});

export const orderRouter = router;
