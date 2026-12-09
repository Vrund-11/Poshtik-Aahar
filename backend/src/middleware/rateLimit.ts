import { Context, Next } from 'hono';
import { redis } from '../config/redis';
import { env } from '../config/env';

interface RateLimitOptions {
  keyPrefix: string;
  windowSec: number;
  max: number;
  keyFn?: (c: Context) => string;
}

/**
 * Extract client IP safely. Only trust proxy headers (cf-connecting-ip / x-forwarded-for / x-real-ip)
 * when TRUST_PROXY=true (e.g. behind Caddy / Cloudflare). Otherwise derive socket remoteAddress
 * so callers cannot spoof headers to bypass rate limits.
 */
export function getClientIp(c: Context): string {
  if (env.TRUST_PROXY === 'true') {
    const cf = c.req.header('cf-connecting-ip');
    if (cf) return cf.trim();
    const xff = c.req.header('x-forwarded-for');
    if (xff) return xff.split(',')[0].trim();
    const real = c.req.header('x-real-ip');
    if (real) return real.trim();
  }

  const incoming = (c.env as any)?.incoming;
  const socketAddr = incoming?.socket?.remoteAddress || incoming?.connection?.remoteAddress;
  if (typeof socketAddr === 'string' && socketAddr.length > 0) {
    return socketAddr;
  }
  return 'local';
}

/** Sliding/fixed-window Redis-backed rate limiter with in-memory fallback. */
export function rateLimit(opts: RateLimitOptions) {
  return async (c: Context, next: Next) => {
    if (env.NODE_ENV === 'test' || env.DISABLE_RATE_LIMIT === 'true') {
      return next();
    }

    const identity = opts.keyFn ? opts.keyFn(c) : getClientIp(c);
    const key = `rl:${opts.keyPrefix}:${identity}`;
    const count = await redis.incr(key, opts.windowSec);

    if (count > opts.max) {
      c.header('Retry-After', String(opts.windowSec));
      return c.json(
        {
          success: false,
          message: `Too many requests. Please wait ${opts.windowSec}s and try again.`,
        },
        429
      );
    }

    return next();
  };
}
