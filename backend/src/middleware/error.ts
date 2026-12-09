import { Context } from 'hono';
import { env } from '../config/env';

export const errorHandler = (err: Error, c: Context) => {
  console.error(`[Error] ${c.req.method} ${c.req.url} - `, err);
  
  c.status(500);
  return c.json({
    success: false,
    message: err.message || 'Internal Server Error',
    error: env.NODE_ENV === 'development' ? err.stack : undefined,
  });
};
