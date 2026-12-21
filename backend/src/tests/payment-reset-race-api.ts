import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { serve } from '@hono/node-server';
import { db } from '@foodmart/database';
import { isMockPaymentsAllowed } from '../config/env';
import { signAccessToken } from '../lib/jwt';
import { ownerRouter } from '../modules/owner/owner.controller';
import { PaymentService } from '../modules/payment/payment.service';

// Use only a fresh disposable localhost PostgreSQL database with Foodmart schema.
// Set ALLOW_SEEDED_DB_TESTS=true, NODE_ENV=development, ALLOW_MOCK_PAYMENTS=true,
// and DATABASE_URL to the disposable database before running this file with tsx --test.
const enabled = process.env.ALLOW_SEEDED_DB_TESTS === 'true' && process.env.NODE_ENV === 'development';

test('a reset cannot close a table after a pending payment order is inserted', { skip: !enabled }, async t => {
  const host = new URL(process.env.DATABASE_URL || '').hostname;
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(host), 'Use disposable local PostgreSQL');
  assert.equal(isMockPaymentsAllowed(), true, 'Test requires explicit development mock mode');
  const server = serve({ fetch: ownerRouter.fetch, hostname: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const unique = randomUUID();
  const restaurant = await db.restaurant.create({
    data: {
      name: 'Payment race ' + unique,
      planExpiresAt: new Date(Date.now() + 86400_000),
      staff: { create: { name: 'Owner', role: 'OWNER', email: unique + '@example.invalid', passwordHash: 'disabled' } },
      branches: { create: { name: 'Main', address: 'Test', floors: { create: { name: 'Main', tables: { create: { number: 1, capacity: 2, status: 'SEATED' } } } } } },
      menus: { create: { name: 'Main', categories: { create: { name: 'Food', items: { create: { name: 'Test dish', price: 100 } } } } } },
    },
    include: { staff: true, branches: { include: { floors: { include: { tables: true } } } }, menus: { include: { categories: { include: { items: true } } } } },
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
  const item = restaurant.menus[0].categories[0].items[0];
  const session = await db.tableSession.create({ data: { tableId: table.id, verifyCode: '00', status: 'ACTIVE' } });
  const token = signAccessToken({ userId: restaurant.staff[0].id, restaurantId: restaurant.id, email: restaurant.staff[0].email, role: 'OWNER' }, '2m');
  const reset = () => fetch('http://127.0.0.1:' + address.port + '/tables/' + table.id, {
    method: 'PATCH', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'AVAILABLE' }),
  });
  const create = () => PaymentService.createRazorpayOrder({ guestToken: session.guestToken }, {
    sessionId: session.id, items: [{ menuItemId: item.id, quantity: 1 }], clientIdempotencyKey: unique,
  });
  const outcomes = await Promise.allSettled([reset(), create()]);
  const response = outcomes[0].status === 'fulfilled' ? outcomes[0].value : null;
  if (response) await response.arrayBuffer();
  const after = await db.tableSession.findUniqueOrThrow({ where: { id: session.id }, include: { orders: true } });
  assert.ok(!(after.status === 'CLOSED' && after.orders.length > 0), 'closed session cannot retain a pending payment order');
  if (after.orders.length) {
    assert.equal(response?.status, 409);
    assert.equal(after.orders[0].paymentStatus, 'PENDING');
  } else {
    assert.equal(after.status, 'CLOSED');
  }
});
