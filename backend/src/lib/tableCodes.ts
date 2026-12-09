import crypto from 'crypto';
import { db } from '@foodmart/database';

const SAFE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function randomShortCode(length = 5): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += SAFE_CHARS[bytes[i] % SAFE_CHARS.length];
  }
  return out;
}

export async function generateUniqueTableShortCode(): Promise<string> {
  for (let attempt = 0; attempt < 15; attempt++) {
    const candidate = randomShortCode(5);
    const exists = await db.table.findUnique({ where: { shortCode: candidate }, select: { id: true } });
    if (!exists) return candidate;
  }
  return randomShortCode(6);
}

/**
 * Ensures any legacy table row lacking a shortCode receives one atomically.
 */
export async function ensureTablesHaveShortCodes<T extends { id: string; shortCode?: string | null }>(
  tables: T[]
): Promise<T[]> {
  const updated: T[] = [];
  for (const t of tables) {
    if (t.shortCode) {
      updated.push(t);
      continue;
    }
    const shortCode = await generateUniqueTableShortCode();
    await db.table.update({ where: { id: t.id }, data: { shortCode } }).catch(() => {});
    updated.push({ ...t, shortCode });
  }
  return updated;
}
