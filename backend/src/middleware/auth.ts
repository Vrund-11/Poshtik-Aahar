import { Context, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import { verifyAccessToken, TokenPayload } from '../lib/jwt';

declare module 'hono' {
  interface ContextVariableMap {
    user: TokenPayload;
    optionalUser: TokenPayload | null;
  }
}

/**
 * Extract access JWT from Authorization Bearer header first, then from HttpOnly cookies
 * ordered according to the route namespace so admin/staff/customer cookies never collide.
 */
export function extractAccessTokenFromContext(c: Context): string | null {
  const authHeader = c.req.header('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }

  const reqPath = c.req.path || '';
  const isAdminRoute = reqPath.startsWith('/api/v1/admin');
  const isCustomerAuthRoute =
    reqPath.startsWith('/api/v1/auth/customer') ||
    reqPath.startsWith('/api/v1/loyalty/balance') ||
    reqPath.startsWith('/api/v1/loyalty/history') ||
    reqPath.startsWith('/api/v1/loyalty/me');

  const cookieOrder = isAdminRoute
    ? ['admin_token', 'staff_token', 'foodmood_token']
    : isCustomerAuthRoute
      ? ['foodmood_token', 'staff_token', 'admin_token']
      : ['staff_token', 'admin_token', 'foodmood_token'];

  for (const name of cookieOrder) {
    const val = getCookie(c, name);
    if (val) return val;
  }
  return null;
}

export const authMiddleware = (): MiddlewareHandler => {
  return async (c, next) => {
    const token = extractAccessTokenFromContext(c);

    if (!token) {
      c.status(401);
      return c.json({ success: false, message: 'Unauthorized: Missing or invalid token' });
    }

    try {
      const payload = verifyAccessToken(token);
      c.set('user', payload);
      await next();
    } catch {
      c.status(401);
      return c.json({ success: false, message: 'Unauthorized: Token is invalid or expired' });
    }
  };
};

export const optionalAuthMiddleware = (): MiddlewareHandler => {
  return async (c, next) => {
    const token = extractAccessTokenFromContext(c);
    if (token) {
      try {
        const payload = verifyAccessToken(token);
        c.set('user', payload);
        c.set('optionalUser', payload);
      } catch {
        c.set('optionalUser', null);
      }
    } else {
      c.set('optionalUser', null);
    }
    await next();
  };
};
