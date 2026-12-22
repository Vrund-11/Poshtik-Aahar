import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { serve } from '@hono/node-server';
import { db } from '@foodmart/database';
import { getIstDayRange } from '../lib/dateIst';
import { signAccessToken } from '../lib/jwt';
import { ownerRouter } from '../modules/owner/owner.controller';
import { TableRepository } from '../modules/table/table.repository';
import { generateRestaurantExportWorkbook } from '../modules/owner/export.service';
import { unzipSync, strFromU8 } from 'fflate';

// Run only with a fresh disposable local database whose name starts with
// foodmart_analytics_regression_. Never run this against shared development data.
const enabled = process.env.ALLOW_SEEDED_DB_TESTS === 'true' && process.env.NODE_ENV === 'test';

test('owner analytics counts orders while recognizing only confirmed settlements as revenue', { skip: !enabled }, async t => {
  const databaseUrl = new URL(process.env.DATABASE_URL || '');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(databaseUrl.hostname));
  assert.match(databaseUrl.pathname, /^\/foodmart_analytics_regression_[a-z0-9_]+$/);

  const server = serve({ fetch: ownerRouter.fetch, hostname: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  t.after(() => { server.close(); });

  const unique = randomUUID();
  const restaurant = await db.restaurant.create({
    data: {
      name: 'Analytics regression ' + unique,
      planExpiresAt: new Date(Date.now() + 86400_000),
      staff: { create: { name: 'Owner', role: 'OWNER', email: unique + '@example.invalid', passwordHash: 'disabled' } },
      branches: {
        create: {
          name: 'Main', address: 'Test',
          floors: { create: { name: 'Main', tables: { create: [
            { number: 1, capacity: 2 }, { number: 2, capacity: 2 },
          ] } } },
        },
      },
    },
    include: { staff: true, branches: { include: { floors: { include: { tables: true } } } } },
  });
  const foreignRestaurant = await db.restaurant.create({ data: {
    name: 'Foreign analytics ' + randomUUID(), planExpiresAt: new Date(Date.now() + 86400_000),
  } });
  const foreignOrder = await db.order.create({ data: {
    restaurantId: foreignRestaurant.id, type: 'TAKEAWAY', subtotal: 90, totalAmount: 90,
  } });
  t.after(async () => {
    try {
      await db.paymentRefund.deleteMany({ where: { restaurantId: foreignRestaurant.id } });
      await db.order.delete({ where: { id: foreignOrder.id } });
      await db.restaurant.delete({ where: { id: foreignRestaurant.id } });
      const orders = await db.order.findMany({ where: { restaurantId: restaurant.id }, select: { id: true } });
      await db.paymentRefund.deleteMany({ where: { restaurantId: restaurant.id } });
      await db.payment.deleteMany({ where: { orderId: { in: orders.map(order => order.id) } } });
      await db.sessionPayment.deleteMany({ where: { session: { tableId: { in: restaurant.branches[0].floors[0].tables.map(table => table.id) } } } });
      await db.order.deleteMany({ where: { restaurantId: restaurant.id } });
      await db.tableSession.deleteMany({ where: { tableId: { in: restaurant.branches[0].floors[0].tables.map(table => table.id) } } });
      await db.restaurant.delete({ where: { id: restaurant.id } });
    } finally {
      await db.$disconnect();
    }
  });

  const [unpaidTable, paidTable] = restaurant.branches[0].floors[0].tables;
  const [unpaidSession, paidSession] = await Promise.all([
    db.tableSession.create({ data: { tableId: unpaidTable.id, verifyCode: '00', status: 'ACTIVE', grandTotal: 110 } }),
    db.tableSession.create({ data: { tableId: paidTable.id, verifyCode: '00', status: 'PAYMENT_PENDING', grandTotal: 120 } }),
  ]);
  const createOrder = (type: 'DINE_IN' | 'TAKEAWAY', amount: number, extra: Record<string, unknown> = {}) =>
    db.order.create({ data: {
      restaurantId: restaurant.id, type,
      source: type === 'DINE_IN' ? 'COUNTER_POS' : 'TAKEAWAY_COUNTER',
      status: 'RECEIVED', subtotal: amount, totalAmount: amount, ...extra,
    } });
  await createOrder('DINE_IN', 110, { sessionId: unpaidSession.id });
  await createOrder('DINE_IN', 120, { sessionId: paidSession.id });
  const unpaidTakeaway = await createOrder('TAKEAWAY', 130);
  const paidTakeaway = await createOrder('TAKEAWAY', 140);
  const { startDate: todayStart } = getIstDayRange();
  const yesterday = new Date(todayStart.getTime() - 60 * 60_000);
  const yesterdayTakeaway = await createOrder('TAKEAWAY', 70, { createdAt: yesterday });
  await db.sessionPayment.create({ data: { sessionId: paidSession.id, totalAmount: 120, method: 'CASH', status: 'PENDING' } });
  await db.payment.createMany({ data: [
    { orderId: unpaidTakeaway.id, amount: 130, method: 'CASH', status: 'PENDING' },
    { orderId: paidTakeaway.id, amount: 140, method: 'UPI', status: 'PENDING' },
    { orderId: yesterdayTakeaway.id, amount: 70, method: 'CASH', status: 'CONFIRMED', confirmedAt: yesterday },
  ] });

  const token = signAccessToken({
    userId: restaurant.staff[0].id, restaurantId: restaurant.id,
    email: restaurant.staff[0].email, role: 'OWNER',
  }, '2m');
  const url = 'http://127.0.0.1:' + address.port + '/analytics?refresh=1';
  const analytics = async () => {
    const response = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    assert.equal(response.status, 200, response.status === 200 ? undefined : await response.text());
    const body = await response.json() as { success: boolean; data: {
      todayOrderCount: number; todayRevenue: number; yesterdayRevenue: number;
      todayRefundAmount: number; todayExceptionRefundAmount: number;
      todayLateCaptureRefundAmount: number; todayNetRevenue: number;
      yesterdayRefundAmount: number; yesterdayNetRevenue: number;
      weeklyRevenueByDay: Array<{ revenue: number; refundAmount: number; netRevenue: number; orders: number }>;
    } };
    assert.equal(body.success, true);
    return body.data;
  };

  const before = await analytics();
  assert.equal(before.todayOrderCount, 4);
  assert.equal(before.todayRevenue, 0);
  assert.equal(before.yesterdayRevenue, 70);
  assert.equal(before.weeklyRevenueByDay.at(-1)?.orders, 4);
  assert.equal(before.weeklyRevenueByDay.at(-1)?.revenue, 0);

  const settledAt = new Date();
  await db.tableSession.update({ where: { id: paidSession.id }, data: { status: 'CLOSED', closedAt: settledAt } });
  await db.sessionPayment.update({ where: { sessionId: paidSession.id }, data: { status: 'CONFIRMED', confirmedAt: settledAt } });
  await db.payment.update({ where: { orderId: paidTakeaway.id }, data: { status: 'CONFIRMED', confirmedAt: settledAt } });
  const after = await analytics();
  assert.equal(after.todayOrderCount, 4);
  assert.equal(after.todayRevenue, 260);
  assert.equal(after.yesterdayRevenue, 70);
  assert.equal(after.weeklyRevenueByDay.at(-1)?.orders, 4);
  assert.equal(after.weeklyRevenueByDay.at(-1)?.revenue, 260);

  await db.order.update({ where: { id: paidTakeaway.id }, data: { gatewayPaymentId: 'pay_paid_today' } });
  await db.order.update({ where: { id: yesterdayTakeaway.id }, data: { gatewayPaymentId: 'pay_paid_yesterday' } });
  const makeRefund = (orderId: string, paymentId: string, amountPaise: number, state: string, processedAt: Date | null) =>
    db.paymentRefund.create({ data: {
      restaurantId: restaurant.id, orderId, paymentId, amountPaise,
      idempotencyKey: 'test_' + randomUUID(), requestBody: '{}', state,
      reason: 'Reporting regression', requestedById: restaurant.staff[0].id, processedAt,
    } });
  await Promise.all([
    makeRefund(paidTakeaway.id, 'pay_paid_today', 4000, 'PROCESSED', settledAt),
    makeRefund(unpaidTakeaway.id, 'pay_late_capture', 2000, 'PROCESSED', settledAt),
    makeRefund(paidTakeaway.id, 'pay_paid_today', 1500, 'PENDING', null),
    makeRefund(yesterdayTakeaway.id, 'pay_paid_yesterday', 1000, 'PROCESSED', yesterday),
  ]);
  await db.paymentRefund.create({ data: {
    restaurantId: foreignRestaurant.id, orderId: foreignOrder.id, paymentId: 'pay_foreign',
    amountPaise: 9000, idempotencyKey: 'test_' + randomUUID(), requestBody: '{}',
    state: 'PROCESSED', reason: 'Foreign reporting regression',
    requestedById: restaurant.staff[0].id, processedAt: settledAt,
  } });
  const withRefunds = await analytics();
  assert.equal(withRefunds.todayRevenue, 260);
  assert.equal(withRefunds.todayRefundAmount, 60);
  assert.equal(withRefunds.todayExceptionRefundAmount, 20);
  assert.equal(withRefunds.todayLateCaptureRefundAmount, 20);
  assert.equal(withRefunds.todayNetRevenue, 200);
  assert.equal(withRefunds.yesterdayRevenue, 70);
  assert.equal(withRefunds.yesterdayRefundAmount, 10);
  assert.equal(withRefunds.yesterdayNetRevenue, 60);
  assert.equal(withRefunds.weeklyRevenueByDay.at(-1)?.revenue, 260);
  assert.equal(withRefunds.weeklyRevenueByDay.at(-1)?.refundAmount, 60);
  assert.equal(withRefunds.weeklyRevenueByDay.at(-1)?.netRevenue, 200);

  const { endDate: todayEnd } = getIstDayRange();
  const zReport = await TableRepository.getDailyZReport(restaurant.id, todayStart, todayEnd);
  assert.equal(zReport.totalRevenue, 260);
  assert.equal(zReport.refundAmount, 60);
  assert.equal(zReport.exceptionRefundAmount, 20);
  assert.equal(zReport.lateCaptureRefundAmount, 20);
  assert.equal(zReport.netRevenue, 200);
  assert.equal(zReport.paymentBreakdown.UPI, 140);
  assert.equal(zReport.taxSummary.totalGst, 0);

  const workbook = await generateRestaurantExportWorkbook(restaurant.id);
  const files = unzipSync(new Uint8Array(workbook));
  const manifest = strFromU8(files['xl/workbook.xml']);
  assert.match(manifest, /Refunds/);
  const worksheets = Object.entries(files)
    .filter(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .map(([, data]) => strFromU8(data)).join('\n');
  const strings = strFromU8(files['xl/sharedStrings.xml']);
  assert.match(strings, /pay_paid_today/);
  assert.doesNotMatch(strings, /pay_foreign/);
  assert.match(worksheets, /<v>40<\/v>/);
});
