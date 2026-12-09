import crypto from 'crypto';
import { env } from '../config/env';

export function makeOrderAccessKey(orderId: string): string {
  return crypto
    .createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update(`takeaway:${orderId}`)
    .digest('hex')
    .slice(0, 24);
}

export function verifyOrderAccessKey(orderId: string, provided?: string | null): boolean {
  if (!provided || provided.length !== 24) return false;
  const expected = makeOrderAccessKey(orderId);
  try {
    return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
  } catch {
    return false;
  }
}
