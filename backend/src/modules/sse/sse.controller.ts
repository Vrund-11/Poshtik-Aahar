import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { getCookie } from 'hono/cookie';
import { db } from '@foodmart/database';
import { verifyAccessToken, TokenPayload } from '../../lib/jwt';
import { addConnection, removeConnection } from '../../lib/sse';
import { verifyOrderAccessKey } from '../../lib/orderAccess';
import { redis } from '../../config/redis';
import { isActiveTokenSubject } from '../../middleware/auth';

const router = new Hono();

// Helper to authenticate user from single-use SSE ticket, headers, HttpOnly cookies, or legacy query token
async function authenticate(c: any, preferredCookie: 'staff_token' | 'foodmood_token' = 'staff_token'): Promise<TokenPayload | null> {
  const ticket = c.req.query('ticket') || '';
  if (ticket) {
    const key = `sse_ticket:${ticket}`;
    const raw = await redis.get(key);
    if (raw) {
      await redis.del(key);
      let payload: TokenPayload;
      try {
        payload = JSON.parse(raw) as TokenPayload;
      } catch {
        return null;
      }
      return payload && await isActiveTokenSubject(payload) ? payload : null;
    }
    return null;
  }

  const authHeader = c.req.header('Authorization');
  let token = '';

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1];
  } else {
    token =
      getCookie(c, preferredCookie) ||
      getCookie(c, 'staff_token') ||
      getCookie(c, 'foodmood_token') ||
      c.req.query('token') ||
      '';
  }

  if (!token) return null;

  let payload: TokenPayload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return null;
  }
  return await isActiveTokenSubject(payload) ? payload : null;
}

// ─────────────────────────────────────────────
// GET /sse/table/:sessionId (Customer / Guest stream)
// ─────────────────────────────────────────────
router.get('/table/:sessionId', async (c) => {
  const sessionId = c.req.param('sessionId');
  const payload = await authenticate(c, 'foodmood_token');
  const guestToken = c.req.query('guestToken') || c.req.header('X-Guest-Token') || '';

  const session = await db.tableSession.findUnique({
    where: { id: sessionId },
  });

  if (!session) {
    c.status(404);
    return c.json({ success: false, message: 'Table session not found' });
  }

  const authorizedByCustomer = Boolean(payload && session.customerId && session.customerId === payload.userId);
  const authorizedByGuest = Boolean(guestToken && session.guestToken === guestToken);

  if (!authorizedByCustomer && !authorizedByGuest) {
    c.status(403);
    return c.json({ success: false, message: 'Forbidden: You do not own this session stream' });
  }

  return streamSSE(c, async (stream) => {
    const connectionKey = `table:${sessionId}`;
    addConnection(connectionKey, stream);

    await stream.writeSSE({
      event: 'CONNECTED',
      data: JSON.stringify({ sessionId, status: session.status }),
    });

    await new Promise<void>((resolve) => {
      const pingInterval = setInterval(async () => {
        try {
          await stream.writeSSE({ event: 'PING', data: '{}' });
        } catch {
          clearInterval(pingInterval);
          removeConnection(connectionKey, stream);
          resolve();
        }
      }, 25000);

      stream.onAbort(() => {
        clearInterval(pingInterval);
        removeConnection(connectionKey, stream);
        resolve();
      });
    });
  });
});

// ─────────────────────────────────────────────
// GET /sse/restaurant/:restaurantId (Staff KDS/Manager stream)
// ─────────────────────────────────────────────
router.get('/restaurant/:restaurantId', async (c) => {
  const restaurantId = c.req.param('restaurantId');
  const payload = await authenticate(c, 'staff_token');

  if (!payload) {
    c.status(401);
    return c.json({ success: false, message: 'Unauthorized: Invalid or expired stream credentials' });
  }

  const staff = await db.staff.findUnique({
    where: { id: payload.userId },
  });

  if (!staff || staff.restaurantId !== restaurantId || !staff.isActive) {
    c.status(403);
    return c.json({ success: false, message: 'Forbidden: Unauthorized staff stream access' });
  }

  return streamSSE(c, async (stream) => {
    const connectionKey = `restaurant:${restaurantId}`;
    addConnection(connectionKey, stream);

    await stream.writeSSE({
      event: 'CONNECTED',
      data: JSON.stringify({ restaurantId, role: staff.role }),
    });

    await new Promise<void>((resolve) => {
      const pingInterval = setInterval(async () => {
        try {
          await stream.writeSSE({ event: 'PING', data: '{}' });
        } catch {
          clearInterval(pingInterval);
          removeConnection(connectionKey, stream);
          resolve();
        }
      }, 25000);

      stream.onAbort(() => {
        clearInterval(pingInterval);
        removeConnection(connectionKey, stream);
        resolve();
      });
    });
  });
});

// ─────────────────────────────────────────────
// GET /sse/takeaway/:orderId (Customer takeaway stream)
// ─────────────────────────────────────────────
router.get('/takeaway/:orderId', async (c) => {
  const orderId = c.req.param('orderId');
  const payload = await authenticate(c, 'foodmood_token');
  const orderKey = c.req.query('key') || c.req.query('guestToken') || '';

  const order = await db.order.findUnique({
    where: { id: orderId },
  });

  if (!order || order.type !== 'TAKEAWAY') {
    c.status(404);
    return c.json({ success: false, message: 'Takeaway order not found' });
  }

  const authorizedByKey = verifyOrderAccessKey(orderId, orderKey);
  const authorizedByUser = Boolean(
    payload && (order.customerId === payload.userId || payload.restaurantId === order.restaurantId)
  );

  if (!authorizedByKey && !authorizedByUser) {
    c.status(payload ? 403 : 401);
    return c.json({
      success: false,
      message: payload ? 'Forbidden: You do not own this takeaway order' : 'Unauthorized',
    });
  }

  return streamSSE(c, async (stream) => {
    const connectionKey = `takeaway:${orderId}`;
    addConnection(connectionKey, stream);

    await stream.writeSSE({
      event: 'CONNECTED',
      data: JSON.stringify({ orderId, status: order.status, tokenNumber: order.tokenNumber }),
    });

    await new Promise<void>((resolve) => {
      const pingInterval = setInterval(async () => {
        try {
          await stream.writeSSE({ event: 'PING', data: '{}' });
        } catch {
          clearInterval(pingInterval);
          removeConnection(connectionKey, stream);
          resolve();
        }
      }, 25000);

      stream.onAbort(() => {
        clearInterval(pingInterval);
        removeConnection(connectionKey, stream);
        resolve();
      });
    });
  });
});

export const sseRouter = router;
