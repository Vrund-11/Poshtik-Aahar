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

// Install the abort listener before the first await. Hono does not replay an
// abort to listeners registered after the client has already disconnected.
async function serveStream(
  stream: { writeSSE: (message: { event?: string; data: string }) => Promise<void>; onAbort: (callback: () => void) => void; abort: () => void },
  connectionKey: string,
  connected: Record<string, unknown>,
  customerId?: string,
) {
  let resolveClosed!: () => void;
  let closed = false;
  let pingInterval: ReturnType<typeof setInterval> | undefined;
  const closedPromise = new Promise<void>((resolve) => { resolveClosed = resolve; });
  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (pingInterval) clearInterval(pingInterval);
    removeConnection(connectionKey, guardedStream);
    // Also release a writer blocked on a disconnected or stalled reader.
    stream.abort();
    resolveClosed();
  };

  // Revalidate before every event, including pub/sub delivery and heartbeats.
  // Independent guest/order keys do not depend on a customer account.
  // An already-running check may race a concurrent deactivation commit.
  let pending = Promise.resolve();
  let queued = 0;
  const maxQueuedEvents = 64;
  const guardedStream = {
    writeSSE(message: { event?: string; data: string; id?: string; retry?: number }): Promise<void> {
      if (closed) return Promise.resolve();
      // A slow reader must not accumulate an unbounded promise/event queue.
      if (queued >= maxQueuedEvents) {
        cleanup();
        return Promise.resolve();
      }
      queued++;
      const write = pending.then(async () => {
        if (closed) return;
        try {
          if (customerId && !(await isActiveTokenSubject({ userId: customerId, email: '' }))) {
            cleanup();
            return;
          }
          if (!closed) await stream.writeSSE(message);
        } catch {
          // Fail closed on a database or write failure.
          cleanup();
        }
      }).finally(() => { queued--; });
      pending = write;
      return write;
    },
  };

  stream.onAbort(cleanup);
  addConnection(connectionKey, guardedStream);
  pingInterval = setInterval(() => {
    void guardedStream.writeSSE({ event: 'PING', data: '{}' });
  }, 25000);

  try {
    await guardedStream.writeSSE({ event: 'CONNECTED', data: JSON.stringify(connected) });
    await closedPromise;
  } finally {
    cleanup();
  }
}

// Helper to authenticate user from single-use SSE ticket, headers, HttpOnly cookies, or legacy query token
async function authenticate(c: any, preferredCookie: 'staff_token' | 'foodmood_token' = 'staff_token'): Promise<TokenPayload | null> {
  const ticket = c.req.query('ticket') || '';
  if (ticket) {
    const key = `sse_ticket:${ticket}`;
    const raw = await redis.consumeOneShot(key);
    if (raw) {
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

  return streamSSE(c, (stream) =>
    serveStream(stream, `table:${sessionId}`, { sessionId, status: session.status }, !authorizedByGuest && payload && !payload.role ? payload.userId : undefined)
  );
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

  return streamSSE(c, (stream) =>
    serveStream(stream, `restaurant:${restaurantId}`, { restaurantId, role: staff.role })
  );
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

  return streamSSE(c, (stream) =>
    serveStream(stream, `takeaway:${orderId}`, { orderId, status: order.status, tokenNumber: order.tokenNumber }, !authorizedByKey && payload && !payload.role ? payload.userId : undefined)
  );
});

export const sseRouter = router;
