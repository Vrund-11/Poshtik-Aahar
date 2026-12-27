import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { PaymentService } from '../modules/payment/payment.service';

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
      loyaltyConfig: { create: { isActive: true, pointsPerHundred: 0 } },
      branches: { create: { name: 'Main', address: 'Test', floors: { create: {
        name: 'Floor', tables: { create: { number: 1, capacity: 2, status: 'SEATED' } },
      } } } },
      menus: { create: { name: 'Main', categories: { create: { name: 'Food',
        items: { create: { name: 'Dish', price: 500 } },
      } } } },
    },
    include: { branches: { include: { floors: { include: { tables: true } } } },
      menus: { include: { categories: { include: { items: true } } } } },
  });
  const item = restaurant.menus[0].categories[0].items[0];
  const table = restaurant.branches[0].floors[0].tables[0];
  const body = { restaurantId: restaurant.id, items: [{ menuItemId: item.id, quantity: 1 }],
    guestPhone: contact.phone, guestName: 'Untrusted name', redeemPoints: 20,
    clientIdempotencyKey: randomUUID() };
  const created = await PaymentService.createRazorpayOrder({ userId: owner.id }, body);
  let saved = await db.order.findUniqueOrThrow({ where: { id: created.orderId } });
  assert.equal(saved.customerId, owner.id);
  assert.equal(Number(saved.loyaltyPointsUsed), 20);
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: contact.id } })).name, 'Other customer');
  const replay = await PaymentService.createRazorpayOrder({ userId: owner.id }, body);
  assert.equal(replay.orderId, created.orderId);
  await PaymentService.confirmPrepaidOrder({ razorpayOrderId: created.razorpayOrderId,
    razorpayPaymentId: 'pay_mock_' + Date.now() });
  assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { customerId: owner.id } })).totalPoints), 80);
  assert.equal(Number((await db.loyaltyAccount.findUniqueOrThrow({ where: { customerId: contact.id } })).totalPoints), 200);

  const session = await db.tableSession.create({ data: { tableId: table.id, customerId: contact.id,
    verifyCode: '00', status: 'ACTIVE' } });
  const sessionOrder = await PaymentService.createRazorpayOrder(
    { userId: owner.id, guestToken: session.guestToken },
    { sessionId: session.id, items: [{ menuItemId: item.id, quantity: 1 }],
      redeemPoints: 10, clientIdempotencyKey: randomUUID() },
  );
  saved = await db.order.findUniqueOrThrow({ where: { id: sessionOrder.orderId } });
  assert.equal(saved.customerId, owner.id);
  assert.equal(Number(saved.loyaltyPointsUsed), 10);
  assert.equal((await db.tableSession.findUniqueOrThrow({ where: { id: session.id } })).customerId, contact.id);

  // Anonymous guest contact capture continues to use its own guest profile.
  const guestPhone = phone();
  const guestOrder = await PaymentService.createRazorpayOrder({}, {
    restaurantId: restaurant.id, items: [{ menuItemId: item.id, quantity: 1 }],
    guestPhone, guestName: 'Guest', clientIdempotencyKey: randomUUID(),
  });
  const guest = await db.order.findUniqueOrThrow({ where: { id: guestOrder.orderId }, include: { customer: true } });
  assert.equal(guest.customer?.phone, guestPhone);
  assert.equal(guest.customer?.name, 'Guest');
});
