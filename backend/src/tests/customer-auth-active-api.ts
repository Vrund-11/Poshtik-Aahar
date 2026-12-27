import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { authMiddleware, optionalAuthMiddleware } from '../middleware/auth';
import { loyaltyRouter } from '../modules/loyalty/loyalty.controller';
import { sseRouter } from '../modules/sse/sse.controller';
import { redis } from '../config/redis';

test('deactivated customer tokens cannot authenticate required or optional routes', async () => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_customer_auth_active_ci');
  assert.equal(process.env.NODE_ENV, 'test');

  const id = randomUUID();
  const customer = await db.customer.create({
    data: { name: 'Diner', phone: id, email: id + '@example.invalid' },
  });
  const token = signAccessToken({ userId: customer.id, email: customer.email! });
  const missing = signAccessToken({ userId: randomUUID(), email: 'missing@example.invalid' });
  const staffId = randomUUID();
  const staff = signAccessToken({ userId: staffId, email: 'staff@example.invalid', role: 'OWNER' });

  const restaurant = await db.restaurant.create({
    data: { name: 'Test', planExpiresAt: new Date(Date.now() + 86400000), branches: { create: {
      name: 'Main', address: 'Test', floors: { create: { name: 'Floor', tables: { create: { number: 1, capacity: 2 } } } },
    } } },
    include: { branches: { include: { floors: { include: { tables: true } } } } },
  });
  const guestToken = randomUUID();
  const session = await db.tableSession.create({ data: {
    tableId: restaurant.branches[0].floors[0].tables[0].id,
    customerId: customer.id, verifyCode: '00', status: 'ACTIVE', guestToken,
  } });
  // A pre-issued ticket must be rechecked when it is consumed.
  const ticket = randomUUID();
  await redis.issueOneShot('sse_ticket:' + ticket, JSON.stringify({ userId: customer.id, email: customer.email }), 60);

  const app = new Hono();
  app.route('/loyalty', loyaltyRouter);
  app.route('/sse', sseRouter);
  app.get('/required', authMiddleware(), (c) => c.json({ id: c.get('user').userId }));
  app.get('/optional', optionalAuthMiddleware(), (c) =>
    c.json({ id: c.get('optionalUser')?.userId ?? null, user: c.get('user')?.userId ?? null }),
  );
  const request = (path: string, access?: string, method = 'GET') =>
    app.request(path, { method, headers: access ? { authorization: 'Bearer ' + access } : {} });
  const optionalId = async (access?: string) => {
    const response = await request('/optional', access);
    assert.equal(response.status, 200);
    return response.json() as Promise<{ id: string | null; user: string | null }>;
  };

  try {
    assert.equal((await request('/required')).status, 401);
    assert.equal((await request('/required', 'bad-token')).status, 401);
    assert.equal((await request('/required', missing)).status, 401);
    assert.equal((await request('/required', staff)).status, 200);
    assert.equal((await request('/required', token)).status, 200);
    assert.equal((await request('/loyalty/balance', token)).status, 200);
    assert.deepEqual(await optionalId(token), { id: customer.id, user: customer.id });
    assert.deepEqual(await optionalId(staff), { id: staffId, user: staffId });
    assert.deepEqual(await optionalId(), { id: null, user: null });
    assert.deepEqual(await optionalId('bad-token'), { id: null, user: null });
    assert.deepEqual(await optionalId(missing), { id: null, user: null });

    // A database outage must not turn a customer token into anonymous access.
    const originalFindUnique = db.customer.findUnique;
    try {
      (db.customer as any).findUnique = async () => { throw new Error('simulated customer lookup failure'); };
      assert.equal((await request('/required', token)).status, 500);
      assert.equal((await request('/optional', token)).status, 500);
    } finally {
      (db.customer as any).findUnique = originalFindUnique;
    }

    // Use the real self-service route so this token predates deactivation.
    assert.equal((await request('/loyalty/me', token, 'DELETE')).status, 200);
    assert.equal((await request('/required', token)).status, 401);
    assert.equal((await request('/loyalty/balance', token)).status, 401);
    assert.equal((await request('/sse/table/' + session.id, token)).status, 403);
    assert.equal((await request('/sse/table/' + session.id + '?ticket=' + ticket)).status, 403);
    // The independent guest credential remains valid; close the stream immediately.
    const guestResponse = await request('/sse/table/' + session.id + '?guestToken=' + guestToken);
    assert.equal(guestResponse.status, 200);
    assert.ok((guestResponse.headers.get('content-type') || '').includes('text/event-stream'));
    const reader = guestResponse.body!.getReader();
    const firstEvent = await reader.read();
    assert.match(new TextDecoder().decode(firstEvent.value), /CONNECTED/);
    // Let the stream install its abort listener before closing it.
    await new Promise<void>((resolve) => setImmediate(resolve));
    await reader.cancel();
    assert.deepEqual(await optionalId(token), { id: null, user: null });
    assert.equal((await request('/required', staff)).status, 200);
  } finally {
    await db.$disconnect();
  }
});
