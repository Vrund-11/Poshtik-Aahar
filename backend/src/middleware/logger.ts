import crypto from 'crypto';
import { MiddlewareHandler } from 'hono';
import { env } from '../config/env';

export const loggerMiddleware = (): MiddlewareHandler => {
  return async (c, next) => {
    const start = Date.now();
    const requestId = c.req.header('x-request-id') || crypto.randomBytes(6).toString('hex');
    c.header('X-Request-Id', requestId);

    await next();

    const durationMs = Date.now() - start;
    const user = (c.get('user' as any) || c.get('optionalUser' as any)) as
      | { userId?: string; restaurantId?: string; role?: string }
      | undefined;

    const entry = {
      ts: new Date().toISOString(),
      level: c.res.status >= 500 ? 'error' : c.res.status >= 400 ? 'warn' : 'info',
      requestId,
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs,
      ...(user?.userId ? { userId: user.userId } : {}),
      ...(user?.restaurantId ? { restaurantId: user.restaurantId } : {}),
      ...(user?.role ? { role: user.role } : {}),
    };

    if (env.NODE_ENV === 'production') {
      console.log(JSON.stringify(entry));
    } else {
      console.log(
        `[${entry.requestId}] ${entry.method} ${entry.path} ${entry.status} (${entry.durationMs}ms)`
      );
    }
  };
};
