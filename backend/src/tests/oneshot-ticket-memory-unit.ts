import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

test('memory one-shot tickets are consumed exactly once and expire', async () => {
  process.env.USE_MEMORY_CACHE = 'true';
  const { redis } = await import('../config/redis');
  const key = 'test-ticket:' + randomUUID();
  await redis.issueOneShot(key, 'principal', 60);
  const results = await Promise.all(Array.from({ length: 50 }, () => redis.consumeOneShot(key)));
  assert.equal(results.filter((value) => value === 'principal').length, 1);
  assert.equal(results.filter((value) => value === null).length, 49);
  assert.equal(await redis.consumeOneShot(key), null);
  await assert.rejects(() => redis.issueOneShot(key, 'principal', 0));

  const expired = key + ':expired';
  await redis.issueOneShot(expired, 'principal', 1);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  assert.equal(await redis.consumeOneShot(expired), null);
});
