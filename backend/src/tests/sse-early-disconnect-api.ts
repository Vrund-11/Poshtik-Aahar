import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { makeOrderAccessKey } from '../lib/orderAccess';
import { sseRouter } from '../modules/sse/sse.controller';

test('all SSE routes unregister connections when the client disconnects before reading', async () => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_sse_cleanup_ci');
  assert.equal(process.env.NODE_ENV, 'test');

  const restaurant = await db.restaurant.create({
    data: { name: 'SSE test', planExpiresAt: new Date(Date.now() + 86400000),
      branches: { create: { name: 'Main', address: 'Test', floors: { create: {
        name: 'Floor', tables: { create: { number: 1, capacity: 2 } },
      } } } } },
    include: { branches: { include: { floors: { include: { tables: true } } } } },
  });
  const table = restaurant.branches[0].floors[0].tables[0];
  const session = await db.tableSession.create({ data: { tableId: table.id, verifyCode: '00', status: 'ACTIVE' } });
  const order = await db.order.create({ data: { restaurantId: restaurant.id, type: 'TAKEAWAY', subtotal: 10, totalAmount: 10 } });
  const staff = await db.staff.create({ data: {
    restaurantId: restaurant.id, name: 'Staff', email: randomUUID() + '@example.invalid',
    passwordHash: 'test', role: 'OWNER',
  } });
  const staffToken = signAccessToken({ userId: staff.id, email: staff.email, role: 'OWNER', restaurantId: restaurant.id });
  const requests = [
    { path: '/table/' + session.id + '?guestToken=' + session.guestToken, key: 'table:' + session.id },
    { path: '/takeaway/' + order.id + '?key=' + makeOrderAccessKey(order.id), key: 'takeaway:' + order.id },
    { path: '/restaurant/' + restaurant.id, key: 'restaurant:' + restaurant.id, token: staffToken },
  ];

  const originalLog = console.log;
  const messages: string[] = [];
  console.log = (...args: unknown[]) => { messages.push(args.map(String).join(' ')); };
  try {
    for (const item of requests) {
      const response = await sseRouter.request(item.path, {
        headers: item.token ? { authorization: 'Bearer ' + item.token } : {},
      });
      assert.equal(response.status, 200);
      // Cancel immediately without consuming CONNECTED: this used to miss onAbort.
      await response.body!.cancel();
      await new Promise<void>((resolve) => setImmediate(resolve));
      assert.ok(messages.some((line) => line.includes('Added connection for key: ' + item.key)));
      assert.ok(messages.some((line) => line.includes('Removed connection for key: ' + item.key + '. Remaining clients: 0')));
    }
  } finally {
    console.log = originalLog;
    await db.$disconnect();
  }
});
