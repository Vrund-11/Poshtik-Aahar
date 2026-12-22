import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { PaymentService } from '../modules/payment/payment.service';
import { TableService } from '../modules/table/table.service';
import { OrderRepository } from '../modules/order/order.repository';
import { reconcileHistoricalPrepaid } from '../modules/table/prepaid-reconciliation.service';

const enabled = process.env.ALLOW_SEEDED_DB_TESTS === 'true' && process.env.NODE_ENV === 'development' &&
  process.env.ALLOW_MOCK_PAYMENTS === 'true';

test('pending drafts block close, captured rounds credit once and late captures cannot reopen a table', { skip: !enabled }, async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.match(url.pathname, /^\/foodmart_payment_attempts_\d+$/);
  const restaurant = await db.restaurant.create({
    data: {
      name: 'Table settlement ' + randomUUID(), planExpiresAt: new Date(Date.now() + 86400000),
      staff: { create: { name: 'Owner', role: 'OWNER', email: randomUUID() + '@example.invalid', passwordHash: 'test-only' } },
      branches: { create: { name: 'Main', address: 'Test', floors: { create: { name: 'Main', tables: { create: { number: 1, capacity: 2, status: 'SEATED' } } } } } },
      menus: { create: { name: 'Main', categories: { create: { name: 'Food',
        items: { create: { name: 'Idli', price: 100 } } } } } },
    },
    include: { staff: true, branches: { include: { floors: { include: { tables: true } } } }, menus: { include: { categories: { include: { items: true } } } } },
  });
  const restaurantId = restaurant.id;
  const tableId = restaurant.branches[0].floors[0].tables[0].id;
  const menuItemId = restaurant.menus[0].categories[0].items[0].id;
  const owner = restaurant.staff[0].id;
  t.after(async () => {
    try {
      await db.prepaidReconciliation.deleteMany({ where: { restaurantId } });
      await db.inventoryOperation.deleteMany({ where: { restaurantId } });
      await db.paymentReviewEvent.deleteMany({ where: { restaurantId } });
      await db.payment.deleteMany({ where: { order: { restaurantId } } });
      await db.orderItem.deleteMany({ where: { order: { restaurantId } } });
      await db.order.deleteMany({ where: { restaurantId } });
      await db.billPayment.deleteMany({ where: { session: { tableId } } });
      await db.sessionPayment.deleteMany({ where: { session: { tableId } } });
      await db.tableSession.deleteMany({ where: { tableId } });
      await db.restaurant.delete({ where: { id: restaurantId } });
    } finally { await db.$disconnect(); }
  });

  async function fixture() {
    await db.table.update({ where: { id: tableId }, data: { status: 'SEATED' } });
    const session = await db.tableSession.create({ data: { tableId, verifyCode: '00', status: 'ACTIVE' } });
    const auth = { guestToken: session.guestToken };
    const order = await PaymentService.createRazorpayOrder(auth, {
      sessionId: session.id, items: [{ menuItemId, quantity: 1 }], clientIdempotencyKey: randomUUID(),
    });
    const paymentId = 'pay_mock_' + Date.now();
    return {
      session, order, paymentId,
      capture: () => PaymentService.confirmPrepaidOrder({ razorpayOrderId: order.razorpayOrderId, razorpayPaymentId: paymentId }),
      close: (amount?: number) => TableService.confirmPayment(session.id, owner, {
        payments: amount ? [{ amount, method: 'CASH' }] : [],
      }, 'OWNER'),
      preview: async () => (await TableService.getSessionDetails(session.id, auth)).previewTotals,
    };
  }

  const numberingSession = await db.tableSession.create({ data: { tableId, verifyCode: '00', status: 'ACTIVE' } });
  const placeTableRound = (source: 'QR_GUEST' | 'COUNTER_POS') => OrderRepository.createOrderTransaction({
    sessionId: numberingSession.id, restaurantId, type: 'DINE_IN', source, status: 'RECEIVED',
    roundNumber: 1, subtotal: 100, taxAmount: 0, cgstAmount: 0, sgstAmount: 0, totalAmount: 100,
  }, [{ menuItemId, name: 'Idli', quantity: 1, unitPrice: 100, totalPrice: 100, selectedModifiers: '[]' }], tableId);
  await Promise.all([
    placeTableRound('QR_GUEST'), placeTableRound('COUNTER_POS'),
    PaymentService.createRazorpayOrder({ guestToken: numberingSession.guestToken }, {
      sessionId: numberingSession.id, items: [{ menuItemId, quantity: 1 }], clientIdempotencyKey: randomUUID(),
    }),
  ]);
  const numbered = await db.order.findMany({where:{sessionId:numberingSession.id}, orderBy:{roundNumber:'asc'}});
  assert.deepEqual(numbered.map(order => order.roundNumber), [1, 2, 3]);
  await db.order.update({where:{id:numbered[1].id},data:{status:'CANCELLED'}});
  assert.equal((await placeTableRound('QR_GUEST')).roundNumber, 4);
  await db.tableSession.update({where:{id:numberingSession.id},data:{status:'CLOSED'}});

  const first = await fixture();
  assert.equal((await first.preview()).paymentPending, true);
  assert.equal((await first.preview()).amountDue, 0);
  await assert.rejects(first.close(105), /pending gateway/);
  await first.capture();
  assert.equal((await first.preview()).prepaidAmount, 105);
  await assert.rejects(first.close(105), /Already prepaid/);
  assert.equal((await first.close()).grandTotal, 105);
  await first.capture();
  assert.equal((await db.table.findUniqueOrThrow({ where: { id: tableId } })).status, 'AVAILABLE');
  const captured = await db.billPayment.findMany({ where: { sessionId: first.session.id } });
  assert.deepEqual(captured.map(p => [p.method, Number(p.amount), p.reference]), [['UPI', 105, first.paymentId]]);

  const mixed = await fixture();
  await mixed.capture();
  await db.order.create({ data: {
    restaurantId, type: 'DINE_IN', source: 'QR_GUEST', sessionId: mixed.session.id, subtotal: 200,
    totalAmount: 210, taxAmount: 10, cgstAmount: 5, sgstAmount: 5, status: 'RECEIVED',
  } });
  const preview = await mixed.preview();
  assert.equal(preview.grandTotal, 315);
  assert.equal(preview.amountDue, 210);
  await assert.rejects(mixed.close(315), /outstanding balance/);
  assert.equal((await mixed.close(210)).grandTotal, 315);
  const split = await db.billPayment.findMany({ where: { sessionId: mixed.session.id } });
  assert.equal(split.length, 2);
  assert.equal(split.reduce((n, row) => n + Number(row.amount), 0), 315);

  await db.taxConfig.create({ data: {
    restaurantId, cgstPercent: 2.5, sgstPercent: 2.5, serviceChargePercent: 10,
  } });
  const changedTax = await fixture();
  await changedTax.capture();
  const booked = await db.order.findUniqueOrThrow({ where: { id: changedTax.order.orderId } });
  assert.equal(Number(booked.serviceCharge), 10);
  assert.equal(Number(booked.roundOff), 0.5);
  assert.equal(Number(booked.totalAmount), 116);
  await db.taxConfig.update({ where: { restaurantId }, data: {
    cgstPercent: 0, sgstPercent: 0, serviceChargePercent: 0,
  } });
  const historicalPreview = await changedTax.preview();
  assert.equal(historicalPreview.paymentPending, false);
  assert.equal(historicalPreview.prepaidAmount, 116);
  assert.equal(historicalPreview.serviceCharge, 10);
  assert.equal(historicalPreview.roundOff, 0.5);
  assert.equal(historicalPreview.amountDue, 0);
  await db.order.update({ where: { id: changedTax.order.orderId }, data: { serviceCharge: null, roundOff: null } });
  assert.equal((await changedTax.preview()).paymentPending, true);
  await assert.rejects(changedTax.close(), /pending gateway/);
  const reconciliation = { sessionId: changedTax.session.id, orderId: changedTax.order.orderId,
    actorId: owner, servicePaise: 1000, roundOffPaise: 50, evidenceReference: 'Original receipt 12345' };
  await assert.rejects(reconcileHistoricalPrepaid({ ...reconciliation, actorId: 'foreign' }), /Forbidden/);
  await assert.rejects(reconcileHistoricalPrepaid({ ...reconciliation, servicePaise: 900 }), /captured total/);
  assert.equal(await db.prepaidReconciliation.count({ where: { orderId: changedTax.order.orderId } }), 0);
  const attempts = await Promise.allSettled([
    reconcileHistoricalPrepaid(reconciliation), reconcileHistoricalPrepaid(reconciliation),
  ]);
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(await db.prepaidReconciliation.count({ where: { orderId: changedTax.order.orderId } }), 1);
  const evidence = await db.prepaidReconciliation.findUniqueOrThrow({ where: { orderId: changedTax.order.orderId } });
  assert.equal(evidence.evidenceReference, 'Original receipt 12345');
  assert.equal(evidence.actorId, owner);
  assert.equal((await changedTax.close()).grandTotal, 116);
  await db.taxConfig.delete({ where: { restaurantId } });

  const race = await fixture();
  const [captureResult, closeResult] = await Promise.allSettled([race.capture(), race.close()]);
  assert.equal(captureResult.status, 'fulfilled');
  if (closeResult.status === 'rejected') {
    assert.match(closeResult.reason.message, /pending gateway|Refresh the bill/);
    await race.close();
  }
  assert.equal(await db.billPayment.count({ where: { sessionId: race.session.id } }), 1);
  assert.equal(await db.payment.count({ where: { orderId: race.order.orderId } }), 1);
  assert.equal((await db.table.findUniqueOrThrow({ where: { id: tableId } })).status, 'AVAILABLE');

  const late = await fixture();
  await db.tableSession.update({ where: { id: late.session.id }, data: { status: 'CLOSED' } });
  await db.table.update({ where: { id: tableId }, data: { status: 'AVAILABLE' } });
  await assert.rejects(late.capture(), /manual reconciliation/);
  assert.equal((await db.table.findUniqueOrThrow({ where: { id: tableId } })).status, 'AVAILABLE');
  const review = await db.paymentAttempt.findUniqueOrThrow({ where: { orderId: late.order.orderId } });
  assert.equal(review.reason, 'CAPTURE_AFTER_SESSION_CLOSE');
  assert.equal(review.reviewPaymentId, late.paymentId);
  // Simulate a future resolution, then observe a distinct capture on the closed session.
  await db.paymentAttempt.update({ where: { orderId: late.order.orderId }, data: { state: 'RESOLVED' } });
  const laterPaymentId = 'pay_mock_' + (Date.now() + 1234);
  await assert.rejects(PaymentService.confirmPrepaidOrder({ razorpayOrderId: late.order.razorpayOrderId,
    razorpayPaymentId: laterPaymentId }), /manual reconciliation/);
  const reopened = await db.paymentAttempt.findUniqueOrThrow({ where: { orderId: late.order.orderId } });
  assert.equal(reopened.state, 'REVIEW');
  assert.equal(reopened.reviewPaymentId, late.paymentId);
  assert.equal(await db.paymentReviewEvent.count({ where: { orderId: late.order.orderId,
    eventType: 'CAPTURE_OBSERVED', paymentId: laterPaymentId } }), 1);
  assert.equal(await db.payment.count({ where: { orderId: late.order.orderId } }), 0);
});
