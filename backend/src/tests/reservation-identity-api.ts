import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomInt } from 'node:crypto';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { reservationRouter } from '../modules/reservation/reservation.controller';

test('reservation contacts cannot impersonate an existing customer account', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_reservation_identity_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const phone = String(randomInt(1000000000, 10000000000));
  const customer = await db.customer.create({ data: {
    name: 'Private Account', phone, email: randomUUID() + '@example.invalid',
  } });
  const restaurant = await db.restaurant.create({ data: {
    name: 'Restaurant', allowReservations: true, planExpiresAt: new Date(Date.now()+86400000),
    branches: { create: { name: 'Main', address: 'Address' } },
    staff: { create: { name: 'Owner', email: randomUUID() + '@example.invalid', role: 'OWNER', passwordHash: 'test' } },
  }, include: { branches: true, staff: true } });
  const body = {
    branchId: restaurant.branches[0].id, partySize: 2,
    date: new Date(Date.now()+7*86400000).toISOString().slice(0,10), timeSlot: '19:00',
    guestName: 'Visitor', guestPhone: phone,
  };
  const send = (data: unknown, token?: string) => reservationRouter.request('/', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(data),
  });

  const guest = await send(body);
  assert.equal(guest.status, 200);
  const guestData: any = await guest.json();
  assert.equal(guestData.data.customerId, null);
  assert.equal(guestData.data.customer, null);
  assert.equal(guestData.data.guestName, 'Visitor');
  assert.equal(guestData.data.guestPhone, phone);
  assert.ok(!JSON.stringify(guestData).includes(customer.email!));
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: customer.id } })).name, 'Private Account');
  assert.equal(await db.customer.count({ where: { phone } }), 1);

  const token = signAccessToken({ userId: customer.id, email: customer.email! });
  const mineBefore = await reservationRouter.request('/customer/my', { headers: { authorization: 'Bearer ' + token } });
  assert.equal(mineBefore.status, 200);
  assert.deepEqual((await mineBefore.json() as any).data, []);
  const own = await send({ branchId: body.branchId, partySize: 2, date: body.date, timeSlot: body.timeSlot }, token);
  assert.equal(own.status, 200);
  const ownData: any = await own.json();
  assert.equal(ownData.data.customerId, customer.id);
  const mineAfter = await reservationRouter.request('/customer/my', { headers: { authorization: 'Bearer ' + token } });
  assert.deepEqual((await mineAfter.json() as any).data.map((r: any) => r.id), [ownData.data.id]);

  const owner = restaurant.staff[0];
  const staffToken = signAccessToken({ userId: owner.id, email: owner.email, role: 'OWNER', restaurantId: restaurant.id });
  const manager = await reservationRouter.request('/' + body.branchId, { headers: { authorization: 'Bearer ' + staffToken } });
  assert.equal(manager.status, 200);
  const rows: any[] = (await manager.json() as any).data;
  const visible = rows.find(r => r.id === guestData.data.id);
  assert.equal(visible.guestName, 'Visitor');
  assert.equal(visible.guestPhone, phone);
  assert.equal(visible.customer, null);
  const staffWithoutContact = await send({ branchId: body.branchId, partySize: 2, date: body.date, timeSlot: body.timeSlot }, staffToken);
  assert.equal(staffWithoutContact.status, 400);
  const badPhone = await send({ ...body, guestPhone: 'abcdefghij' });
  assert.equal(badPhone.status, 400);
});
