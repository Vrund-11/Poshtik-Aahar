import { Context, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import { verifyAccessToken, TokenPayload } from '../lib/jwt';
import { db } from '@foodmart/database';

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

// Customer JWTs have no staff role. Check current state on every request:
// revoking refresh sessions alone does not invalidate an existing access token.
export async function isActiveTokenSubject(payload: TokenPayload): Promise<boolean> {
  if (payload.role) return true;
  if (typeof payload.userId !== 'string' || !payload.userId) return false;
  const customer = await db.customer.findUnique({
    where: { id: payload.userId },
    select: { isActive: true },
  });
  return customer?.isActive === true;
}

function decodeAccessToken(token: string): TokenPayload | null {
  try {
    return verifyAccessToken(token);
  } catch {
    return null;
  }
}

export const authMiddleware = (): MiddlewareHandler => {
  return async (c, next) => {
    const token = extractAccessTokenFromContext(c);
    const payload = token ? decodeAccessToken(token) : null;
    if (!payload || !(await isActiveTokenSubject(payload))) {
      return c.json({ success: false, message: 'Unauthorized: Missing, invalid, or inactive token' }, 401);
    }
    c.set('user', payload);
    await next();
  };
};

export const optionalAuthMiddleware = (): MiddlewareHandler => {
  return async (c, next) => {
    const token = extractAccessTokenFromContext(c);
    const payload = token ? decodeAccessToken(token) : null;
    if (payload && await isActiveTokenSubject(payload)) {
      c.set('user', payload);
      c.set('optionalUser', payload);
    } else {
      c.set('optionalUser', null);
    }
    await next();
  };
};
