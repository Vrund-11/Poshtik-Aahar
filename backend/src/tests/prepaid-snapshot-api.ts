import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { OrderRepository } from '../modules/order/order.repository';
import { PaymentService } from '../modules/payment/payment.service';

test('prepaid checkout rejects stale menu and tax before creating payment attempts', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_prepaid_snapshot_ci');
  assert.equal(process.env.NODE_ENV, 'development');
  assert.equal(process.env.ALLOW_MOCK_PAYMENTS, 'true');
  t.after(async () => { await db.$disconnect(); });
  const restaurant = await db.restaurant.create({ data: {
    name: 'Prepaid snapshot', allowTakeaway: true, allowDineIn: true,
    planExpiresAt: new Date(Date.now() + 86400000),
    branches: { create: { name: 'Main', address: 'Test', floors: { create: {
      name: 'Floor', tables: { create: { number: 1, capacity: 2, status: 'SEATED' } },
    } } } },
    menus: { create: { categories: { create: { name: 'Food', items: { create: { name: 'Dish', price: 100 } } } } } },
  }, include: {
    branches: { include: { floors: { include: { tables: true } } } },
    menus: { include: { categories: { include: { items: true } } } },
  } });
  const item = restaurant.menus[0].categories[0].items[0];
  const table = restaurant.branches[0].floors[0].tables[0];
  const session = await db.tableSession.create({ data: { tableId: table.id, verifyCode: '00', status: 'ACTIVE' } });
  const original = OrderRepository.findTaxConfig;
  let mode: 'menu' | 'insert' | 'update' = 'menu';
  OrderRepository.findTaxConfig = async id => {
    const snapshot = await original.call(OrderRepository, id);
    if (mode === 'menu') await db.menuItem.update({ where: { id: item.id }, data: { price: 150 } });
    else if (mode === 'insert') await db.taxConfig.create({ data: {
      restaurantId: id, gstPercent: 10, cgstPercent: 5, sgstPercent: 5, isActive: true,
    } });
    else await db.taxConfig.update({ where: { restaurantId: id }, data: {
      gstPercent: 20, cgstPercent: 10, sgstPercent: 10,
    } });
    return snapshot;
  };
  const oldFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async (...args: Parameters<typeof fetch>) => { calls++; return oldFetch(...args); }) as typeof fetch;
  try {
    const body = () => ({ restaurantId: restaurant.id, items: [{ menuItemId: item.id, quantity: 1 }],
      guestName: 'Guest', guestPhone: '9876543210', skipAuto: true, clientIdempotencyKey: randomUUID() });
    await assert.rejects(PaymentService.createRazorpayOrder({}, body()), /Menu changed/);
    mode = 'insert';
    await assert.rejects(PaymentService.createRazorpayOrder({}, body()), /Tax settings changed/);
    mode = 'update';
    await assert.rejects(PaymentService.createRazorpayOrder({ guestToken: session.guestToken }, {
      sessionId: session.id, items: [{ menuItemId: item.id, quantity: 1 }], skipAuto: true, clientIdempotencyKey: randomUUID(),
    }), /Tax settings changed/);
    assert.equal(await db.order.count({ where: { restaurantId: restaurant.id } }), 0);
    assert.equal(await db.paymentAttempt.count({ where: { order: { restaurantId: restaurant.id } } }), 0);
    assert.equal(calls, 0);
    OrderRepository.findTaxConfig = original;
    let release!: () => void;
    let acquired!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; });
    const proceed = new Promise<void>(resolve => { release = resolve; });
    const writer = db.$transaction(async tx => {
      await tx.menuItem.update({ where: { id: item.id }, data: { price: 175 } });
      acquired();
      await proceed;
    }, { timeout: 15000 });
    await locked;
    try {
      await assert.rejects(PaymentService.createRazorpayOrder({}, body()), /Menu is being updated/);
      assert.equal(await db.order.count({ where: { restaurantId: restaurant.id } }), 0);
      assert.equal(await db.paymentAttempt.count({ where: { order: { restaurantId: restaurant.id } } }), 0);
    } finally { release(); await writer; }
    const valid = await PaymentService.createRazorpayOrder({}, body());
    const order = await db.order.findUniqueOrThrow({ where: { id: valid.orderId } });
    assert.equal(Number(order.subtotal), 175);
    assert.equal(Number(order.taxAmount), 35);
    assert.ok(valid.razorpayOrderId);
  } finally {
    OrderRepository.findTaxConfig = original;
    globalThis.fetch = oldFetch;
  }
});
