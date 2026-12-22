import { db } from '@foodmart/database';

type Input = {
  sessionId: string; orderId: string; actorId: string;
  servicePaise: number; roundOffPaise: number; evidenceReference: string;
};

// Restores only values supplied from original records. Never infer charges from current tax settings.
export async function reconcileHistoricalPrepaid(input: Input) {
  if (!Number.isSafeInteger(input.servicePaise) || input.servicePaise < 0 ||
      input.servicePaise > 999999999 || !Number.isSafeInteger(input.roundOffPaise) ||
      Math.abs(input.roundOffPaise) > 50 ||
      input.evidenceReference.trim().length < 10 || input.evidenceReference.length > 500) {
    throw new Error('Invalid charge values or evidence reference');
  }
  const session = await db.tableSession.findUnique({ where: { id: input.sessionId }, select: { tableId: true } });
  if (!session) throw new Error('Session not found');
  return db.$transaction(async tx => {
    // Match settlement lock order so a close cannot race with the snapshot restoration.
    await tx.$queryRaw`SELECT id FROM "Table" WHERE id = ${session.tableId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "TableSession" WHERE id = ${input.sessionId} FOR UPDATE`;
    const currentSession = await tx.tableSession.findUnique({ where: { id: input.sessionId }, select: {
      tableId: true, status: true, table: { select: { floor: { select: { branch: { select: { restaurantId: true } } } } } },
    } });
    if (!currentSession || currentSession.tableId !== session.tableId ||
        !['ACTIVE', 'BILL_REQUESTED', 'PAYMENT_PENDING'].includes(currentSession.status)) {
      throw new Error('Session is not open');
    }
    const restaurantId = currentSession.table.floor.branch.restaurantId;
    const staff = await tx.staff.findUnique({ where: { id: input.actorId }, select: {
      restaurantId: true, role: true, isActive: true,
    } });
    if (!staff?.isActive || staff.role !== 'OWNER' || staff.restaurantId !== restaurantId) {
      throw new Error('Forbidden');
    }
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${input.orderId} FOR UPDATE`;
    const order = await tx.order.findFirst({ where: {
      id: input.orderId, sessionId: input.sessionId, restaurantId, status: { not: 'CANCELLED' },
    }, include: { payment: true } });
    if (!order || !order.gatewayOrderId || !order.gatewayPaymentId ||
        order.paymentStatus !== 'CONFIRMED' || order.payment?.status !== 'CONFIRMED' ||
        !order.payment.confirmedAt || Number(order.payment.amount) !== Number(order.totalAmount)) {
      throw new Error('Confirmed prepaid order not found');
    }
    if (order.serviceCharge !== null || order.roundOff !== null) {
      throw new Error('Charge snapshot is already present or incomplete');
    }
    const paise = (value: unknown) => Math.round(Number(value) * 100);
    const [subtotal, discount, cgst, sgst, tax, total] = [
      order.subtotal, order.discountAmount, order.cgstAmount, order.sgstAmount, order.taxAmount, order.totalAmount,
    ].map(paise);
    if (![subtotal, discount, cgst, sgst, tax, total].every(Number.isSafeInteger) ||
        cgst + sgst !== tax ||
        subtotal - discount + input.servicePaise + cgst + sgst + input.roundOffPaise !== total) {
      throw new Error('Charges do not match the original captured total');
    }
    await tx.order.update({ where: { id: order.id }, data: {
      serviceCharge: input.servicePaise / 100, roundOff: input.roundOffPaise / 100,
    } });
    await tx.prepaidReconciliation.create({ data: {
      restaurantId, sessionId: input.sessionId, orderId: order.id, actorId: input.actorId,
      servicePaise: input.servicePaise, roundOffPaise: input.roundOffPaise,
      evidenceReference: input.evidenceReference.trim(),
    } });
    return { orderId: order.id, reconciled: true };
  });
}
