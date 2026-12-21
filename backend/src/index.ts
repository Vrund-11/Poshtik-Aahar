import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { serve } from '@hono/node-server';
import fs from 'fs';
import path from 'path';
import { db } from '@foodmart/database';
import { env } from './config/env';
import { isRedisReady } from './config/redis';
import { loggerMiddleware } from './middleware/logger';
import { errorHandler } from './middleware/error';

// Import modular routers
import { authRouter } from './modules/auth/auth.controller';
import { restaurantRouter } from './modules/restaurant/restaurant.controller';
import { menuRouter } from './modules/menu/menu.controller';
import { tableRouter } from './modules/table/table.controller';
import { orderRouter } from './modules/order/order.controller';
import { takeawayRouter } from './modules/takeaway/takeaway.controller';
import { queueRouter } from './modules/queue/queue.controller';
import { reservationRouter } from './modules/reservation/reservation.controller';
import { loyaltyRouter } from './modules/loyalty/loyalty.controller';
import { complaintRouter } from './modules/complaint/complaint.controller';
import { adminRouter } from './modules/admin/admin.controller';
import { ownerRouter } from './modules/owner/owner.controller';
import { billingRouter } from './modules/billing/billing.controller';
import { paymentRouter } from './modules/payment/payment.controller';
import { PaymentService } from './modules/payment/payment.service';
import { PaymentRefundService } from './modules/payment/payment-refund.service';
import { startInventoryOperationWorker } from './modules/inventory/inventory-operations';
import { offerRouter } from './modules/offer/offer.controller';
import { crmRouter } from './modules/crm/crm.controller';
import { ratingRouter } from './modules/rating/rating.controller';
import { inventoryRouter } from './modules/inventory/inventory.controller';
import { hrRouter } from './modules/hr/hr.controller';
import { sseRouter } from './modules/sse/sse.controller';

const app = new Hono();

// Global Middleware
app.use('*', loggerMiddleware());

const extraCorsOrigins = env.CORS_ORIGINS.split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const allowedOrigins = Array.from(
  new Set(
    [
      'http://localhost:3000',
      'http://localhost:8000',
      'http://localhost:7070',
      env.WEB_APP_URL,
      env.CUSTOMER_APP_URL,
      env.PARTNER_APP_URL,
      env.ADMIN_APP_URL,
      ...extraCorsOrigins,
    ].filter(Boolean)
  )
);

app.use(
  '*',
  cors({
    origin: (origin) => {
      // Omit Access-Control-Allow-Origin for non-browser / server-to-server calls without Origin
      if (!origin) return '';
      if (allowedOrigins.includes(origin)) return origin;
      if (
        env.NODE_ENV !== 'production' &&
        (origin.endsWith('.vercel.app') ||
          origin.startsWith('http://localhost:') ||
          origin.startsWith('http://127.0.0.1:'))
      ) {
        return origin;
      }
      return '';
    },
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Guest-Token', 'X-Bill-Token', 'X-Order-Key', 'X-Loyalty-Token'],
  })
);

// Request Payload Size Limits: 6 MB on upload routes, 1 MB on standard JSON API routes
const UPLOAD_ROUTE_RE =
  /\/(menu\/import-from-image|menus\/items\/upload-image|owner\/photos|admin\/restaurants\/[^/]+\/menu\/(import-from-image|items\/upload-image))$/;

app.use('/api/v1/*', async (c, next) => {
  const maxSize = UPLOAD_ROUTE_RE.test(c.req.path) ? 6 * 1024 * 1024 : 1024 * 1024;
  return bodyLimit({
    maxSize,
    onError: (ctx) =>
      ctx.json(
        {
          success: false,
          message: `Request payload too large (max ${Math.round(maxSize / (1024 * 1024))} MB)`,
        },
        413
      ),
  })(c, next);
});

// Security Headers Middleware
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
});

// Global Error Handler
app.onError(errorHandler);

// API Version 1 prefix Router
const apiV1 = new Hono();

// Health & Readiness Endpoint (checks Postgres SELECT 1 + Redis status by default)
apiV1.get('/health', async (c) => {
  const skipDb = c.req.query('db') === '0';
  let dbReady = true;

  if (!skipDb) {
    try {
      await db.$queryRaw`SELECT 1`;
    } catch {
      dbReady = false;
    }
  }

  const redisReady = isRedisReady();
  const healthy = dbReady;

  return c.json(
    {
      success: healthy,
      status: healthy ? 'UP' : 'DEGRADED',
      dbReady,
      redisReady,
      timestamp: new Date().toISOString(),
      env: env.NODE_ENV,
    },
    healthy ? 200 : 503
  );
});

// Mount modular sub-routers
apiV1.route('/auth', authRouter);
apiV1.route('/restaurants', restaurantRouter);
apiV1.route('/menus', menuRouter);
apiV1.route('/sessions', tableRouter);
apiV1.route('/orders', orderRouter);
apiV1.route('/takeaway', takeawayRouter);
apiV1.route('/queue', queueRouter);
apiV1.route('/reservations', reservationRouter);
apiV1.route('/loyalty', loyaltyRouter);
apiV1.route('/complaints', complaintRouter);
apiV1.route('/admin', adminRouter);
apiV1.route('/owner', ownerRouter);
apiV1.route('/billing', billingRouter);
apiV1.route('/payments', paymentRouter);
apiV1.route('/offers', offerRouter);
apiV1.route('/crm', crmRouter);
apiV1.route('/ratings', ratingRouter);
apiV1.route('/inventory', inventoryRouter);
apiV1.route('/hr', hrRouter);

// Serve local fallback uploaded images safely when Cloudflare R2 is not configured
apiV1.get('/uploads/:folder/:file', (c) => {
  const folder = c.req.param('folder') || '';
  const file = c.req.param('file') || '';
  if (!/^[a-zA-Z0-9_-]+$/.test(folder) || !/^[a-zA-Z0-9_.-]+$/.test(file) || file.includes('..')) {
    return c.json({ success: false, message: 'Invalid path' }, 400);
  }
  const fullPath = path.resolve(process.cwd(), 'uploads', folder, file);
  const rootDir = path.resolve(process.cwd(), 'uploads');
  if (!fullPath.startsWith(rootDir) || !fs.existsSync(fullPath)) {
    return c.json({ success: false, message: 'File not found' }, 404);
  }
  const ext = path.extname(file).toLowerCase();
  const mime =
    ext === '.webp'
      ? 'image/webp'
      : ext === '.png'
        ? 'image/png'
        : ext === '.jpg' || ext === '.jpeg'
          ? 'image/jpeg'
          : 'application/octet-stream';
  const data = fs.readFileSync(fullPath);
  c.header('Content-Type', mime);
  c.header('Cache-Control', 'public, max-age=86400');
  return c.body(data);
});

app.route('/api/v1', apiV1);
app.route('/sse', sseRouter);

// Periodic cleanup of abandoned unpaid prepaid draft orders (>30 min old)
if (env.NODE_ENV !== 'test') {
  startInventoryOperationWorker();
  const cleanupTimer = setInterval(() => {
    PaymentService.cleanupAbandonedPrepaidOrders(30).catch(() => {});
    PaymentRefundService.reconcilePending().catch(error =>
      console.warn('[payments] Refund reconciliation failed', error)
    );
  }, 10 * 60 * 1000);
  cleanupTimer.unref?.();
}

// Start Hono Node.js Server
console.log(`Starting Hono API server on port ${env.PORT}...`);
serve({
  fetch: app.fetch,
  port: env.PORT,
});
export default app;
