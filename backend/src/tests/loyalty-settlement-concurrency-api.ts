import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { TableService } from '../modules/table/table.service';
import { TableRepository } from '../modules/table/table.repository';

// Run only in an empty disposable local database, dropped after execution.
test('settlement cannot spend one wallet twice after concurrent pricing', { timeout: 15000 }, async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_loyalty_settlement_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const restaurant = await db.restaurant.create({
    data: { name: 'Loyalty concurrency', planExpiresAt: new Date(Date.now() + 86400000),
      staff: { create: { name: 'Owner', role: 'OWNER', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' } },
      branches: { create: { name: 'Main', address: 'Test', floors: { create: {
        name: 'Floor', tables: { create: [{ number: 1, capacity: 2, status: 'SEATED' }, { number: 2, capacity: 2, status: 'SEATED' }] },
      } } } },
    },
    include: { staff: true, branches: { include: { floors: { include: { tables: true } } } } },
  });
  await db.loyaltyConfig.create({ data: { restaurantId: restaurant.id, isActive: true, pointsPerHundred: 0 } });
  const customer = await db.customer.create({ data: { name: 'Diner', phone: randomUUID() } });
  const account = await db.loyaltyAccount.create({ data: { customerId: customer.id, totalPoints: 100 } });
  const tables = restaurant.branches[0].floors[0].tables;
  const sessions = await Promise.all(tables.map(table => db.tableSession.create({
    data: { tableId: table.id, customerId: customer.id, status: 'ACTIVE', verifyCode: '00' },
  })));
  for (const session of sessions) {
    await db.order.create({ data: { restaurantId: restaurant.id, sessionId: session.id,
      customerId: customer.id, type: 'DINE_IN', subtotal: 500, totalAmount: 500 } });
  }

  // Hold both requests immediately before their final settlement transaction.
  // This forces both to evaluate against the same initial wallet balance.
  const original = TableRepository.closeSessionTransaction;
  let arrivals = 0;
  let release!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  (TableRepository as any).closeSessionTransaction = async (params: any) => {
    arrivals++;
    if (arrivals === 2) release();
    await barrier;
    return original.call(TableRepository, params);
  };
  try {
    const keys = sessions.map(() => randomUUID());
    const attempts = await Promise.allSettled(sessions.map((session, index) =>
      TableService.confirmPayment(session.id, restaurant.staff[0].id,
        { clientIdempotencyKey: keys[index], redeemPoints: 80 }, 'OWNER')
    ));
    const settled = await db.tableSession.findMany({ where: { id: { in: sessions.map(s => s.id) } } });
    const closed = settled.filter(s => s.status === 'CLOSED');
    assert.equal(closed.length, 1, 'only one settlement may spend the available points');
    assert.equal(attempts.filter(a => a.status === 'fulfilled').length, 1);
    assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { id: account.id } })).totalPoints), 20);
    assert.equal(await db.sessionPayment.count({ where: { sessionId: { in: sessions.map(s => s.id) } } }), 1);

    const winner = sessions.findIndex(s => s.id === closed[0].id);
    await TableService.confirmPayment(sessions[winner].id, restaurant.staff[0].id,
      { clientIdempotencyKey: keys[winner], redeemPoints: 80 }, 'OWNER');
    assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { id: account.id } })).totalPoints), 20,
      'an idempotent settlement replay must not debit twice');

    // Deactivate after pricing but before the final transaction.
    let reached!: () => void;
    let continueClose!: () => void;
    const arrived = new Promise<void>(resolve => { reached = resolve; });
    const resume = new Promise<void>(resolve => { continueClose = resolve; });
    (TableRepository as any).closeSessionTransaction = async (params: any) => {
      reached();
      await resume;
      return original.call(TableRepository, params);
    };
    const other = sessions.find(s => s.id !== closed[0].id)!;
    const pending = TableService.confirmPayment(other.id, restaurant.staff[0].id,
      { clientIdempotencyKey: randomUUID(), redeemPoints: 10 }, 'OWNER');
    await arrived;
    await db.customer.update({ where: { id: customer.id }, data: { isActive: false } });
    continueClose();
    await assert.rejects(pending);
    assert.notEqual((await db.tableSession.findUniqueOrThrow({ where: { id: other.id } })).status, 'CLOSED');
    assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { id: account.id } })).totalPoints), 20);
    assert.equal(await db.sessionPayment.count({ where: { sessionId: other.id } }), 0);
  } finally {
    (TableRepository as any).closeSessionTransaction = original;
  }
});

test('the same reward code cannot discount two concurrently settled tables', { timeout: 15000 }, async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_loyalty_settlement_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const restaurant = await db.restaurant.create({
    data: { name: 'Reward concurrency', planExpiresAt: new Date(Date.now() + 86400000),
      staff: { create: { name: 'Owner', role: 'OWNER', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' } },
      branches: { create: { name: 'Main', address: 'Test', floors: { create: {
        name: 'Floor', tables: { create: [{ number: 1, capacity: 2, status: 'SEATED' }, { number: 2, capacity: 2, status: 'SEATED' }] },
      } } } },
    },
    include: { staff: true, branches: { include: { floors: { include: { tables: true } } } } },
  });
  const customer = await db.customer.create({ data: { name: 'Diner', phone: randomUUID() } });
  const reward = await db.rewardCode.create({ data: {
    code: 'TEST-' + randomUUID().toUpperCase(), restaurantId: restaurant.id, customerId: customer.id,
    sourceType: 'TEST', title: 'Reward', rewardType: 'FIXED', rewardValue: 50,
  } });
  const tables = restaurant.branches[0].floors[0].tables;
  const sessions = await Promise.all(tables.map(table => db.tableSession.create({
    data: { tableId: table.id, customerId: customer.id, status: 'ACTIVE', verifyCode: '00' },
  })));
  for (const session of sessions) await db.order.create({ data: {
    restaurantId: restaurant.id, sessionId: session.id, customerId: customer.id,
    type: 'DINE_IN', subtotal: 500, totalAmount: 500,
  } });

  const original = TableRepository.closeSessionTransaction;
  let arrivals = 0;
  let release!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  (TableRepository as any).closeSessionTransaction = async (params: any) => {
    if (++arrivals === 2) release();
    await barrier;
    return original.call(TableRepository, params);
  };
  try {
    const attempts = await Promise.allSettled(sessions.map(session =>
      TableService.confirmPayment(session.id, restaurant.staff[0].id,
        { clientIdempotencyKey: randomUUID(), rewardCode: reward.code }, 'OWNER')
    ));
    assert.equal(attempts.filter(a => a.status === 'fulfilled').length, 1);
    assert.equal(await db.tableSession.count({ where: { id: { in: sessions.map(s => s.id) }, status: 'CLOSED' } }), 1);
    assert.equal((await db.rewardCode.findUniqueOrThrow({ where: { id: reward.id } })).status, 'REDEEMED');
    assert.equal(await db.sessionPayment.count({ where: { sessionId: { in: sessions.map(s => s.id) } } }), 1);
  } finally {
    (TableRepository as any).closeSessionTransaction = original;
  }
});

test('disabled loyalty, discount cap and ledger failures cannot produce partial settlement', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_loyalty_settlement_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const restaurant = await db.restaurant.create({
    data: { name: 'Loyalty rollback', planExpiresAt: new Date(Date.now() + 86400000),
      staff: { create: { name: 'Owner', role: 'OWNER', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' } },
      branches: { create: { name: 'Main', address: 'Test', floors: { create: {
        name: 'Floor', tables: { create: { number: 1, capacity: 2, status: 'SEATED' } },
      } } } },
    },
    include: { staff: true, branches: { include: { floors: { include: { tables: true } } } } },
  });
  const customer = await db.customer.create({ data: { name: 'Diner', phone: randomUUID() } });
  const account = await db.loyaltyAccount.create({ data: { customerId: customer.id, totalPoints: 100 } });
  const config = await db.loyaltyConfig.create({ data: { restaurantId: restaurant.id, isActive: false, pointsPerHundred: 0 } });
  const table = restaurant.branches[0].floors[0].tables[0];
  const session = await db.tableSession.create({ data: { tableId: table.id, customerId: customer.id, status: 'ACTIVE', verifyCode: '00' } });
  await db.order.create({ data: { restaurantId: restaurant.id, sessionId: session.id,
    customerId: customer.id, type: 'DINE_IN', subtotal: 500, totalAmount: 500 } });
  const settle = (data: { redeemPoints?: number; rewardCode?: string }) =>
    TableService.confirmPayment(session.id, restaurant.staff[0].id, { clientIdempotencyKey: randomUUID(), ...data }, 'OWNER');

  await assert.rejects(settle({ redeemPoints: 80 }));
  assert.equal((await db.tableSession.findUniqueOrThrow({ where: { id: session.id } })).status, 'ACTIVE');
  assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { id: account.id } })).totalPoints), 100);

  await db.loyaltyConfig.update({ where: { id: config.id }, data: { isActive: true } });
  const reward = await db.rewardCode.create({ data: { code: 'CAP-' + randomUUID().toUpperCase(),
    restaurantId: restaurant.id, customerId: customer.id, sourceType: 'TEST', title: 'Large reward',
    rewardType: 'FIXED', rewardValue: 250 } });
  await assert.rejects(settle({ redeemPoints: 80, rewardCode: reward.code }), /discount limit/i);
  assert.equal((await db.rewardCode.findUniqueOrThrow({ where: { id: reward.id } })).status, 'ACTIVE');
  assert.equal(await db.sessionPayment.count({ where: { sessionId: session.id } }), 0);

  // Reject an actual loyalty ledger write after the settlement transaction has
  // already staged invoice/payment/wallet changes; the whole transaction must roll back.
  await db.rewardCode.update({ where: { id: reward.id }, data: { status: 'EXPIRED' } });
  await db.$executeRawUnsafe("CREATE FUNCTION foodmart_test_fail_loyalty() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''injected ledger failure''; END'");
  await db.$executeRawUnsafe('CREATE TRIGGER foodmart_test_fail_loyalty BEFORE INSERT ON "LoyaltyTransaction" FOR EACH ROW EXECUTE FUNCTION foodmart_test_fail_loyalty()');
  const before = await db.restaurant.findUniqueOrThrow({ where: { id: restaurant.id } });
  try {
    await assert.rejects(settle({ redeemPoints: 80 }));
    assert.equal((await db.tableSession.findUniqueOrThrow({ where: { id: session.id } })).status, 'ACTIVE');
    assert.equal((await db.table.findUniqueOrThrow({ where: { id: table.id } })).status, 'SEATED');
    assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { id: account.id } })).totalPoints), 100);
    assert.equal(await db.sessionPayment.count({ where: { sessionId: session.id } }), 0);
    assert.equal(await db.billPayment.count({ where: { sessionId: session.id } }), 0);
    assert.equal((await db.restaurant.findUniqueOrThrow({ where: { id: restaurant.id } })).invoiceSeq, before.invoiceSeq);
  } finally {
    await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS foodmart_test_fail_loyalty ON "LoyaltyTransaction"');
    await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS foodmart_test_fail_loyalty()');
  }
});
