import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { PaymentService } from '../modules/payment/payment.service';
import { tableRouter } from '../modules/table/table.controller';
import { OrderRepository } from '../modules/order/order.repository';
import { drainInventoryOperations } from '../modules/inventory/inventory-operations';
import { getIstDayRange } from '../lib/dateIst';
import { signAccessToken } from '../lib/jwt';
import { takeawayRouter } from '../modules/takeaway/takeaway.controller';

test('simulated prepaid shift recovers stale inventory work and closes once', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_shift_rehearsal_ci');
  assert.equal(process.env.NODE_ENV, 'development');
  assert.equal(process.env.ALLOW_MOCK_PAYMENTS, 'true');
  const r = await db.restaurant.create({ data: {
    name: 'Isolated shift', planExpiresAt: new Date(Date.now() + 86400000),
    staff: { create: { name: 'Owner', role: 'OWNER', email: randomUUID() + '@example.invalid', passwordHash: 'disabled' } },
    branches: { create: { name: 'Main', address: 'Test', floors: { create: { name: 'Main',
      tables: { create: { number: 1, capacity: 2, status: 'SEATED' } } } } } },
    menus: { create: { name: 'Main', categories: { create: { name: 'Food',
      items: { create: { name: 'Idli', price: 100 } } } } } },
  }, include: { staff: true, branches: { include: { floors: { include: { tables: true } } } },
    menus: { include: { categories: { include: { items: true } } } } } });
  t.after(async () => { await db.$disconnect(); });
  const table = r.branches[0].floors[0].tables[0];
  const item = r.menus[0].categories[0].items[0];
  const material = await db.rawMaterial.create({ data: { restaurantId: r.id, name: 'Flour', unit: 'kg', currentStock: 10 } });
  await db.menuItemRecipe.create({ data: { menuItemId: item.id, rawMaterialId: material.id, qtyPerServing: 1 } });
  const session = await db.tableSession.create({ data: { tableId: table.id, verifyCode: '00', status: 'ACTIVE' } });
  const auth = { guestToken: session.guestToken };
  const body = { sessionId: session.id, items: [{ menuItemId: item.id, quantity: 1 }], clientIdempotencyKey: randomUUID() };
  const intent = await PaymentService.createRazorpayOrder(auth, body);
  const replay = await PaymentService.createRazorpayOrder(auth, body);
  assert.equal(intent.orderId, replay.orderId);
  const capture = { razorpayOrderId: intent.razorpayOrderId, razorpayPaymentId: 'pay_mock_' + Date.now() };
  await PaymentService.confirmPrepaidOrder(capture);
  await PaymentService.confirmPrepaidOrder(capture);
  assert.equal(await db.payment.count({ where: { orderId: intent.orderId } }), 1);
  await OrderRepository.updateOrderStatusAndTable(intent.orderId, 'PREPARING', null, null);
  await OrderRepository.updateOrderStatusAndTable(intent.orderId, 'READY', null, null);
  const op = await db.inventoryOperation.findFirstOrThrow({ where: { orderId: intent.orderId, operation: 'DEDUCT' } });
  await db.inventoryOperation.update({ where: { id: op.id }, data: { status: 'PROCESSING', updatedAt: new Date(Date.now() - 180000) } });
  assert.equal(await drainInventoryOperations(), 1);
  assert.equal((await db.rawMaterial.findUniqueOrThrow({ where: { id: material.id } })).currentStock.toNumber(), 9);
  assert.equal(await drainInventoryOperations(), 0);
  assert.equal(await db.stockMovement.count({ where: { referenceId: intent.orderId } }), 1);
  const token = signAccessToken({ userId: r.staff[0].id, restaurantId: r.id, email: r.staff[0].email, role: 'OWNER' }, '2m');
  const settle = (body?: string) => tableRouter.request('/' + session.id + '/confirm-payment', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body,
  });
  for (const invalid of ['{', '{"payments":"cash"}', '{"payments":[{"method":"CASH","amount":-1}]}', '{"method":"UPI"}', 'null', ' ']) {
    assert.equal((await settle(invalid)).status, 400, 'Invalid payload must not trigger default settlement');
    assert.notEqual((await db.tableSession.findUniqueOrThrow({ where: { id: session.id } })).status, 'CLOSED');
    assert.equal(await db.sessionPayment.count({ where: { sessionId: session.id } }), 0);
  }
  const response = await settle();
  assert.equal(response.status, 200, await response.clone().text());
  const settled: any = (await response.json()).data;
  assert.equal(Number(settled.grandTotal), 105);
  assert.equal((await db.table.findUniqueOrThrow({ where: { id: table.id } })).status, 'AVAILABLE');
  assert.equal(await db.billPayment.count({ where: { sessionId: session.id } }), 1);
  const { startDate, endDate } = getIstDayRange();
  const report = await (await import('../modules/table/table.repository')).TableRepository.getDailyZReport(r.id, startDate, endDate);
  assert.equal(report.totalRevenue, 105);

  const guestPhone = '9' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
  async function createTakeaway() {
    const res = await takeawayRouter.request('/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ restaurantId: r.id, items: [{ menuItemId: item.id, quantity: 1 }], guestName: 'Guest', guestPhone }) });
    assert.equal(res.status, 200, await res.clone().text());
    return ((await res.json()) as any).data.id as string;
  }
  async function staffPatch(id: string, action: string, body?: object) {
    return takeawayRouter.request('/' + id + '/' + action, { method: 'PATCH', headers: {
      Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}),
    }, body: body ? JSON.stringify(body) : undefined });
  }
  const pickup = await createTakeaway();
  assert.equal((await staffPatch(pickup, 'accept')).status, 200);
  assert.equal((await staffPatch(pickup, 'ready')).status, 200);
  assert.equal((await staffPatch(pickup, 'paid', { method: 'CASH' })).status, 200);
  assert.equal((await db.payment.findUniqueOrThrow({ where: { orderId: pickup } })).status, 'CONFIRMED');
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: pickup } })).status, 'DELIVERED');
  await drainInventoryOperations();
  assert.equal((await db.rawMaterial.findUniqueOrThrow({ where: { id: material.id } })).currentStock.toNumber(), 8);
  const cancelled = await createTakeaway();
  await drainInventoryOperations();
  assert.equal((await db.rawMaterial.findUniqueOrThrow({ where: { id: material.id } })).currentStock.toNumber(), 7);
  assert.equal((await staffPatch(cancelled, 'reject')).status, 200);
  await drainInventoryOperations();
  assert.equal((await db.rawMaterial.findUniqueOrThrow({ where: { id: material.id } })).currentStock.toNumber(), 8);
  assert.equal(await db.stockMovement.count({ where: { referenceId: 'void:' + cancelled } }), 1);
  const race = await createTakeaway();
  const rejected = await Promise.all([staffPatch(race, 'reject'), staffPatch(race, 'reject')]);
  assert.equal(rejected.filter(response => response.status === 200).length, 1);
  assert.equal(await db.inventoryOperation.count({ where: { orderId: race, operation: 'REVERSE' } }), 1);
  await drainInventoryOperations();
  assert.equal((await db.rawMaterial.findUniqueOrThrow({ where: { id: material.id } })).currentStock.toNumber(), 8);
  const paid = await createTakeaway();
  await db.order.update({ where: { id: paid }, data: { paymentStatus: 'CONFIRMED' } });
  assert.equal((await staffPatch(paid, 'reject')).status, 409);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: paid } })).status, 'RECEIVED');
  const inconsistent = await createTakeaway();
  await db.payment.create({ data: { orderId: inconsistent, amount: 105, method: 'CASH', status: 'CONFIRMED', confirmedAt: new Date() } });
  assert.equal((await staffPatch(inconsistent, 'reject')).status, 409);
});
