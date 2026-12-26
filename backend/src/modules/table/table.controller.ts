import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { reconcileHistoricalPrepaid } from './prepaid-reconciliation.service';

import {
  initiateSessionSchema,
  verifySessionSchema,
  attachGuestProfileSchema,
  serviceRequestSchema,
  transferTableSchema,
  mergeTablesSchema,
  settleSessionBillSchema,
} from '@foodmart/shared';
import { authMiddleware, optionalAuthMiddleware } from '../../middleware/auth';
import { rateLimit, getClientIp } from '../../middleware/rateLimit';
import { TableService, SessionAuthContext } from './table.service';

function getSessionAuth(c: any): SessionAuthContext {
  const user = c.get('optionalUser') || c.get('user');
  return {
    userId: user?.userId,
    role: user?.role,
    guestToken: c.req.header('X-Guest-Token') || c.req.query('guestToken') || '',
  };
}

const router = new Hono();

router.post('/:id/prepaid-reconciliation', authMiddleware(),
  rateLimit({ keyPrefix: 'prepaid_reconciliation', windowSec: 60, max: 10 }),
  zValidator('json', z.object({
    orderId: z.string().min(1).max(200),
    servicePaise: z.number().int().min(0).max(999999999),
    roundOffPaise: z.number().int().min(-50).max(50),
    evidenceReference: z.string().trim().min(10).max(500),
  })), async c => {
    try {
      const data = await reconcileHistoricalPrepaid({
        sessionId: c.req.param('id'), actorId: c.get('user').userId, ...c.req.valid('json'),
      });
      return c.json({ success: true, data });
    } catch (err: any) {
      return c.json({ success: false, message: err.message }, err.message === 'Forbidden' ? 403 : 409);
    }
  });

// ─────────────────────────────────────────────
// PUBLIC BILL VIEW (Zero-login WhatsApp invoice link)
// GET /sessions/public/bill/:billToken
// ─────────────────────────────────────────────
router.get('/public/bill/:billToken', rateLimit({ keyPrefix: 'pub_bill', windowSec: 60, max: 60 }), async (c) => {
  const billToken = c.req.param('billToken') || '';
  try {
    const data = await TableService.getPublicBill(billToken);
    return c.json({ success: true, data });
  } catch (err: any) {
    c.status(404);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// GET /sessions/initiate (Staff resolves active session ID for a table)
// ─────────────────────────────────────────────
router.get('/initiate', authMiddleware(), async (c) => {
  const user = c.get('user');
  const tableId = c.req.query('tableId');
  if (!tableId) {
    c.status(400);
    return c.json({ success: false, message: 'Missing tableId query parameter' });
  }

  try {
    const session = await TableService.getActiveTableSession(tableId, user.userId, user.role);
    return c.json({ success: true, data: session });
  } catch (err: any) {
    c.status(err.message.includes('Forbidden') ? 403 : 404);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// POST /sessions/initiate (QR Scan — zero login required)
// ─────────────────────────────────────────────
router.post(
  '/initiate',
  rateLimit({
    keyPrefix: 'sess_init',
    windowSec: 60,
    max: 120,
    keyFn: (c) => `${getClientIp(c)}:${c.req.header('X-Guest-Token') || 'anon'}`,
  }),
  optionalAuthMiddleware(),
  zValidator('json', initiateSessionSchema),
  async (c) => {
  const optionalUser = c.get('optionalUser');
  const guestToken = c.req.header('X-Guest-Token') || '';
  const { qrCode, guestName, guestPhone } = c.req.valid('json');

  try {
    const data = await TableService.initiateSession(qrCode, optionalUser?.userId, {
      guestName,
      guestPhone,
      guestToken,
    });
    return c.json({
      success: true,
      message: 'Table session initiated',
      data,
    });
  } catch (err: any) {
    if (err.message.includes('suspended') || err.message.includes('expired')) {
      c.status(403);
    } else if (err.message.includes('not found')) {
      c.status(404);
    } else {
      c.status(400);
    }
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// POST /sessions/verify (Verify customer chosen code - Mode B)
// ─────────────────────────────────────────────
router.post(
  '/verify',
  rateLimit({
    keyPrefix: 'sess_verify',
    windowSec: 60,
    max: 120,
    keyFn: (c) => `${getClientIp(c)}:${c.req.header('X-Guest-Token') || 'anon'}`,
  }),
  optionalAuthMiddleware(),
  zValidator('json', verifySessionSchema),
  async (c) => {
  const { sessionId, verifyCode } = c.req.valid('json');

  try {
    const updatedSession = await TableService.verifySession(sessionId, verifyCode);
    return c.json({
      success: true,
      message: 'Table session verified and active',
      data: updatedSession,
    });
  } catch (err: any) {
    c.status(400);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// POST /sessions/:id/regenerate-code
// ─────────────────────────────────────────────
router.post('/:id/regenerate-code', rateLimit({ keyPrefix: 'sess_regen', windowSec: 60, max: 10 }), optionalAuthMiddleware(), async (c) => {
  const id = c.req.param('id');
  try {
    const data = await TableService.regenerateVerifyCode(id, getSessionAuth(c));
    return c.json({ success: true, data });
  } catch (err: any) {
    c.status(err.message.includes('Forbidden') ? 403 : 400);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// PATCH /sessions/:id/guest (Save Name + Phone at checkout without password)
// ─────────────────────────────────────────────
router.patch('/:id/guest', rateLimit({ keyPrefix: 'guest_profile', windowSec: 60, max: 10 }), optionalAuthMiddleware(), zValidator('json', attachGuestProfileSchema), async (c) => {
  const id = c.req.param('id');
  const { guestName, guestPhone } = c.req.valid('json');

  try {
    const data = await TableService.attachGuestProfile(id, guestName, guestPhone, getSessionAuth(c));
    return c.json({ success: true, data });
  } catch (err: any) {
    c.status(err.message.includes('Forbidden') ? 403 : 400);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// GET /sessions/restaurant/:restaurantId/pending-verifications
// ─────────────────────────────────────────────
router.get('/restaurant/:restaurantId/pending-verifications', authMiddleware(), async (c) => {
  const user = c.get('user');
  const restaurantId = c.req.param('restaurantId');
  try {
    const data = await TableService.getPendingVerifications(restaurantId, user.userId, user.role);
    return c.json({ success: true, data });
  } catch (err: any) {
    c.status(err.message.includes('Forbidden') ? 403 : 400);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// GET /sessions/restaurant/:restaurantId/service-requests
// ─────────────────────────────────────────────
router.get('/restaurant/:restaurantId/service-requests', authMiddleware(), async (c) => {
  const user = c.get('user');
  const restaurantId = c.req.param('restaurantId');
  try {
    const data = await TableService.getPendingServiceRequests(restaurantId, user.userId, user.role);
    return c.json({ success: true, data });
  } catch (err: any) {
    c.status(err.message.includes('Forbidden') ? 403 : 400);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// PATCH /sessions/service-requests/:reqId/resolve
// ─────────────────────────────────────────────
router.patch('/service-requests/:reqId/resolve', authMiddleware(), async (c) => {
  const reqId = c.req.param('reqId');
  const user = c.get('user');
  try {
    const data = await TableService.resolveServiceRequest(reqId, user.userId, user.role);
    return c.json({ success: true, data });
  } catch (err: any) {
    c.status(err.message.includes('Forbidden') ? 403 : 400);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// GET /sessions/restaurant/:restaurantId/z-report
// ─────────────────────────────────────────────
router.get('/restaurant/:restaurantId/z-report', authMiddleware(), async (c) => {
  const user = c.get('user');
  const restaurantId = c.req.param('restaurantId');
  const dateStr = c.req.query('date');
  try {
    const data = await TableService.getDailyZReport(restaurantId, dateStr, user.userId, user.role);
    return c.json({ success: true, data });
  } catch (err: any) {
    c.status(err.message.includes('Forbidden') ? 403 : 400);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// GET /sessions/:id (Get details with orders + GST breakdown)
// ─────────────────────────────────────────────
router.get('/:id', optionalAuthMiddleware(), async (c) => {
  const id = c.req.param('id');

  try {
    const data = await TableService.getSessionDetails(id, getSessionAuth(c));
    return c.json({ success: true, data });
  } catch (err: any) {
    c.status(err.message.includes('Forbidden') ? 403 : 404);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// POST /sessions/:id/service-request (Guest Call Waiter / Water / Bill)
// ─────────────────────────────────────────────
router.post('/:id/service-request', rateLimit({ keyPrefix: 'svc_req', windowSec: 60, max: 6 }), optionalAuthMiddleware(), zValidator('json', serviceRequestSchema), async (c) => {
  const id = c.req.param('id');
  const { type, note } = c.req.valid('json');

  try {
    const data = await TableService.createServiceRequest(id, type, note, getSessionAuth(c));
    return c.json({
      success: true,
      message: 'Staff notified',
      data,
    });
  } catch (err: any) {
    c.status(err.message.includes('Forbidden') ? 403 : 400);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// POST /sessions/:id/request-bill
// ─────────────────────────────────────────────
router.post('/:id/request-bill', optionalAuthMiddleware(), async (c) => {
  const id = c.req.param('id');

  try {
    const data = await TableService.requestBill(id, getSessionAuth(c));
    return c.json({
      success: true,
      message: 'Bill requested successfully',
      data,
    });
  } catch (err: any) {
    c.status(err.message.includes('Forbidden') ? 403 : 400);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// POST /sessions/:id/customer-paid (UPI/Cash claim)
// ─────────────────────────────────────────────
router.post('/:id/customer-paid', optionalAuthMiddleware(), async (c) => {
  const id = c.req.param('id');
  let method: 'CASH' | 'UPI' | 'CARD' = 'UPI';
  try {
    const body = await c.req.json();
    if (body?.method && ['CASH', 'UPI', 'CARD'].includes(body.method)) {
      method = body.method;
    }
  } catch {
    // Empty body defaults to UPI
  }

  try {
    await TableService.claimPayment(id, method, getSessionAuth(c));
    return c.json({
      success: true,
      message: 'Payment notification sent to staff',
    });
  } catch (err: any) {
    c.status(err.message.includes('Forbidden') ? 403 : 400);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// POST /sessions/:id/transfer (Staff transfers active table)
// ─────────────────────────────────────────────
router.post('/:id/transfer', authMiddleware(), zValidator('json', transferTableSchema), async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const { targetTableId } = c.req.valid('json');

  try {
    const data = await TableService.transferTable(id, targetTableId, user.userId, user.role);
    return c.json({
      success: true,
      message: `Moved to Table ${data.toTable}`,
      data,
    });
  } catch (err: any) {
    c.status(err.message.includes('Forbidden') ? 403 : 400);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// POST /sessions/:id/merge (Staff merges two open table sessions)
// ─────────────────────────────────────────────
router.post('/:id/merge', authMiddleware(), zValidator('json', mergeTablesSchema), async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const { targetSessionId } = c.req.valid('json');

  try {
    const data = await TableService.mergeTables(id, targetSessionId, user.userId, user.role);
    return c.json({
      success: true,
      message: `Merged Table ${data.fromTable} into Table ${data.toTable}`,
      data,
    });
  } catch (err: any) {
    c.status(err.message.includes('Forbidden') ? 403 : 400);
    return c.json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────
// POST /sessions/:id/confirm-payment (Staff settles bill + split payments + GST invoice)
// ─────────────────────────────────────────────
router.post('/:id/confirm-payment', authMiddleware(), async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');

  let settleData: any = undefined;
  let bodyText: string;
  try {
    bodyText = await c.req.text();
  } catch {
    return c.json({ success: false, message: 'Could not read settlement request' }, 400);
  }
  // Keep the legacy empty-body quick settlement; an explicit invalid body must never
  // silently become a default settlement.
  if (bodyText.length > 0) {
    let raw: unknown;
    try {
      raw = JSON.parse(bodyText);
    } catch {
      return c.json({ success: false, message: 'Invalid settlement JSON' }, 400);
    }
    const parsed = settleSessionBillSchema.strict().safeParse(raw);
    if (!parsed.success) {
      return c.json({ success: false, message: 'Invalid settlement details' }, 400);
    }
    settleData = parsed.data;
  }

  try {
    const data = await TableService.confirmPayment(id, user.userId, settleData, user.role);
    return c.json({
      success: true,
      message: 'Payment confirmed. Table session closed.',
      data,
    });
  } catch (err: any) {
    if (err.message.includes('Forbidden')) {
      c.status(403);
    } else {
      c.status(400);
    }
    return c.json({ success: false, message: err.message });
  }
});

export const tableRouter = router;
