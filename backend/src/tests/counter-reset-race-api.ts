import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { serve } from '@hono/node-server';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { ownerRouter } from '../modules/owner/owner.controller';
import { OrderRepository } from '../modules/order/order.repository';

// Run only against a disposable localhost PostgreSQL database with the Foodmart schema.
const enabled = process.env.ALLOW_SEEDED_DB_TESTS === 'true' && process.env.NODE_ENV !== 'production';
test('counter seating and table deactivation cannot produce an inactive billed table', { skip: !enabled }, async t => {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL || '').hostname));
  const server = serve({ fetch: ownerRouter.fetch, hostname: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const unique = randomUUID();
  const restaurant = await db.restaurant.create({
    data: {
      name: 'Counter race ' + unique,
      planExpiresAt: new Date(Date.now() + 86400_000),
      staff: { create: { name: 'Owner', role: 'OWNER', email: unique + '@example.invalid', passwordHash: 'disabled' } },
      branches: { create: { name: 'Main', address: 'Test', floors: { create: { name: 'Main', tables: { create: { number: 1, capacity: 2 } } } } } },
    },
    include: { staff: true, branches: { include: { floors: { include: { tables: true } } } } },
  });
  const table = restaurant.branches[0].floors[0].tables[0];
  t.after(async () => {
    server.close();
    try {
      await db.order.deleteMany({ where: { restaurantId: restaurant.id } });
      await db.tableSession.deleteMany({ where: { tableId: table.id } });
      await db.restaurant.delete({ where: { id: restaurant.id } });
    } finally { await db.$disconnect(); }
  });
  const token = signAccessToken({ userId: restaurant.staff[0].id, restaurantId: restaurant.id, email: restaurant.staff[0].email, role: 'OWNER' }, '2m');
  const url = 'http://127.0.0.1:' + address.port + '/tables/' + table.id;
  const seat = () => OrderRepository.createCounterDineInWithNewSession({
    tableId: table.id, restaurantId: restaurant.id, subtotal: 100, taxAmount: 0,
    cgstAmount: 0, sgstAmount: 0, totalAmount: 100, itemsData: [],
  });
  const [deactivation, seating] = await Promise.allSettled([
    fetch(url, { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } }), seat(),
  ]);
  assert.equal(deactivation.status, 'fulfilled');
  const response = deactivation.value;
  await response.arrayBuffer();
  const finalTable = await db.table.findUniqueOrThrow({ where: { id: table.id }, include: { sessions: { include: { orders: true } } } });
  const orders = finalTable.sessions.flatMap(session => session.orders);
  assert.ok(finalTable.isActive || orders.length === 0);
  if (seating.status === 'fulfilled') {
    assert.equal(orders.length, 1);
    assert.equal(response.status, 409);
  } else {
    assert.equal(response.status, 200);
    assert.match(String(seating.reason), /inactive|active session/i);
  }
  if (!finalTable.isActive) await assert.rejects(seat(), /inactive/i);
});
