import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { TableService } from '../modules/table/table.service';
import { TableRepository } from '../modules/table/table.repository';

test('table offer is counted once on close, with rollback for a foreign offer', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_table_offer_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const fixture = async (name: string) => db.restaurant.create({
    data: {
      name, planExpiresAt: new Date(Date.now() + 86400000),
      staff: { create: { name: 'Owner', email: randomUUID() + '@example.invalid', role: 'OWNER', passwordHash: 'disabled' } },
      branches: { create: { name: 'Main', address: 'Test', floors: { create: {
        name: 'Floor', tables: { create: { number: 1, capacity: 2, status: 'SEATED' } },
      } } } },
    },
    include: { staff: true, branches: { include: { floors: { include: { tables: true } } } } },
  });
  const restaurant = await fixture('Local');
  const foreign = await fixture('Foreign');
  const table = restaurant.branches[0].floors[0].tables[0];
  const offer = await db.offer.create({ data: { restaurantId: restaurant.id, title: 'Ten off', discountType: 'FLAT', discountValue: 10 } });
  const foreignOffer = await db.offer.create({ data: { restaurantId: foreign.id, title: 'Foreign', discountType: 'FLAT', discountValue: 10 } });
  const session = await db.tableSession.create({ data: { tableId: table.id, verifyCode: '00', status: 'ACTIVE' } });
  await db.order.create({ data: { restaurantId: restaurant.id, sessionId: session.id, type: 'DINE_IN', subtotal: 100, totalAmount: 100 } });
  const key = randomUUID();
  const attempts = await Promise.allSettled([
    TableService.confirmPayment(session.id, restaurant.staff[0].id, { clientIdempotencyKey: key }, 'OWNER'),
    TableService.confirmPayment(session.id, restaurant.staff[0].id, { clientIdempotencyKey: key }, 'OWNER'),
  ]);
  assert.ok(attempts.some(result => result.status === 'fulfilled'));
  assert.equal((await db.offer.findUniqueOrThrow({ where: { id: offer.id } })).ordersApplied, 1);
  assert.equal(await db.sessionPayment.count({ where: { sessionId: session.id } }), 1);
  assert.equal((await TableService.confirmPayment(session.id, restaurant.staff[0].id, { clientIdempotencyKey: key }, 'OWNER')).sessionId, session.id);
  assert.equal((await db.offer.findUniqueOrThrow({ where: { id: offer.id } })).ordersApplied, 1);

  const rollbackSession = await db.tableSession.create({ data: { tableId: table.id, verifyCode: '01', status: 'ACTIVE' } });
  const before = await db.restaurant.findUniqueOrThrow({ where: { id: restaurant.id } });
  await assert.rejects(TableRepository.closeSessionTransaction({
    sessionId: rollbackSession.id, tableId: table.id, restaurantId: restaurant.id,
    staffId: restaurant.staff[0].id, expectedOrders: [], discountAmount: 0,
    serviceCharge: 0, cgstAmount: 0, sgstAmount: 0, roundOff: 0, grandTotal: 0,
    appliedOfferId: foreignOffer.id, payments: [],
  }), /Offer changed/);
  assert.equal((await db.tableSession.findUniqueOrThrow({ where: { id: rollbackSession.id } })).status, 'ACTIVE');
  assert.equal((await db.restaurant.findUniqueOrThrow({ where: { id: restaurant.id } })).invoiceSeq, before.invoiceSeq);
  assert.equal(await db.sessionPayment.count({ where: { sessionId: rollbackSession.id } }), 0);
  assert.equal((await db.offer.findUniqueOrThrow({ where: { id: foreignOffer.id } })).ordersApplied, 0);
});
