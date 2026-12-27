import { Context } from 'hono';
import { env } from '../config/env';
import { RewardEvaluationError } from '../lib/rewardEvaluationError';

export const errorHandler = (err: Error, c: Context) => {
  if (err instanceof RewardEvaluationError) {
    return c.json({ success: false, message: err.message }, 400);
  }
  console.error(`[Error] ${c.req.method} ${c.req.url} - `, err);
  
  c.status(500);
  return c.json({
    success: false,
    message: err.message || 'Internal Server Error',
    error: env.NODE_ENV === 'development' ? err.stack : undefined,
  });
};
