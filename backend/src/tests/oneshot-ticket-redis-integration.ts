import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import net from 'node:net';

test('dedicated Redis consumes a one-shot ticket exactly once under concurrency', async () => {
  // Explicit opt-in: this test launches its own ephemeral localhost server.
  assert.equal(process.env.ALLOW_DISPOSABLE_REDIS_TEST, 'true');
  const executable = process.env.FOODMART_TEST_REDIS_SERVER;
  assert.ok(executable, 'Set FOODMART_TEST_REDIS_SERVER to a local redis-server executable');
  const listener = net.createServer();
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const address = listener.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));

  const server = spawn(executable, [
    '--bind', '127.0.0.1', '--port', String(port), '--save', '',
    '--appendonly', 'no', '--dbfilename', 'foodmart-empty-' + randomUUID() + '.rdb',
  ], { stdio: 'ignore' });
  try {
    let ready = false;
    for (let i = 0; i < 50 && !ready; i++) {
      ready = await new Promise<boolean>((resolve) => {
        const socket = net.connect(port, '127.0.0.1');
        socket.once('connect', () => { socket.destroy(); resolve(true); });
        socket.once('error', () => resolve(false));
      });
      if (!ready) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(ready, 'Disposable Redis did not start');
    process.env.USE_MEMORY_CACHE = 'false';
    process.env.REDIS_URL = 'redis://127.0.0.1:' + port;
    const { redis, isRedisReady } = await import('../config/redis');
    for (let i = 0; i < 50 && !isRedisReady(); i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(isRedisReady());
    const key = 'foodmart-test-ticket:' + randomUUID();
    await redis.issueOneShot(key, 'principal', 60);
    const results = await Promise.all(Array.from({ length: 50 }, () => redis.consumeOneShot(key)));
    assert.equal(results.filter((value) => value === 'principal').length, 1);
    assert.equal(results.filter((value) => value === null).length, 49);
    assert.equal(await redis.consumeOneShot(key), null);
  } finally {
    server.kill();
  }
});
