import { Prisma } from '@foodmart/database';

/**
 * Experimental only; no production caller. Existing loyalty writers do not
 * honor holds. Do not combine with completeOrderLoyaltyRewards. The caller
 * must acquire sorted reward-owner locks before writing the order, and commit
 * payment/order changes and this transition in one transaction.
 */
export async function transitionOrderRewardReservation(
  tx: Prisma.TransactionClient, orderId: string, target: 'CONSUMED' | 'RELEASED',
) {
  const initial = await tx.order.findUnique({
    where: { id: orderId },
    select: { customerId: true, restaurantId: true, appliedRewardCodeId: true },
  });
  if (!initial) throw new Error('Order not found');
  const initialCode = initial.appliedRewardCodeId
    ? await tx.rewardCode.findUnique({ where: { id: initial.appliedRewardCodeId }, select: { customerId: true } })
    : null;
  if (initial.appliedRewardCodeId && !initialCode) throw new Error('Reward code not found');
  // Same lock order as reserveOrderRewards: sorted owners, order, code, wallet.
  const owners = Array.from(new Set([initial.customerId, initialCode?.customerId].filter(
    (id): id is string => Boolean(id)
  ))).sort();
  let ownersActive = true;
  for (const id of owners) {
    const rows = await tx.$queryRaw<Array<{ isActive: boolean }>>`
      SELECT "isActive" FROM "Customer" WHERE id = ${id} FOR UPDATE`;
    if (!rows[0]) throw new Error('Reward owner missing');
    ownersActive = ownersActive && rows[0].isActive;
  }
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  if (!locked[0]) throw new Error('Order not found');
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { payment: true, paymentAttempt: true, rewardReservation: true },
  });
  const hold = order.rewardReservation;
  if (order.customerId !== initial.customerId || order.restaurantId !== initial.restaurantId ||
      order.appliedRewardCodeId !== initial.appliedRewardCodeId || !hold ||
      hold.restaurantId !== order.restaurantId ||
      hold.customerId !== (order.loyaltyPointsUsed.gt(0) ? order.customerId : null) ||
      hold.rewardCodeId !== order.appliedRewardCodeId || !hold.points.eq(order.loyaltyPointsUsed) ||
      hold.points.lt(0) || hold.points.gt(order.discountAmount)) {
    throw new Error('Reservation does not match order snapshot');
  }
  // A replay must surface gateway evidence that appeared after finalization.
  if (hold.state === target) {
    if (order.type !== 'TAKEAWAY' || order.gatewayOrderId || order.gatewayPaymentId || order.paymentAttempt) {
      throw new Error('Gateway or unsupported order requires reconciliation');
    }
    if (target === 'RELEASED' && (order.status !== 'CANCELLED' || order.paymentStatus === 'CONFIRMED' || order.payment)) {
      throw new Error('Released reservation requires reconciliation');
    }
    if (target === 'CONSUMED' && (order.status !== 'DELIVERED' || order.paymentStatus !== 'CONFIRMED' ||
        !order.payment || order.payment.status !== 'CONFIRMED' || !order.payment.confirmedAt ||
        !order.payment.amount.eq(order.totalAmount))) {
      throw new Error('Consumed reservation requires reconciliation');
    }
    return hold;
  }
  if (hold.state !== 'HELD') throw new Error('Reservation already finalized differently');
  // Provider attempts may capture late, including when no gateway ID exists.
  if (order.type !== 'TAKEAWAY' || order.gatewayOrderId || order.gatewayPaymentId || order.paymentAttempt) {
    throw new Error('Gateway or unsupported order requires reconciliation');
  }
  if (target === 'RELEASED') {
    if (order.status !== 'CANCELLED' || order.paymentStatus === 'CONFIRMED' ||
        order.payment) {
      throw new Error('Release requires an unpaid cancelled order');
    }
    return tx.rewardReservation.update({ where: { id: hold.id }, data: { state: target } });
  }
  if (order.status !== 'DELIVERED' || order.paymentStatus !== 'CONFIRMED' ||
      !order.payment || order.payment.status !== 'CONFIRMED' ||
      !order.payment.confirmedAt || !order.payment.amount.eq(order.totalAmount)) {
    throw new Error('Consumption requires confirmed full takeaway payment');
  }
  if (!ownersActive) throw new Error('Inactive reward owner requires review');
  if (hold.rewardCodeId) {
    const codes = await tx.$queryRaw<Array<{
      customerId: string; restaurantId: string; status: string; expiresAt: Date | null; redeemedOrderId: string | null; redeemedAt: Date | null;
    }>>`SELECT "customerId", "restaurantId", status, "expiresAt", "redeemedOrderId", "redeemedAt"
       FROM "reward_codes" WHERE id = ${hold.rewardCodeId} FOR UPDATE`;
    const code = codes[0];
    if (!code || code.customerId !== initialCode?.customerId || code.restaurantId !== hold.restaurantId ||
        code.status !== 'ACTIVE' || code.redeemedOrderId || code.redeemedAt ||
        (code.expiresAt && code.expiresAt.getTime() <= Date.now())) {
      throw new Error('Reward code requires review');
    }
    await tx.rewardCode.update({ where: { id: hold.rewardCodeId }, data: {
      status: 'REDEEMED', redeemedOrderId: order.id, redeemedAt: new Date(),
    } });
  }
  if (hold.points.gt(0)) {
    if (!hold.customerId) throw new Error('Reward wallet owner missing');
    const wallets = await tx.$queryRaw<Array<{ id: string; totalPoints: Prisma.Decimal }>>`
      SELECT id, "totalPoints" FROM "LoyaltyAccount" WHERE "customerId" = ${hold.customerId} FOR UPDATE`;
    const wallet = wallets[0];
    if (!wallet) throw new Error('Reward wallet not found');
    const held = await tx.rewardReservation.aggregate({
      where: { customerId: hold.customerId, state: 'HELD' }, _sum: { points: true },
    });
    if (new Prisma.Decimal(wallet.totalPoints).lt(held._sum.points ?? 0)) {
      throw new Error('Reward balance requires review');
    }
    const prior = await tx.loyaltyTransaction.findFirst({
      where: { orderId, type: 'REDEEMED' },
    });
    if (prior) throw new Error('Existing reward debit requires review');
    await tx.loyaltyAccount.update({
      where: { id: wallet.id }, data: { totalPoints: { decrement: hold.points } },
    });
    await tx.loyaltyTransaction.create({ data: {
      accountId: wallet.id, restaurantId: hold.restaurantId, points: hold.points,
      type: 'REDEEMED', description: `Redeemed ₹${hold.points}`, orderId,
    } });
  }
  return tx.rewardReservation.update({ where: { id: hold.id }, data: { state: target } });
}


// Experimental: acquire sorted owners before inserting an Order. Inserting the
// order first takes a foreign-key lock which concurrent transactions can both
// attempt to upgrade, resulting in a deadlock. Revalidation still happens below.
export async function lockRewardOwnersForNewOrder(
  tx: Prisma.TransactionClient,
  customerId: string | null,
  rewardCodeId: string | null,
) {
  const code = rewardCodeId
    ? await tx.rewardCode.findUnique({ where: { id: rewardCodeId }, select: { customerId: true } })
    : null;
  if (rewardCodeId && !code) throw new Error('Reward code not found');
  const owners = Array.from(new Set([customerId, code?.customerId].filter(
    (id): id is string => Boolean(id)
  ))).sort();
  for (const id of owners) {
    const rows = await tx.$queryRaw<Array<{ isActive: boolean }>>`
      SELECT "isActive" FROM "Customer" WHERE id = ${id} FOR UPDATE`;
    if (!rows[0]?.isActive) throw new Error('Reward customer changed. Refresh the order.');
  }
}

// EXPERIMENTAL CORE ONLY. Call only inside the SAME transaction as creation of
// the priced order. No production path currently uses this helper. Every wallet
// and reward-code writer must adopt compatible locking before enabling it.
export async function reserveOrderRewards(tx: Prisma.TransactionClient, orderId: string) {
  const initial = await tx.order.findUnique({
    where: { id: orderId },
    select: { customerId: true, restaurantId: true, appliedRewardCodeId: true },
  });
  if (!initial) throw new Error('Order not found');

  // A manual code may belong to someone other than the wallet owner. Discover
  // both owners, then lock in a stable order before taking any wallet/code lock.
  const initialCode = initial.appliedRewardCodeId
    ? await tx.rewardCode.findUnique({
        where: { id: initial.appliedRewardCodeId },
        select: { customerId: true },
      })
    : null;
  if (initial.appliedRewardCodeId && !initialCode) throw new Error('Reward code not found');
  const owners = Array.from(new Set([initial.customerId, initialCode?.customerId].filter(
    (id): id is string => Boolean(id)
  ))).sort();
  for (const id of owners) {
    const rows = await tx.$queryRaw<Array<{ isActive: boolean }>>`
      SELECT "isActive" FROM "Customer" WHERE id = ${id} FOR UPDATE`;
    if (!rows[0]?.isActive) throw new Error('Reward customer changed. Refresh the order.');
  }

  // Re-read under lock so the reservation cannot drift from the order snapshot.
  const locked = await tx.$queryRaw<Array<{
    id: string; customerId: string | null; restaurantId: string;
    appliedRewardCodeId: string | null; loyaltyPointsUsed: Prisma.Decimal;
    discountAmount: Prisma.Decimal; paymentStatus: string; status: string;
  }>>`SELECT id, "customerId", "restaurantId", "appliedRewardCodeId",
       "loyaltyPointsUsed", "discountAmount", "paymentStatus", status FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  const order = locked[0];
  if (!order || order.customerId !== initial.customerId ||
      order.restaurantId !== initial.restaurantId ||
      order.appliedRewardCodeId !== initial.appliedRewardCodeId) {
    throw new Error('Order reward context changed. Refresh the order.');
  }
  if (order.paymentStatus !== 'PENDING') throw new Error('Order payment is not pending');
  if (order.status === 'CANCELLED') throw new Error('Cancelled order cannot reserve rewards');
  const points = new Prisma.Decimal(order.loyaltyPointsUsed);
  if (points.lt(0) || points.gt(order.discountAmount)) {
    throw new Error('Invalid booked reward points');
  }

  if (points.gt(0) && !order.customerId) throw new Error('Reward wallet owner missing');

  const prior = await tx.rewardReservation.findUnique({ where: { orderId } });
  if (prior) {
    if (prior.state !== 'HELD' || prior.restaurantId !== order.restaurantId ||
        prior.customerId !== (points.gt(0) ? order.customerId : null) ||
        prior.rewardCodeId !== order.appliedRewardCodeId || !prior.points.eq(points)) {
      throw new Error('Reservation already exists with different details');
    }
    return prior;
  }

  if (points.isZero() && !order.appliedRewardCodeId) return null;

  if (order.appliedRewardCodeId) {
    const codes = await tx.$queryRaw<Array<{
      customerId: string; restaurantId: string; status: string; expiresAt: Date | null; redeemedOrderId: string | null; redeemedAt: Date | null;
    }>>`SELECT "customerId", "restaurantId", status, "expiresAt", "redeemedOrderId", "redeemedAt"
       FROM "reward_codes" WHERE id = ${order.appliedRewardCodeId} FOR UPDATE`;
    const code = codes[0];
    if (!code || code.customerId !== initialCode?.customerId ||
        code.restaurantId !== order.restaurantId || code.status !== 'ACTIVE' || code.redeemedOrderId || code.redeemedAt ||
        (code.expiresAt && code.expiresAt.getTime() <= Date.now())) {
      throw new Error('Reward code changed. Refresh the order.');
    }
  }

  if (points.gt(0) && order.customerId) {
    const configs = await tx.$queryRaw<Array<{ isActive: boolean }>>`
      SELECT "isActive" FROM "LoyaltyConfig" WHERE "restaurantId" = ${order.restaurantId} FOR SHARE`;
    if (!configs[0]?.isActive) throw new Error('Loyalty is unavailable for this restaurant');
    const wallets = await tx.$queryRaw<Array<{ totalPoints: Prisma.Decimal }>>`
      SELECT "totalPoints" FROM "LoyaltyAccount" WHERE "customerId" = ${order.customerId} FOR UPDATE`;
    if (!wallets[0]) throw new Error('Reward wallet not found');
    const held = await tx.rewardReservation.aggregate({
      where: { customerId: order.customerId, state: 'HELD' },
      _sum: { points: true },
    });
    if (new Prisma.Decimal(wallets[0].totalPoints).minus(held._sum.points ?? 0).lt(points)) {
      throw new Error('Reward balance changed. Refresh the order.');
    }
  }

  return tx.rewardReservation.create({
    data: {
      orderId, restaurantId: order.restaurantId,
      customerId: points.gt(0) ? order.customerId : null,
      rewardCodeId: order.appliedRewardCodeId,
      points,
    },
  });
}
