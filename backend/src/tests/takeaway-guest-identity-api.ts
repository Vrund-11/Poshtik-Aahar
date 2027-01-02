import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { takeawayRouter } from '../modules/takeaway/takeaway.controller';

test('guest takeaway contact does not claim an existing customer account', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_takeaway_guest_identity_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });

  const phone = String(randomInt(1000000000, 10000000000));
  const privateEmail = randomUUID() + '@example.invalid';
  const account = await db.customer.create({ data: { name: 'Private Profile', phone, email: privateEmail } });
  const restaurant = await db.restaurant.create({
    data: {
      name: 'Guest identity fixture', allowTakeaway: true, planExpiresAt: new Date(Date.now()+86400000),
      staff: { create: { name: 'Owner', email: randomUUID() + '@example.invalid', role: 'OWNER', passwordHash: 'test' } },
      menus: { create: { categories: { create: { name: 'Food', items: { create: { name: 'Meal', price: 100 } } } } } },
    },
    include: { staff: true, menus: { include: { categories: { include: { items: true } } } } },
  });
  const item = restaurant.menus[0].categories[0].items[0];
  const base = { restaurantId: restaurant.id, items: [{ menuItemId: item.id, quantity: 1 }] };
  const body = { ...base, guestName: 'Visitor', guestPhone: phone, clientIdempotencyKey: randomUUID() };
  const place = (input: unknown, access?: string) => takeawayRouter.request('/', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(access ? { authorization: 'Bearer ' + access } : {}) },
    body: JSON.stringify(input),
  });

  const created = await place(body);
  assert.equal(created.status, 200);
  const createdBody: any = await created.json();
  const id = createdBody.data.id as string;
  const key = createdBody.data.orderAccessKey as string;
  assert.ok(key);
  assert.equal(createdBody.data.customerId, null);
  assert.equal(createdBody.data.customer, null);
  assert.ok(!JSON.stringify(createdBody).includes(privateEmail));
  assert.ok(!JSON.stringify(createdBody).includes(phone));
  const order = await db.order.findUniqueOrThrow({ where: { id }, include: { guestContact: true } });
  assert.equal(order.customerId, null);
  assert.equal(order.guestContact?.phone, phone);
  assert.equal(order.orderedByName, 'Visitor');
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: account.id } })).name, 'Private Profile');
  const tracker = await takeawayRouter.request('/' + id + '?key=' + key);
  assert.equal(tracker.status, 200);
  const trackerBody = await tracker.json();
  assert.ok(!JSON.stringify(trackerBody).includes(phone));
  assert.ok(!JSON.stringify(trackerBody).includes(privateEmail));
  assert.equal((await takeawayRouter.request('/' + id)).status, 401);

  const staff = restaurant.staff[0];
  const staffToken = signAccessToken({ userId: staff.id, email: staff.email, role: 'OWNER', restaurantId: restaurant.id });
  const list = await takeawayRouter.request('/restaurant/' + restaurant.id, { headers: { authorization: 'Bearer ' + staffToken } });
  assert.equal(list.status, 200);
  const rows: any[] = (await list.json() as any).data;
  assert.equal(rows.find(row => row.id === id)?.guestPhone, phone);
  assert.equal((await takeawayRouter.request('/restaurant/' + restaurant.id)).status, 401);
  assert.equal((await place(body)).status, 409);

  // Existing phone-only guest checkout still gets the default display name.
  const phoneOnly = await place({ ...base, guestPhone: String(randomInt(1000000000, 10000000000)), clientIdempotencyKey: randomUUID() });
  assert.equal(phoneOnly.status, 200);
  assert.equal((await phoneOnly.json() as any).data.orderedByName, 'Guest');

  const token = signAccessToken({ userId: account.id, email: privateEmail });
  const ownBody = { ...base, clientIdempotencyKey: randomUUID() };
  const own = await place(ownBody, token);
  assert.equal(own.status, 200);
  const ownData: any = await own.json();
  assert.equal(ownData.data.customerId, account.id);
  const replay = await place(ownBody, token);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json() as any).data.id, ownData.data.id);
  assert.equal((await place({ ...base, guestName: 'A', guestPhone: 'abcdefghij' })).status, 400);

  // Saved carts from older guest clients used groupName and joined options.
  await db.menuItem.update({ where: { id: item.id }, data: { modifiers: JSON.stringify([
    { name: 'Sauce', options: [{ name: 'Mild', price: 5 }, { name: 'Hot', price: 10 }] },
    { name: 'Size', options: [{ name: 'Mild', price: 20 }] },
  ]) } });
  const cart = (selectedModifiers: unknown[]) => ({
    ...base, guestName: 'Visitor', guestPhone: phone, items: [{ menuItemId: item.id, quantity: 1, selectedModifiers }],
    clientIdempotencyKey: randomUUID(),
  });
  const legacy = await place(cart([{ groupName: 'Sauce', name: 'Mild, Hot', price: 0 }]));
  const legacyBody: any = await legacy.json();
  assert.equal(legacy.status, 200, JSON.stringify(legacyBody));
  const legacyData: any = legacyBody.data;
  assert.equal(Number(legacyData.subtotal), 115);
  const saved = await db.order.findUniqueOrThrow({ where: { id: legacyData.id }, include: { items: true } });
  assert.equal(JSON.parse(saved.items[0].selectedModifiers as string).length, 2);
  const beforeInvalid = await db.order.count({ where: { restaurantId: restaurant.id } });
  const invalid = await place(cart([{ group: 'Size', name: 'Hot', price: 0 }]));
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json() as any).message, /modifier/i);
  const ambiguous = await place(cart([{ name: 'Mild', price: 0 }]));
  assert.equal(ambiguous.status, 400);
  assert.equal(await db.order.count({ where: { restaurantId: restaurant.id } }), beforeInvalid);
  await db.menuItem.update({ where: { id: item.id }, data: { modifiers: JSON.stringify([
    { name: 'Sauce', maxSelections: 1, options: [{ name: 'Mild', price: 5 }, { name: 'Hot', price: 10 }] },
  ]) } });
  const overLimit = await place(cart([{ groupName: 'Sauce', name: 'Mild, Hot', price: 0 }]));
  assert.equal(overLimit.status, 400);
  assert.match((await overLimit.json() as any).message, /no more than 1/);
  assert.equal(await db.order.count({ where: { restaurantId: restaurant.id } }), beforeInvalid);
  await db.menuItem.update({ where: { id: item.id }, data: { modifiers: JSON.stringify([
    { name: 'Sauce', required: true, options: [{ name: 'Mild', price: 5 }] },
  ]) } });
  const missing = await place(cart([]));
  assert.equal(missing.status, 400);
  assert.match((await missing.json() as any).message, /at least 1/);
  assert.equal(await db.order.count({ where: { restaurantId: restaurant.id } }), beforeInvalid);
  const valid = await place(cart([{ group: 'Sauce', name: 'Mild', price: 0 }]));
  assert.equal(valid.status, 200);
  const afterValid = await db.order.count({ where: { restaurantId: restaurant.id } });
  await db.menuItem.update({ where: { id: item.id }, data: { modifiers: JSON.stringify([
    { name: 'Sauce', minSelections: -1, options: [{ name: 'Mild', price: 5 }] },
  ]) } });
  const malformed = await place(cart([]));
  assert.equal(malformed.status, 400);
  assert.match((await malformed.json() as any).message, /configuration is invalid/);
  assert.equal(await db.order.count({ where: { restaurantId: restaurant.id } }), afterValid);

  // Mutate only after the controller has read its snapshots and before its transaction.
  await db.menuItem.update({ where: { id: item.id }, data: { modifiers: '[]', price: 100 } });
  const taxDelegate = db.taxConfig as any;
  const originalFind = taxDelegate.findUnique;
  const counts = async () => ({
    orders: await db.order.count({ where: { restaurantId: restaurant.id } }),
    operations: await db.inventoryOperation.count({ where: { restaurantId: restaurant.id } }),
  });
  const stableCounts = await counts();
  async function rejectAfterChange(change: () => Promise<unknown>, message: RegExp) {
    let injected = false;
    taxDelegate.findUnique = async (...args: any[]) => {
      const value = await originalFind.apply(taxDelegate, args);
      if (!injected) { injected = true; await change(); }
      return value;
    };
    try {
      const response = await place({ ...base, guestName: 'Visitor', guestPhone: phone, clientIdempotencyKey: randomUUID() });
      assert.equal(injected, true);
      assert.equal(response.status, 409);
      assert.match((await response.json() as any).message, message);
      assert.deepEqual(await counts(), stableCounts);
    } finally { taxDelegate.findUnique = originalFind; }
  }
  await rejectAfterChange(() => db.menuItem.update({ where: { id: item.id }, data: { price: 125 } }), /Menu changed/);
  await rejectAfterChange(() => db.taxConfig.create({ data: { restaurantId: restaurant.id, gstPercent: 10 } }), /Tax settings changed/);
  await rejectAfterChange(() => db.taxConfig.update({ where: { restaurantId: restaurant.id }, data: { gstPercent: 20 } }), /Tax settings changed/);
  const afterRace = await place({ ...base, guestName: 'Visitor', guestPhone: phone, clientIdempotencyKey: randomUUID() });
  assert.equal(afterRace.status, 200);
  assert.equal(Number((await afterRace.json() as any).data.subtotal), 125);

  let acquired!: () => void;
  let release!: () => void;
  const locked = new Promise<void>(resolve => { acquired = resolve; });
  const proceed = new Promise<void>(resolve => { release = resolve; });
  const writer = db.$transaction(async tx => {
    await tx.menuItem.update({ where: { id: item.id }, data: { price: 150 } });
    acquired();
    await proceed;
  }, { timeout: 15000 });
  await locked;
  try {
    const beforeContention = await counts();
    const blocked = await place({ ...base, guestName: 'Visitor', guestPhone: phone, clientIdempotencyKey: randomUUID() });
    assert.equal(blocked.status, 409);
    assert.match((await blocked.json() as any).message, /Menu is being updated/);
    assert.deepEqual(await counts(), beforeContention);
  } finally { release(); await writer; }
});
