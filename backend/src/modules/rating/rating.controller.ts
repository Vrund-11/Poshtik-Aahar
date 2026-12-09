import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { db } from '@foodmart/database';
import { dishRatingSchema } from '@foodmart/shared';
import { optionalAuthMiddleware } from '../../middleware/auth';
import { rateLimit } from '../../middleware/rateLimit';
import { verifyOrderAccessKey } from '../../lib/orderAccess';
import { analyzeComplaint } from '../../jobs/analyzeComplaint';
import { redis } from '../../config/redis';

const ratingRouter = new Hono();

ratingRouter.post(
  '/',
  rateLimit({ keyPrefix: 'dish_rating', windowSec: 60, max: 20 }),
  optionalAuthMiddleware(),
  zValidator('json', dishRatingSchema),
  async (c) => {
    const user = c.get('optionalUser') || c.get('user');
    const guestToken = c.req.header('X-Guest-Token') || undefined;
    const orderKey = c.req.header('X-Order-Key') || undefined;
    const billTokenHdr = c.req.header('X-Bill-Token') || undefined;
    const { restaurantId, menuItemId, orderId, sessionId, rating, tag, note } = c.req.valid('json');

    const order = await db.order.findFirst({
      where: { id: orderId, restaurantId, status: { not: 'CANCELLED' } },
      include: {
        items: { select: { menuItemId: true, name: true } },
        session: { select: { guestToken: true, customerId: true, billToken: true } },
      },
    });

    if (!order) {
      return c.json({ success: false, message: 'Verified order not found' }, 404);
    }

    const authorizedByCustomer = Boolean(user?.userId && order.customerId === user.userId);
    const authorizedByGuest = Boolean(guestToken && order.session?.guestToken === guestToken);
    const authorizedByKey = Boolean(orderKey && verifyOrderAccessKey(order.id, orderKey));
    const authorizedBySessionId = Boolean(sessionId && order.sessionId === sessionId);
    const authorizedByBillToken = Boolean(
      billTokenHdr &&
        ((order.billToken && order.billToken === billTokenHdr) ||
          (order.session?.billToken && order.session.billToken === billTokenHdr))
    );

    if (
      !authorizedByCustomer &&
      !authorizedByGuest &&
      !authorizedByKey &&
      !authorizedBySessionId &&
      !authorizedByBillToken
    ) {
      return c.json({ success: false, message: 'Only verified diners on this order can rate dishes' }, 403);
    }

    const orderedItem = order.items.find((i) => i.menuItemId === menuItemId);
    if (!orderedItem) {
      return c.json({ success: false, message: 'Dish was not part of this order' }, 400);
    }

    const saved = await db.dishRating.upsert({
      where: { orderId_menuItemId: { orderId, menuItemId } },
      update: {
        rating,
        tag: tag || null,
        note: note || null,
      },
      create: {
        restaurantId,
        menuItemId,
        orderId,
        sessionId: order.sessionId || sessionId || null,
        customerId: order.customerId || user?.userId || null,
        rating,
        tag: tag || null,
        note: note || null,
      },
    });

    const agg = await db.dishRating.aggregate({
      where: { menuItemId },
      _avg: { rating: true },
      _count: { rating: true },
    });

    await db.menuItem.update({
      where: { id: menuItemId },
      data: {
        avgRating: Number((agg._avg.rating || 0).toFixed(2)),
        ratingCount: agg._count.rating,
      },
    });
    await redis.del(`menu:${restaurantId}`).catch(() => {});

    // 1-2 star ratings auto-create dish-linked complaint & run Gemini triage
    if (rating <= 2) {
      const complaintText = `Dish Rating (${rating}★) for ${orderedItem.name}${tag ? ` [${tag}]` : ''}${
        note ? `: ${note}` : ''
      }`;
      const comp = await db.complaint.create({
        data: {
          restaurantId,
          customerId: order.customerId || null,
          orderId,
          menuItemId,
          rawText: complaintText,
          rating,
          isAnalyzed: false,
          isResolved: false,
        },
      });
      analyzeComplaint(comp.id).catch(() => {});
    }

    return c.json({
      success: true,
      data: {
        ...saved,
        avgRating: Number((agg._avg.rating || 0).toFixed(2)),
        ratingCount: agg._count.rating,
      },
    });
  }
);

ratingRouter.get('/order/:orderId', async (c) => {
  const orderId = c.req.param('orderId');
  const list = await db.dishRating.findMany({ where: { orderId } });
  return c.json({ success: true, data: list });
});

export { ratingRouter };
