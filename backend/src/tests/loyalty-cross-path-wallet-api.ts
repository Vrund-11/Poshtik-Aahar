import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { TableService } from '../modules/table/table.service';
import { takeawayRouter } from '../modules/takeaway/takeaway.controller';

// Known failing regression: do not add to release CI until cross-path reservations are implemented.
// Exact disposable database only. The runner must migrate and drop it.
test('one wallet cannot fund both a takeaway and a table settlement', { timeout: 15000 }, async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_cross_path_wallet_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const restaurant = await db.restaurant.create({
    data: {
      name: 'Cross-path wallet', allowTakeaway: true, planExpiresAt: new Date(Date.now() + 86400000),
      staff: { create: { name: 'Owner', role: 'OWNER', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' } },
      branches: { create: { name: 'Main', address: 'Test', floors: { create: {
        name: 'Floor', tables: { create: { number: 1, capacity: 2, status: 'SEATED' } },
      } } } },
      menus: { create: { categories: { create: { name: 'Meals', items: { create: { name: 'Meal', price: 500 } } } } } },
    },
    include: { staff: true, branches: { include: { floors: { include: { tables: true } } } },
      menus: { include: { categories: { include: { items: true } } } } },
  });
  const customer = await db.customer.create({ data: { name: 'Diner', phone: '9' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0') } });
  const account = await db.loyaltyAccount.create({ data: { customerId: customer.id, totalPoints: 100 } });
  await db.loyaltyConfig.create({ data: { restaurantId: restaurant.id, isActive: true, pointsPerHundred: 0 } });
  const token = signAccessToken({ userId: customer.id, email: '' });
  const staff = restaurant.staff[0];
  const staffToken = signAccessToken({ userId: staff.id, email: staff.email, role: 'OWNER', restaurantId: restaurant.id });
  const item = restaurant.menus[0].categories[0].items[0];
  const session = await db.tableSession.create({ data: {
    tableId: restaurant.branches[0].floors[0].tables[0].id, customerId: customer.id, verifyCode: '00', status: 'ACTIVE',
  } });
  await db.order.create({ data: {
    restaurantId: restaurant.id, customerId: customer.id, sessionId: session.id,
    type: 'DINE_IN', subtotal: 500, totalAmount: 500,
  } });

  // Price and create a takeaway first; the old implementation did not reserve points.
  const placed = await takeawayRouter.request('/', {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ restaurantId: restaurant.id, items: [{ menuItemId: item.id, quantity: 1 }],
      redeemPoints: 80, clientIdempotencyKey: randomUUID() }),
  });
  assert.ok(placed.status === 200 || placed.status === 201,
    'an eligible customer should be able to place a takeaway with sufficient points');
  const payload: any = await placed.json();
  const takeawayId = payload.data.id as string;
  assert.equal(Number((await db.order.findUniqueOrThrow({ where: { id: takeawayId } })).loyaltyPointsUsed), 80);

  // Spend the same initial balance on the table, then try to collect the takeaway.
  await TableService.confirmPayment(session.id, staff.id, { clientIdempotencyKey: randomUUID(), redeemPoints: 80 }, 'OWNER')
    .catch(() => undefined);
  await db.order.update({ where: { id: takeawayId }, data: { status: 'READY' } });
  const paid = await takeawayRouter.request('/' + takeawayId + '/paid', {
    method: 'PATCH', headers: { authorization: 'Bearer ' + staffToken, 'content-type': 'application/json' },
    body: JSON.stringify({ method: 'CASH' }),
  });

  const wallet = Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { id: account.id } })).totalPoints);
  const table = await db.tableSession.findUniqueOrThrow({ where: { id: session.id } });
  const take = await db.order.findUniqueOrThrow({ where: { id: takeawayId } });
  const totalSpent = (table.status === 'CLOSED' ? Number(table.loyaltyPointsUsed) : 0)
    + (take.paymentStatus === 'CONFIRMED' ? Number(take.loyaltyPointsUsed) : 0);
  assert.ok(table.status === 'CLOSED' || take.paymentStatus === 'CONFIRMED', 'one eligible discounted order should complete');
  assert.ok(wallet >= 0, 'wallet must never become negative');
  assert.ok(totalSpent <= 100, 'confirmed discounted bills must not spend more points than available');
  if (paid.status >= 400) assert.notEqual(take.paymentStatus, 'CONFIRMED');
});
