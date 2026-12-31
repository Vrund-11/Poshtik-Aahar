import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { PaymentService } from '../modules/payment/payment.service';
import { paymentRouter } from '../modules/payment/payment.controller';
import { takeawayRouter } from '../modules/takeaway/takeaway.controller';
import { signAccessToken } from '../lib/jwt';

test('prepaid rewards and retry stay bound to the authenticated customer', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_prepaid_identity_ci');
  assert.equal(process.env.NODE_ENV, 'development');
  assert.equal(process.env.ALLOW_MOCK_PAYMENTS, 'true');
  t.after(async () => { await db.$disconnect(); });

  const phone = () => String(randomInt(1000000000, 10000000000));
  const owner = await db.customer.create({ data: { name: 'Wallet owner', phone: phone(),
    loyaltyAccount: { create: { totalPoints: 100 } } } });
  const contact = await db.customer.create({ data: { name: 'Other customer', phone: phone(),
    loyaltyAccount: { create: { totalPoints: 200 } } } });
  const restaurant = await db.restaurant.create({
    data: { name: 'Identity fixture', planExpiresAt: new Date(Date.now()+86400000),
      staff: { create: { name: 'Owner', email: randomUUID() + '@example.invalid', role: 'OWNER', passwordHash: 'test' } },
      loyaltyConfig: { create: { isActive: true, pointsPerHundred: 0 } },
      branches: { create: { name: 'Main', address: 'Test', floors: { create: {
        name: 'Floor', tables: { create: { number: 1, capacity: 2, status: 'SEATED' } },
      } } } },
      menus: { create: { name: 'Main', categories: { create: { name: 'Food',
        items: { create: { name: 'Dish', price: 500 } },
      } } } },
    },
    include: { staff: true, branches: { include: { floors: { include: { tables: true } } } },
      menus: { include: { categories: { include: { items: true } } } } },
  });
  const item = restaurant.menus[0].categories[0].items[0];
  const table = restaurant.branches[0].floors[0].tables[0];
  const body = { restaurantId: restaurant.id, items: [{ menuItemId: item.id, quantity: 1 }],
    guestPhone: contact.phone, guestName: 'Untrusted name', redeemPoints: 0,
    clientIdempotencyKey: randomUUID() };
  const created = await PaymentService.createRazorpayOrder({ userId: owner.id }, body);
  let saved = await db.order.findUniqueOrThrow({ where: { id: created.orderId } });
  assert.equal(saved.customerId, owner.id);
  assert.equal(Number(saved.loyaltyPointsUsed), 0);
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: contact.id } })).name, 'Other customer');
  const replay = await PaymentService.createRazorpayOrder({ userId: owner.id }, body);
  assert.equal(replay.orderId, created.orderId);
  await PaymentService.confirmPrepaidOrder({ razorpayOrderId: created.razorpayOrderId,
    razorpayPaymentId: 'pay_mock_' + Date.now() });
  assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { customerId: owner.id } })).totalPoints), 100);
  assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { customerId: contact.id } })).totalPoints), 200);

  const session = await db.tableSession.create({ data: { tableId: table.id, customerId: contact.id,
    verifyCode: '00', status: 'ACTIVE' } });
  const sessionOrder = await PaymentService.createRazorpayOrder(
    { userId: owner.id, guestToken: session.guestToken },
    { sessionId: session.id, items: [{ menuItemId: item.id, quantity: 1 }],
      redeemPoints: 0, clientIdempotencyKey: randomUUID() },
  );
  saved = await db.order.findUniqueOrThrow({ where: { id: sessionOrder.orderId } });
  assert.equal(saved.customerId, owner.id);
  assert.equal(Number(saved.loyaltyPointsUsed), 0);
  assert.equal((await db.tableSession.findUniqueOrThrow({ where: { id: session.id } })).customerId, contact.id);

  // A phone number alone never links a guest to an existing customer account.
  const guestBody = { restaurantId: restaurant.id, items: [{ menuItemId: item.id, quantity: 1 }],
    guestPhone: contact.phone, guestName: 'Guest', clientIdempotencyKey: randomUUID() };
  const guestOrder = await PaymentService.createRazorpayOrder({}, guestBody);
  const guest = await db.order.findUniqueOrThrow({
    where: { id: guestOrder.orderId }, include: { customer: true, guestContact: true },
  });
  assert.equal(guest.customerId, null);
  assert.equal(guest.customer, null);
  assert.equal(guest.guestContact?.phone, contact.phone);
  assert.equal(guest.orderedByName, 'Guest');
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: contact.id } })).name, 'Other customer');
  const guestRetry = await PaymentService.createRazorpayOrder({}, guestBody);
  assert.equal(guestRetry.orderId, guestOrder.orderId);
  const confirmation = await PaymentService.confirmPrepaidOrder({
    razorpayOrderId: guestOrder.razorpayOrderId, razorpayPaymentId: 'pay_mock_' + (Date.now() + 100),
  });
  assert.ok(!JSON.stringify(confirmation).includes(contact.phone), 'guest phone must not leak in confirmation');
  assert.ok(guestOrder.orderAccessKey);
  const unauthorized = await takeawayRouter.request('/' + guestOrder.orderId);
  assert.ok(unauthorized.status >= 400);
  const tracking = await takeawayRouter.request('/' + guestOrder.orderId + '?key=' + guestOrder.orderAccessKey);
  assert.equal(tracking.status, 200);
  assert.ok(!JSON.stringify(await tracking.json()).includes(contact.phone), 'guest phone must not leak in tracking');
  const staff = restaurant.staff[0];
  const staffToken = signAccessToken({ userId: staff.id, email: staff.email, role: 'OWNER', restaurantId: restaurant.id });
  const staffList = await takeawayRouter.request('/restaurant/' + restaurant.id, {
    headers: { authorization: 'Bearer ' + staffToken },
  });
  assert.equal(staffList.status, 200);
  const staffRows: any[] = (await staffList.json() as any).data;
  assert.equal(staffRows.find(row => row.id === guestOrder.orderId)?.guestPhone, contact.phone);
  const noStaff = await takeawayRouter.request('/restaurant/' + restaurant.id);
  assert.equal(noStaff.status, 401);
  const anonSession = await PaymentService.createRazorpayOrder(
    { guestToken: session.guestToken },
    { sessionId: session.id, items: [{ menuItemId: item.id, quantity: 1 }],
      guestPhone: contact.phone, guestName: 'Visitor', clientIdempotencyKey: randomUUID() },
  );
  const anonRow = await db.order.findUniqueOrThrow({ where: { id: anonSession.orderId }, include: { guestContact: true } });
  assert.equal(anonRow.customerId, null);
  assert.equal(anonRow.guestContact?.phone, contact.phone);
  assert.equal((await db.tableSession.findUniqueOrThrow({ where: { id: session.id } })).customerId, contact.id);

  // Exercise validation through the public prepaid controller, including old saved carts.
  await db.menuItem.update({ where: { id: item.id }, data: { modifiers: JSON.stringify([
    { name: 'Sauce', options: [{ name: 'Mild', price: 5 }, { name: 'Hot', price: 10 }] },
    { name: 'Size', options: [{ name: 'Mild', price: 20 }] },
  ]) } });
  const checkout = (selectedModifiers: unknown[]) => paymentRouter.request('/razorpay/create-order', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      restaurantId: restaurant.id, guestName: 'Visitor', guestPhone: contact.phone,
      items: [{ menuItemId: item.id, quantity: 1, selectedModifiers }], clientIdempotencyKey: randomUUID(),
    }),
  });
  const response = await checkout([{ groupName: 'Sauce', name: 'Mild, Hot', price: 0 }]);
  const payload: any = await response.json();
  assert.equal(response.status, 200, JSON.stringify(payload));
  const priced = await db.order.findUniqueOrThrow({ where: { id: payload.data.orderId }, include: { items: true } });
  assert.equal(Number(priced.subtotal), 515);
  assert.equal(JSON.parse(priced.items[0].selectedModifiers as string).length, 2);
  const beforeInvalid = await db.order.count({ where: { restaurantId: restaurant.id } });
  const rejected = await checkout([{ group: 'Size', name: 'Hot', price: 0 }]);
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json() as any).message, /modifier/i);
  assert.equal(await db.order.count({ where: { restaurantId: restaurant.id } }), beforeInvalid);

  // A required choice must be enforced before an order or payment attempt exists.
  await db.menuItem.update({ where: { id: item.id }, data: { modifiers: JSON.stringify([
    { name: 'Size', required: true, minSelections: 0, options: [{ name: 'Regular', price: 0 }] },
  ]) } });
  const beforeAttempt = await db.paymentAttempt.count({ where: { order: { restaurantId: restaurant.id } } });
  const missingChoice = await checkout([]);
  assert.equal(missingChoice.status, 400);
  assert.match((await missingChoice.json() as any).message, /select at least/i);
  assert.equal(await db.order.count({ where: { restaurantId: restaurant.id } }), beforeInvalid);
  assert.equal(await db.paymentAttempt.count({ where: { order: { restaurantId: restaurant.id } } }), beforeAttempt);
  const validChoice = await checkout([{ group: 'Size', name: 'Regular', price: 0 }]);
  assert.equal(validChoice.status, 200, JSON.stringify(await validChoice.json()));
});
