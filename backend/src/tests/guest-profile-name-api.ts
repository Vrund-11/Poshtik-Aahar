import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { db } from '@foodmart/database';
import { OrderRepository } from '../modules/order/order.repository';
import { TableRepository } from '../modules/table/table.repository';

test('guest phone lookup does not overwrite or return an existing account profile', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_guest_profile_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const phone = String(randomInt(1000000000, 10000000000));
  const customer = await db.customer.create({ data: {
    name: 'Private Account Name', phone, email: phone + '@example.invalid',
  } });
  for (const lookup of [OrderRepository.upsertGuestCustomer, TableRepository.upsertGuestCustomer]) {
    const result = await lookup('Provided Guest Name', phone);
    assert.deepEqual(result, { id: customer.id, phone, name: 'Provided Guest Name' });
    const stored = await db.customer.findUniqueOrThrow({ where: { id: customer.id } });
    assert.equal(stored.name, 'Private Account Name');
    assert.equal(stored.email, phone + '@example.invalid');
  }

  const newPhone = String(randomInt(1000000000, 10000000000));
  const created = await OrderRepository.upsertGuestCustomer('New Guest', newPhone);
  assert.equal(created.name, 'New Guest');
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: created.id } })).name, 'New Guest');
});
