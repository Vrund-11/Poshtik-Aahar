import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { makeOrderAccessKey } from '../lib/orderAccess';
import { publish } from '../lib/sse';
import { sseRouter } from '../modules/sse/sse.controller';

test('active customer streams stop receiving events on deactivation while independent credentials still work', async () => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_sse_revocation_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.USE_MEMORY_CACHE, 'true');

  const restaurant = await db.restaurant.create({
    data: { name: 'Stream test', planExpiresAt: new Date(Date.now() + 86400000),
      branches: { create: { name: 'Main', address: 'Test', floors: { create: {
        name: 'Floor', tables: { create: { number: 1, capacity: 2 } },
      } } } } },
    include: { branches: { include: { floors: { include: { tables: true } } } } },
  });
  const customer = await db.customer.create({ data: { name: 'Diner', phone: randomUUID() } });
  const session = await db.tableSession.create({ data: {
    tableId: restaurant.branches[0].floors[0].tables[0].id,
    customerId: customer.id, verifyCode: '00', status: 'ACTIVE',
  } });
  const order = await db.order.create({ data: {
    restaurantId: restaurant.id, customerId: customer.id, type: 'TAKEAWAY', subtotal: 10, totalAmount: 10,
  } });
  const token = signAccessToken({ userId: customer.id, email: '' });
  const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
  const connect = async (path: string, access?: string) => {
    const response = await sseRouter.request(path, { headers: access ? { Authorization: 'Bearer ' + access } : {} });
    assert.equal(response.status, 200);
    const reader = response.body!.getReader();
    readers.push(reader);
    const first = await reader.read();
    assert.match(new TextDecoder().decode(first.value), /CONNECTED/);
    return reader;
  };
  try {
    const tableCustomer = await connect('/table/' + session.id, token);
    const tableGuest = await connect('/table/' + session.id + '?guestToken=' + session.guestToken);
    const takeCustomer = await connect('/takeaway/' + order.id, token);
    const takeGuest = await connect('/takeaway/' + order.id + '?key=' + makeOrderAccessKey(order.id));
    await db.customer.update({ where: { id: customer.id }, data: { isActive: false } });
    const pending = readers.map((reader) => reader.read());
    publish('table:' + session.id, 'TEST', { value: 'table' });
    publish('takeaway:' + order.id, 'TEST', { value: 'takeaway' });
    const [tc, tg, oc, og] = await Promise.all(pending);
    assert.equal(tc.done, true);
    assert.equal(oc.done, true);
    assert.match(new TextDecoder().decode(tg.value), /table/);
    assert.match(new TextDecoder().decode(og.value), /takeaway/);

    // A subscriber that stops reading is disconnected once its bounded queue fills.
    const stalled = await connect('/table/' + session.id + '?guestToken=' + session.guestToken);
    for (let i = 0; i < 100; i++) publish('table:' + session.id, 'BURST', { i });
    await new Promise<void>((resolve) => setImmediate(resolve));
    let ended = false;
    for (let i = 0; i < 4 && !ended; i++) {
      const result = await Promise.race([
        stalled.read(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('stalled stream did not close')), 2000)),
      ]);
      ended = result.done;
    }
    assert.equal(ended, true);

    // A fresh active customer stream closes rather than delivering on DB failure.
    await db.customer.update({ where: { id: customer.id }, data: { isActive: true } });
    const failReader = await connect('/table/' + session.id, token);
    const original = db.customer.findUnique;
    try {
      (db.customer as any).findUnique = async () => { throw new Error('simulated unavailable database'); };
      const read = failReader.read();
      publish('table:' + session.id, 'SENSITIVE', { value: 'should-not-arrive' });
      assert.equal((await read).done, true);
    } finally {
      (db.customer as any).findUnique = original;
    }
  } finally {
    await Promise.allSettled(readers.map((reader) => reader.cancel()));
    await db.$disconnect();
  }
});
