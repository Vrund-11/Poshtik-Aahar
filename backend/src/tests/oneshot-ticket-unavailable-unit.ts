import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('a configured unavailable Redis never falls back for one-shot tickets', async () => {
  process.env.USE_MEMORY_CACHE = 'false';
  process.env.REDIS_URL = 'redis://127.0.0.1:1';
  const { redis } = await import('../config/redis');
  await assert.rejects(() => redis.issueOneShot('test-ticket', 'principal', 60), /unavailable/);
  await assert.rejects(() => redis.consumeOneShot('test-ticket'), /unavailable/);
});
