import crypto from 'crypto';
import { db, Prisma } from '@foodmart/database';
import { env } from '../config/env';
import { evaluateActiveOffers } from './offerEngine';
import { resolveCustomerTier } from '../modules/crm/crm.controller';
import { RewardEvaluationError } from './rewardEvaluationError';

const SAFE_CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function signLoyaltyToken(customerId: string, restaurantId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ c: customerId, r: restaurantId, iat: Date.now() }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update(`loyalty:v2:${payload}`)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyLoyaltyToken(
  token?: string | null
): { customerId: string; restaurantId: string } | null {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto
    .createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update(`loyalty:v2:${payload}`)
    .digest('base64url');
  try {
    if (
      sig.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
    ) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed?.c || !parsed?.r) return null;
    return { customerId: String(parsed.c), restaurantId: String(parsed.r) };
  } catch {
    return null;
  }
}

export async function generateUniqueRewardCode(client: Prisma.TransactionClient | typeof db = db): Promise<string> {
  for (let attempt = 0; attempt < 15; attempt++) {
    const bytes = crypto.randomBytes(4);
    let suffix = '';
    for (let i = 0; i < 4; i++) {
      suffix += SAFE_CODE_CHARS[bytes[i] % SAFE_CODE_CHARS.length];
    }
    const code = `FM-${suffix}`;
    const existing = await client.rewardCode.findUnique({ where: { code }, select: { id: true } });
    if (!existing) return code;
  }
  return `FM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export interface EvaluatedRewardOption {
  id: string;
  code: string;
  title: string;
  sourceType: string;
  rewardType: string;
  discountValue: number;
}

export async function evaluateCheckoutRewards(params: {
  restaurantId: string;
  customerId?: string | null;
  items: Array<{ menuItemId: string; categoryId?: string | null; unitPrice?: number; totalPrice: number; quantity: number }>;
  subtotal: number;
  manualRewardCode?: string | null;
  skipAuto?: boolean;
  redeemPoints?: number;
}) {
  const { restaurantId, customerId, items, subtotal, manualRewardCode, skipAuto, redeemPoints = 0 } = params;
  if (subtotal <= 0) {
    return {
      discountAmount: 0,
      appliedRewardCode: null as EvaluatedRewardOption | null,
      appliedOfferId: null as string | null,
      availableCodes: [] as EvaluatedRewardOption[],
      pointsUsed: 0,
      summaryLabel: null as string | null,
    };
  }

  const now = new Date();
  const [offers, tierConfig, profile, customerAccount, rawCodes, rewardMenuItems] = await Promise.all([
    db.offer.findMany({ where: { restaurantId, isActive: true } }),
    db.tierConfig.findUnique({ where: { restaurantId } }),
    customerId
      ? db.customerRestaurantProfile.findUnique({
          where: { restaurantId_customerId: { restaurantId, customerId } },
        })
      : Promise.resolve(null),
    customerId
      ? db.loyaltyAccount.findUnique({ where: { customerId } })
      : Promise.resolve(null),
    customerId
      ? db.rewardCode.findMany({
          where: {
            restaurantId,
            customerId,
            status: 'ACTIVE',
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
          orderBy: { createdAt: 'desc' },
        })
      : Promise.resolve([]),
    db.menuItem.findMany({
      where: { category: { menu: { restaurantId } } },
      select: { id: true, name: true, price: true },
    }),
  ]);

  const itemPriceById = new Map(rewardMenuItems.map((m) => [m.id, Number(m.price)]));
  const cartItemQtyMap = new Map(items.map((i) => [i.menuItemId, Number(i.totalPrice / Math.max(1, i.quantity))]));

  // Also check explicit manual code entered on friend's phone
  let extraManualCode: any = null;
  if (manualRewardCode && manualRewardCode.trim()) {
    const clean = manualRewardCode.trim().toUpperCase();
    extraManualCode = await db.rewardCode.findFirst({
      where: {
        code: clean,
        restaurantId,
        status: 'ACTIVE',
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
    });
  }

  const allCodes = [...rawCodes];
  if (extraManualCode && !allCodes.some((c) => c.id === extraManualCode.id)) {
    allCodes.push(extraManualCode);
  }

  const resolveCodeValue = (rc: any): number => {
    if (rc.rewardType === 'FREE_ITEM') {
      if (rc.rewardItemId) {
        const cartUnit = cartItemQtyMap.get(rc.rewardItemId);
        return Math.min(subtotal, cartUnit ?? itemPriceById.get(rc.rewardItemId) ?? Number(rc.rewardValue || 0));
      }
      return Math.min(subtotal, Number(rc.rewardValue || 0));
    }
    if (rc.rewardType === 'PERCENT') {
      return Number(((subtotal * Number(rc.rewardValue || 0)) / 100).toFixed(2));
    }
    return Math.min(subtotal, Number(rc.rewardValue || 0));
  };

  const availableCodes: EvaluatedRewardOption[] = allCodes.map((rc) => ({
    id: rc.id,
    code: rc.code,
    title: rc.title,
    sourceType: rc.sourceType,
    rewardType: rc.rewardType,
    discountValue: Number(resolveCodeValue(rc).toFixed(2)),
  }));

  // 1. Evaluate active offers vs member tier (strict MAX, never stack Offer + Tier)
  const offerEval = evaluateActiveOffers(offers, items, subtotal);
  let promoDiscount = offerEval.discountAmount;
  let appliedOfferId: string | null = offerEval.bestOffer?.id || null;
  let promoLabel: string | null = offerEval.bestOffer?.title || null;

  if (profile && tierConfig) {
    const tierEval = resolveCustomerTier(profile.visitsCount, tierConfig);
    const tierDiscount = Number(((subtotal * tierEval.discountPercent) / 100).toFixed(2));
    if (tierDiscount > promoDiscount) {
      promoDiscount = tierDiscount;
      appliedOfferId = null;
      promoLabel = tierEval.tier ? `${tierEval.tier} Tier (${tierEval.discountPercent}% OFF)` : null;
    }
  }

  // 2. Evaluate best or manual RewardCode
  let chosenCode: EvaluatedRewardOption | null = null;
  if (!skipAuto) {
    if (manualRewardCode && manualRewardCode.trim()) {
      const clean = manualRewardCode.trim().toUpperCase();
      chosenCode = availableCodes.find((c) => c.code === clean) || null;
    } else if (availableCodes.length > 0) {
      chosenCode = [...availableCodes].sort((a, b) => b.discountValue - a.discountValue)[0];
    }
  }

  const codeDiscount = chosenCode ? chosenCode.discountValue : 0;

  // 3. Optional capped points wallet (<= 20% of subtotal)
  const maxPointsInr = Number((subtotal * 0.2).toFixed(2));
  const walletPts = Number(customerAccount?.totalPoints || 0);
  if (customerId && walletPts > 0 && redeemPoints > 0) {
    const loyaltyConfig = await db.loyaltyConfig.findUnique({
      where: { restaurantId },
      select: { isActive: true },
    });
    if (!loyaltyConfig?.isActive) {
      throw new RewardEvaluationError('Loyalty points are unavailable for this restaurant.');
    }
  }
  const pointsUsed = Math.max(
    0,
    Math.min(Number(redeemPoints || 0), walletPts, maxPointsInr)
  );

  // 4. Anti-stacking global profit protection cap (<= 50% of subtotal)
  const rawTotalDiscount = promoDiscount + codeDiscount + pointsUsed;
  const maxAllowed = Number((subtotal * 0.5).toFixed(2));
  const discountAmount = Number(Math.min(rawTotalDiscount, maxAllowed).toFixed(2));
  // Compare whole paise to avoid floating-point rounding creating false conflicts.
  const discountCapped = Math.round(rawTotalDiscount * 100) > Math.round(maxAllowed * 100);
  if (discountCapped && (chosenCode || pointsUsed > 0)) {
    throw new RewardEvaluationError('Reward exceeds the discount limit. Adjust rewards and try again.');
  }

  const labelParts = [
    chosenCode ? `${chosenCode.title} (${chosenCode.code})` : null,
    promoDiscount > 0 ? promoLabel : null,
    pointsUsed > 0 ? `${pointsUsed} pts` : null,
  ].filter(Boolean);

  return {
    discountAmount,
    discountCapped,
    appliedRewardCode: chosenCode,
    appliedOfferId: promoDiscount > 0 ? appliedOfferId : null,
    availableCodes,
    pointsUsed: Number(pointsUsed.toFixed(2)),
    summaryLabel: labelParts.length > 0 ? labelParts.join(' + ') : null,
  };
}

/**
 * Updates redeemed codes, visit and reward progress, and wallet points.
 * A supplied transaction makes these writes part of the caller's transaction.
 * Other callers still run separately and are not retry-safe; see the release ledger.
 */
export async function completeOrderLoyaltyRewards(params: {
  restaurantId: string;
  customerId?: string | null;
  grandTotal: number;
  items: Array<{ menuItemId: string; quantity: number; name?: string }>;
  appliedRewardCodeId?: string | null;
  appliedOfferId?: string | null;
  pointsUsed?: number;
  orderId?: string | null;
  sessionId?: string | null;
  tx?: Prisma.TransactionClient;
}) {
  const client = params.tx ?? db;
  const {
    restaurantId,
    customerId,
    grandTotal,
    items,
    appliedRewardCodeId,
    appliedOfferId,
    pointsUsed = 0,
    orderId,
    sessionId,
  } = params;

  if (appliedOfferId) {
    await client.offer
      .update({
        where: { id: appliedOfferId },
        data: { ordersApplied: { increment: 1 } },
      })
      .catch((error) => { if (params.tx) throw error; });
  }

  if (appliedRewardCodeId) {
    const redeemed = await client.rewardCode.updateMany({
      where: params.tx
        ? { id: appliedRewardCodeId, restaurantId, status: 'ACTIVE',
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }
        : { id: appliedRewardCodeId, status: 'ACTIVE' },
      data: {
        status: 'REDEEMED', redeemedOrderId: orderId || null,
        redeemedSessionId: sessionId || null, redeemedAt: new Date(),
      },
    }).catch((error) => { if (params.tx) throw error; return null; });
    if (params.tx && redeemed?.count !== 1) throw new RewardEvaluationError('Reward changed. Refresh the bill.');
  }

  if (!customerId) {
    return { loyaltyToken: null as string | null, newlyUnlockedCodes: [] as any[] };
  }

  const [stampConfig, dishRules, loyaltyConfig, existingProfile] = await Promise.all([
    client.stampCardConfig.findUnique({ where: { restaurantId } }),
    client.dishRewardRule.findMany({ where: { restaurantId, isActive: true } }),
    client.loyaltyConfig.findUnique({ where: { restaurantId } }),
    client.customerRestaurantProfile.findUnique({
      where: { restaurantId_customerId: { restaurantId, customerId } },
    }),
  ]);

  const dishCounts: Record<string, number> =
    existingProfile && typeof existingProfile.dishCounts === 'object' && existingProfile.dishCounts
      ? { ...(existingProfile.dishCounts as Record<string, number>) }
      : {};

  for (const it of items) {
    dishCounts[it.menuItemId] = (Number(dishCounts[it.menuItemId]) || 0) + Number(it.quantity || 1);
  }

  let newStampsCount = (existingProfile?.stampsCount || 0) + 1;
  const newlyUnlocked: Array<{
    sourceType: string;
    title: string;
    rewardType: string;
    rewardValue: number;
    rewardItemId?: string | null;
  }> = [];

  if (stampConfig && stampConfig.isActive && newStampsCount >= stampConfig.stampsRequired) {
    newStampsCount -= stampConfig.stampsRequired;
    newlyUnlocked.push({
      sourceType: 'STAMP',
      title: `Stamp Reward (${stampConfig.stampsRequired} Visits)`,
      rewardType: stampConfig.rewardType,
      rewardValue: Number(stampConfig.rewardValue || 0),
      rewardItemId: stampConfig.rewardItemId,
    });
  }

  for (const rule of dishRules) {
    const count = Number(dishCounts[rule.menuItemId] || 0);
    if (count >= rule.requiredCount) {
      dishCounts[rule.menuItemId] = count - rule.requiredCount;
      const itemRef = items.find((i) => i.menuItemId === rule.menuItemId);
      newlyUnlocked.push({
        sourceType: 'DISH_PUNCH',
        title: `${rule.requiredCount}× ${itemRef?.name || 'Favorite Dish'} Unlocked Free Reward`,
        rewardType: rule.rewardType,
        rewardValue: Number(rule.rewardValue || 0),
        rewardItemId: rule.rewardItemId || rule.menuItemId,
      });
    }
  }

  await client.customerRestaurantProfile.upsert({
    where: { restaurantId_customerId: { restaurantId, customerId } },
    update: {
      visitsCount: { increment: 1 },
      stampsCount: newStampsCount,
      totalSpend: { increment: grandTotal },
      dishCounts,
      lastVisitAt: new Date(),
    },
    create: {
      restaurantId,
      customerId,
      visitsCount: 1,
      stampsCount: newStampsCount,
      totalSpend: grandTotal,
      dishCounts,
    },
  });

  const createdCodes: any[] = [];
  for (const reward of newlyUnlocked) {
    const code = await generateUniqueRewardCode(client);
    const rc = await client.rewardCode.create({
      data: {
        code,
        restaurantId,
        customerId,
        sourceType: reward.sourceType,
        title: reward.title,
        rewardType: reward.rewardType,
        rewardValue: reward.rewardValue,
        rewardItemId: reward.rewardItemId || null,
        expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
      },
    });
    createdCodes.push({
      id: rc.id,
      code: rc.code,
      title: rc.title,
      sourceType: rc.sourceType,
      rewardType: rc.rewardType,
      rewardValue: Number(rc.rewardValue),
    });
  }

  if (loyaltyConfig && loyaltyConfig.isActive) {
    const earned = Number(((grandTotal * Number(loyaltyConfig.pointsPerHundred)) / 100).toFixed(2));
    const netDelta = earned - Number(pointsUsed || 0);
    let account = await client.loyaltyAccount.findUnique({ where: { customerId } });
    if (!account) {
      account = await client.loyaltyAccount.create({ data: { customerId, totalPoints: 0 } });
    }
    if (netDelta !== 0) {
      await client.loyaltyAccount.update({
        where: { id: account.id },
        data: { totalPoints: { increment: netDelta } },
      });
    }
    if (earned > 0) {
      await client.loyaltyTransaction.create({
        data: {
          accountId: account.id,
          restaurantId,
          points: earned,
          type: 'EARNED',
          description: `Earned on ₹${grandTotal}`,
          orderId: orderId || undefined,
        },
      });
    }
    if (pointsUsed > 0) {
      await client.loyaltyTransaction.create({
        data: {
          accountId: account.id,
          restaurantId,
          points: pointsUsed,
          type: 'REDEEMED',
          description: `Redeemed ₹${pointsUsed}`,
          orderId: orderId || undefined,
        },
      });
    }
  }

  return {
    loyaltyToken: signLoyaltyToken(customerId, restaurantId),
    newlyUnlockedCodes: createdCodes,
  };
}
