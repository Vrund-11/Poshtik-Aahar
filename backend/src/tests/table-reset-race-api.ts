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

// Run only against a fresh localhost PostgreSQL database with the Foodmart schema:
// set DATABASE_URL=postgresql://postgres@127.0.0.1:5432/<disposable-db>
// set ALLOW_SEEDED_DB_TESTS=true
// set NODE_ENV=test
// node_modules\\.bin\\tsx.cmd --test backend/src/tests/table-reset-race-api.ts
// The test creates and removes its restaurant fixture; never point it at shared development data.
const enabled = process.env.ALLOW_SEEDED_DB_TESTS === 'true' && process.env.NODE_ENV !== 'production';

test('an occupied table cannot be reset or deactivated during ordering', { skip: !enabled }, async t => {
  const host = new URL(process.env.DATABASE_URL || '').hostname;
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(host), 'Use an isolated local PostgreSQL database');
  const server = serve({ fetch: ownerRouter.fetch, hostname: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const unique = randomUUID();
  const restaurant = await db.restaurant.create({
    data: {
      name: 'Table race ' + unique,
      planExpiresAt: new Date(Date.now() + 86400_000),
      staff: { create: { name: 'Owner', role: 'OWNER', email: unique + '@example.invalid', passwordHash: 'disabled' } },
      branches: { create: { name: 'Main', address: 'Test', floors: { create: { name: 'Main', tables: { create: { number: 1, capacity: 2, status: 'SEATED' } } } } } },
    },
    include: { staff: true, branches: { include: { floors: { include: { tables: true } } } } },
  });
  t.after(async () => {
    server.close();
    try {
      await db.order.deleteMany({ where: { restaurantId: restaurant.id } });
      await db.tableSession.deleteMany({ where: { tableId: restaurant.branches[0].floors[0].tables[0].id } });
      await db.restaurant.delete({ where: { id: restaurant.id } });
    } finally { await db.$disconnect(); }
  });
  const table = restaurant.branches[0].floors[0].tables[0];
  const token = signAccessToken({ userId: restaurant.staff[0].id, restaurantId: restaurant.id, email: restaurant.staff[0].email, role: 'OWNER' }, '2m');
  const session = await db.tableSession.create({ data: { tableId: table.id, verifyCode: '00', status: 'ACTIVE' } });
  const base = 'http://127.0.0.1:' + address.port + '/tables/' + table.id;
  const reset = () => fetch(base, { method: 'PATCH', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'AVAILABLE' }) });
  const place = () => OrderRepository.createOrderTransaction({
    sessionId: session.id, restaurantId: restaurant.id, type: 'DINE_IN', source: 'QR_GUEST',
    status: 'RECEIVED', roundNumber: 1, subtotal: 100, taxAmount: 0, cgstAmount: 0, sgstAmount: 0, totalAmount: 100,
  }, []);
  const outcomes = await Promise.allSettled([reset(), place()]);
  const resetResponse = outcomes[0].status === 'fulfilled' ? outcomes[0].value : null;
  if (resetResponse) await resetResponse.arrayBuffer();
  assert.ok(outcomes[1].status === 'fulfilled' || outcomes[1].status === 'rejected');
  const after = await db.tableSession.findUniqueOrThrow({ where: { id: session.id }, include: { orders: true } });
  assert.ok(!(after.status === 'CLOSED' && after.orders.length > 0), 'reset must not close an unpaid order');
  if (after.orders.length) {
    assert.equal(resetResponse?.status, 409);
    assert.equal((await fetch(base, { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } })).status, 409);
  } else {
    assert.equal(after.status, 'CLOSED');
  }
});