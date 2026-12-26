import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { TableService } from '../modules/table/table.service';

test('settlement replay requires authorization and the matching session', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_settlement_replay_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  async function fixture(name: string) {
    const restaurant = await db.restaurant.create({
      data: {
        name, planExpiresAt: new Date(Date.now() + 86400000),
        staff: { create: { name: 'Owner', role: 'OWNER', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' } },
        branches: { create: { name: 'Main', address: 'Test', floors: { create: {
          name: 'Floor', tables: { create: { number: 1, capacity: 2 } },
        } } } },
      },
      include: { staff: true, branches: { include: { floors: { include: { tables: true } } } } },
    });
    const table = restaurant.branches[0].floors[0].tables[0];
    const session = await db.tableSession.create({ data: {
      tableId: table.id, verifyCode: '00', status: 'CLOSED',
      invoiceNumber: 'INV-' + randomUUID(), billToken: randomUUID(),
      grandTotal: 125, guestName: 'Private guest', guestPhone: '9999999999',
      clientIdempotencyKey: randomUUID(),
    } });
    return { restaurant, session, owner: restaurant.staff[0] };
  }

  const a = await fixture('A');
  const b = await fixture('B');
  const key = a.session.clientIdempotencyKey!;
  const result = await TableService.confirmPayment(a.session.id, a.owner.id, { clientIdempotencyKey: key }, 'OWNER');
  assert.equal(result.sessionId, a.session.id);
  assert.equal(result.invoiceNumber, a.session.invoiceNumber);
  await assert.rejects(
    TableService.confirmPayment(a.session.id, b.owner.id, { clientIdempotencyKey: key }, 'OWNER'),
    /Forbidden/
  );
  await assert.rejects(
    TableService.confirmPayment(b.session.id, b.owner.id, { clientIdempotencyKey: key }, 'OWNER'),
    /Settlement key already used/
  );
  await db.staff.update({ where: { id: a.owner.id }, data: { isActive: false } });
  await assert.rejects(
    TableService.confirmPayment(a.session.id, a.owner.id, { clientIdempotencyKey: key }, 'OWNER'),
    /Forbidden/
  );
});
