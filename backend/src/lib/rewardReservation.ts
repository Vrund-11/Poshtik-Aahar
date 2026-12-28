import { Prisma } from '@foodmart/database';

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
    discountAmount: Prisma.Decimal; paymentStatus: string;
  }>>`SELECT id, "customerId", "restaurantId", "appliedRewardCodeId",
       "loyaltyPointsUsed", "discountAmount", "paymentStatus" FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  const order = locked[0];
  if (!order || order.customerId !== initial.customerId ||
      order.restaurantId !== initial.restaurantId ||
      order.appliedRewardCodeId !== initial.appliedRewardCodeId) {
    throw new Error('Order reward context changed. Refresh the order.');
  }
  if (order.paymentStatus !== 'PENDING') throw new Error('Order payment is not pending');
  const points = new Prisma.Decimal(order.loyaltyPointsUsed);
  if (points.lt(0) || points.gt(order.discountAmount)) {
    throw new Error('Invalid booked reward points');
  }
  if (points.isZero() && !order.appliedRewardCodeId) return null;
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

  if (order.appliedRewardCodeId) {
    const codes = await tx.$queryRaw<Array<{
      customerId: string; restaurantId: string; status: string; expiresAt: Date | null;
    }>>`SELECT "customerId", "restaurantId", status, "expiresAt"
       FROM "reward_codes" WHERE id = ${order.appliedRewardCodeId} FOR UPDATE`;
    const code = codes[0];
    if (!code || code.customerId !== initialCode?.customerId ||
        code.restaurantId !== order.restaurantId || code.status !== 'ACTIVE' ||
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
