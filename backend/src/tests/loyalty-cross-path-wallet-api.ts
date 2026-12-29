import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { TableService } from '../modules/table/table.service';
import { takeawayRouter } from '../modules/takeaway/takeaway.controller';

// Counter takeaway pickup and table settlement only; prepaid remains outside this test.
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
  const takeawayBody = { restaurantId: restaurant.id, items: [{ menuItemId: item.id, quantity: 1 }],
    redeemPoints: 80, clientIdempotencyKey: randomUUID() };
  const placeTakeaway = (access: string, body: typeof takeawayBody) => takeawayRouter.request('/', {
    method: 'POST', headers: { authorization: 'Bearer ' + access, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const placed = await placeTakeaway(token, takeawayBody);
  assert.ok(placed.status === 200 || placed.status === 201,
    'an eligible customer should be able to place a takeaway with sufficient points');
  const payload: any = await placed.json();
  const takeawayId = payload.data.id as string;
  assert.equal(Number((await db.order.findUniqueOrThrow({ where: { id: takeawayId } })).loyaltyPointsUsed), 80);
  const replay = await placeTakeaway(token, takeawayBody);
  assert.equal(replay.status, 200);
  assert.equal(((await replay.json()) as any).data.id, takeawayId);
  assert.equal(await db.order.count({ where: { clientIdempotencyKey: takeawayBody.clientIdempotencyKey } }), 1);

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
  if (paid.status >= 400) {
    assert.notEqual(take.paymentStatus, 'CONFIRMED');
    assert.equal(await db.payment.count({ where: { orderId: takeawayId, status: 'CONFIRMED' } }), 0);
  }
  const beforeRetry = Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { id: account.id } })).totalPoints);
  await takeawayRouter.request('/' + takeawayId + '/paid', {
    method: 'PATCH', headers: { authorization: 'Bearer ' + staffToken, 'content-type': 'application/json' },
    body: JSON.stringify({ method: 'CASH' }),
  });
  assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { id: account.id } })).totalPoints), beforeRetry);

  // A rejected unpaid takeaway does not debit the wallet and a retry does not
  // apply a second financial transition.
  const rejectCustomer = await db.customer.create({ data: { name: 'Reject diner', phone: randomUUID(),
    loyaltyAccount: { create: { totalPoints: 100 } } } });
  const rejectToken = signAccessToken({ userId: rejectCustomer.id, email: '' });
  const rejectBody = { ...takeawayBody, clientIdempotencyKey: randomUUID() };
  const rejectPlaced = await placeTakeaway(rejectToken, rejectBody);
  assert.ok(rejectPlaced.status === 200 || rejectPlaced.status === 201);
  const rejectId = ((await rejectPlaced.json()) as any).data.id as string;
  const reject = () => takeawayRouter.request('/' + rejectId + '/reject', {
    method: 'PATCH', headers: { authorization: 'Bearer ' + staffToken },
  });
  assert.equal((await reject()).status, 200);
  assert.notEqual((await reject()).status, 200);
  assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { customerId: rejectCustomer.id } })).totalPoints), 100);
  assert.equal(await db.payment.count({ where: { orderId: rejectId, status: 'CONFIRMED' } }), 0);

  // Competing table closes and takeaway pickups must not debit more than the
  // available wallet, regardless of which transaction wins.
  for (let attempt = 0; attempt < 3; attempt++) {
    const racer = await db.customer.create({ data: { name: 'Race diner', phone: randomUUID(),
      loyaltyAccount: { create: { totalPoints: 100 } } } });
    const racerToken = signAccessToken({ userId: racer.id, email: '' });
    const raceOrderResult = await placeTakeaway(racerToken, { ...takeawayBody, clientIdempotencyKey: randomUUID() });
    assert.ok(raceOrderResult.status === 200 || raceOrderResult.status === 201);
    const raceOrderId = ((await raceOrderResult.json()) as any).data.id as string;
    await db.order.update({ where: { id: raceOrderId }, data: { status: 'READY' } });
    const raceTable = await db.table.create({ data: {
      floorId: restaurant.branches[0].floors[0].id, number: 100 + attempt, capacity: 2, status: 'SEATED',
    } });
    const raceSession = await db.tableSession.create({ data: {
      tableId: raceTable.id, customerId: racer.id, verifyCode: '00', status: 'ACTIVE',
    } });
    await db.order.create({ data: {
      restaurantId: restaurant.id, customerId: racer.id, sessionId: raceSession.id,
      type: 'DINE_IN', subtotal: 500, totalAmount: 500,
    } });
    const [tableResult, takeawayResult] = await Promise.allSettled([
      TableService.confirmPayment(raceSession.id, staff.id, { clientIdempotencyKey: randomUUID(), redeemPoints: 80 }, 'OWNER'),
      takeawayRouter.request('/' + raceOrderId + '/paid', {
        method: 'PATCH', headers: { authorization: 'Bearer ' + staffToken, 'content-type': 'application/json' },
        body: JSON.stringify({ method: 'CASH' }),
      }),
    ]);
    const raceWallet = Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { customerId: racer.id } })).totalPoints);
    const closedSession = await db.tableSession.findUniqueOrThrow({ where: { id: raceSession.id } });
    const settledOrder = await db.order.findUniqueOrThrow({ where: { id: raceOrderId } });
    const redeemed = (closedSession.status === 'CLOSED' ? Number(closedSession.loyaltyPointsUsed) : 0)
      + (settledOrder.paymentStatus === 'CONFIRMED' ? Number(settledOrder.loyaltyPointsUsed) : 0);
    assert.ok(tableResult.status === 'fulfilled' || (takeawayResult.status === 'fulfilled' && takeawayResult.value.status === 200));
    assert.ok(redeemed <= 100, 'competing bills cannot redeem more than the initial wallet');
    assert.ok(raceWallet >= 0, 'competing bills cannot make the wallet negative');
    assert.equal(raceWallet, 100 - redeemed);
  }

  // A ledger write failure must roll back payment, order and wallet together.
  const faultCustomer = await db.customer.create({ data: { name: 'Fault diner', phone: randomUUID(),
    loyaltyAccount: { create: { totalPoints: 100 } } } });
  const faultToken = signAccessToken({ userId: faultCustomer.id, email: '' });
  const faultBody = { ...takeawayBody, clientIdempotencyKey: randomUUID() };
  const faultPlaced = await placeTakeaway(faultToken, faultBody);
  assert.ok(faultPlaced.status === 200 || faultPlaced.status === 201);
  const faultId = ((await faultPlaced.json()) as any).data.id as string;
  await db.order.update({ where: { id: faultId }, data: { status: 'READY' } });
  await db.$executeRawUnsafe(`CREATE FUNCTION "wallet_test_fail_ledger"() RETURNS trigger LANGUAGE plpgsql AS
    'BEGIN RAISE EXCEPTION ''wallet-test-ledger-failure''; END'`);
  await db.$executeRawUnsafe(`CREATE TRIGGER "wallet_test_fail_ledger_trigger"
    BEFORE INSERT ON "LoyaltyTransaction" FOR EACH ROW EXECUTE FUNCTION "wallet_test_fail_ledger"()`);
  try {
    const faultResult = await takeawayRouter.request('/' + faultId + '/paid', {
      method: 'PATCH', headers: { authorization: 'Bearer ' + staffToken, 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'CASH' }),
    });
    assert.ok(faultResult.status >= 400);
    const faultOrder = await db.order.findUniqueOrThrow({ where: { id: faultId } });
    assert.equal(faultOrder.status, 'READY');
    assert.notEqual(faultOrder.paymentStatus, 'CONFIRMED');
    assert.equal(await db.payment.count({ where: { orderId: faultId, status: 'CONFIRMED' } }), 0);
    assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { customerId: faultCustomer.id } })).totalPoints), 100);
  } finally {
    await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "wallet_test_fail_ledger_trigger" ON "LoyaltyTransaction"`);
    await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "wallet_test_fail_ledger"()`);
  }
});
