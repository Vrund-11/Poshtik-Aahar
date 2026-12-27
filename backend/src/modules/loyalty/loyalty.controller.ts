import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { db } from '@foodmart/database';
import { authMiddleware, optionalAuthMiddleware } from '../../middleware/auth';
import { rateLimit } from '../../middleware/rateLimit';
import { evaluateCheckoutRewards, verifyLoyaltyToken } from '../../lib/loyaltyEngine';
import { TableService } from '../table/table.service';

import { clearAccessTokenCookie, clearRefreshTokenCookie } from '../../lib/cookie';

const router = new Hono();

// A signed loyalty token can outlive account deactivation. Never use it to
// disclose a profile or apply that customer's wallet once the account is inactive.
async function activeCustomerId(customerId: string | null | undefined): Promise<string | null> {
  if (!customerId) return null;
  const customer = await db.customer.findUnique({
    where: { id: customerId },
    select: { isActive: true },
  });
  return customer?.isActive ? customerId : null;
}

router.get('/balance', authMiddleware(), async (c) => {
  const user = c.get('user');

  const account = await db.loyaltyAccount.findUnique({
    where: { customerId: user.userId },
  });

  if (!account) {
    return c.json({
      success: true,
      data: {
        totalPoints: 0,
        message: 'No loyalty account yet. Points will be earned after your first payment.',
      },
    });
  }

  return c.json({
    success: true,
    data: {
      totalPoints: Number(account.totalPoints),
      updatedAt: account.updatedAt,
    },
  });
});

router.get('/history', authMiddleware(), async (c) => {
  const user = c.get('user');
  const page = parseInt(c.req.query('page') || '1');
  const limit = parseInt(c.req.query('limit') || '20');
  const skip = (page - 1) * limit;

  const account = await db.loyaltyAccount.findUnique({
    where: { customerId: user.userId },
  });

  if (!account) {
    return c.json({
      success: true,
      data: {
        transactions: [],
        totalPoints: 0,
        pagination: { page, limit, total: 0, totalPages: 0 },
      },
    });
  }

  const [transactions, total] = await Promise.all([
    db.loyaltyTransaction.findMany({
      where: { accountId: account.id },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    db.loyaltyTransaction.count({
      where: { accountId: account.id },
    }),
  ]);

  return c.json({
    success: true,
    data: {
      transactions: transactions.map((tx) => ({ ...tx, points: Number(tx.points) })),
      totalPoints: Number(account.totalPoints),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    },
  });
});

// Own-phone auto-recognition using signed HMAC loyaltyToken (never raw phone alone!)
router.get('/public-rewards', rateLimit({ keyPrefix: 'loy_pub', windowSec: 60, max: 30 }), optionalAuthMiddleware(), async (c) => {
  const restaurantId = c.req.query('restaurantId') || '';
  const loyaltyToken = c.req.query('loyaltyToken') || c.req.header('X-Loyalty-Token') || '';
  const user = c.get('optionalUser') || c.get('user');

  const parsedToken = verifyLoyaltyToken(loyaltyToken);
  const customerId = await activeCustomerId(
    user?.userId || (parsedToken && parsedToken.restaurantId === restaurantId ? parsedToken.customerId : null)
  );

  if (!restaurantId || !customerId) {
    return c.json({ success: true, data: { recognized: false, rewardCodes: [], dishProgress: [], pointsBalance: 0 } });
  }

  const now = new Date();
  const [customer, profile, account, stampConfig, dishRules, codes] = await Promise.all([
    db.customer.findUnique({ where: { id: customerId }, select: { name: true } }),
    db.customerRestaurantProfile.findUnique({
      where: { restaurantId_customerId: { restaurantId, customerId } },
    }),
    db.loyaltyAccount.findUnique({ where: { customerId } }),
    db.stampCardConfig.findUnique({ where: { restaurantId } }),
    db.dishRewardRule.findMany({ where: { restaurantId, isActive: true } }),
    db.rewardCode.findMany({
      where: {
        restaurantId,
        customerId,
        status: 'ACTIVE',
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  const dishCounts =
    profile && typeof profile.dishCounts === 'object' && profile.dishCounts
      ? (profile.dishCounts as Record<string, number>)
      : {};

  return c.json({
    success: true,
    data: {
      recognized: true,
      customerName: customer?.name?.split(' ')[0] || 'Guest',
      visitsCount: profile?.visitsCount || 0,
      totalSpend: Number(profile?.totalSpend || 0),
      stampsCount: profile?.stampsCount || 0,
      stampsRequired: stampConfig?.isActive ? stampConfig.stampsRequired : null,
      pointsBalance: Number(account?.totalPoints || 0),
      rewardCodes: codes.map((rc) => ({
        id: rc.id,
        code: rc.code,
        title: rc.title,
        sourceType: rc.sourceType,
        rewardType: rc.rewardType,
        rewardValue: Number(rc.rewardValue),
        rewardItemId: rc.rewardItemId,
      })),
      dishProgress: dishRules.map((r) => ({
        menuItemId: r.menuItemId,
        current: Number(dishCounts[r.menuItemId] || 0),
        required: r.requiredCount,
      })),
    },
  });
});

// Evaluate rewards (auto-apply, manual FM-XXXX code, Swap, or Remove)
router.post(
  '/preview',
  rateLimit({ keyPrefix: 'loy_prev', windowSec: 60, max: 30 }),
  optionalAuthMiddleware(),
  zValidator(
    'json',
    z.object({
      restaurantId: z.string().min(1),
      loyaltyToken: z.string().optional(),
      rewardCode: z.string().optional(),
      skipAuto: z.boolean().optional(),
      redeemPoints: z.coerce.number().min(0).optional(),
      subtotal: z.coerce.number().min(0),
      items: z.array(z.any()).optional().default([]),
    })
  ),
  async (c) => {
    const body = c.req.valid('json');
    const user = c.get('optionalUser') || c.get('user');
    const parsedToken = verifyLoyaltyToken(body.loyaltyToken);
    const customerId = await activeCustomerId(
      user?.userId || (parsedToken && parsedToken.restaurantId === body.restaurantId ? parsedToken.customerId : null)
    );

    const evalRes = await evaluateCheckoutRewards({
      restaurantId: body.restaurantId,
      customerId,
      items: body.items,
      subtotal: body.subtotal,
      manualRewardCode: body.rewardCode,
      skipAuto: body.skipAuto,
      redeemPoints: body.redeemPoints,
    });

    return c.json({ success: true, data: evalRes });
  }
);

// Dine-In Bill Reward Apply / Swap / Remove
router.post(
  '/apply-to-session',
  optionalAuthMiddleware(),
  zValidator(
    'json',
    z.object({
      sessionId: z.string().min(1),
      loyaltyToken: z.string().optional(),
      rewardCode: z.string().optional(),
      skipAuto: z.boolean().optional(),
      redeemPoints: z.coerce.number().min(0).optional(),
    })
  ),
  async (c) => {
    const body = c.req.valid('json');
    const user = c.get('optionalUser') || c.get('user');
    const guestToken = c.req.header('X-Guest-Token') || '';

    const session = await db.tableSession.findUnique({
      where: { id: body.sessionId },
      include: {
        table: { include: { floor: { include: { branch: true } } } },
        orders: { where: { status: { not: 'CANCELLED' }, gatewayOrderId: null }, include: { items: true } },
      },
    });
    if (!session) return c.json({ success: false, message: 'Session not found' }, 404);

    const isStaff = Boolean(user?.role && ['OWNER', 'MANAGER', 'CASHIER'].includes(user.role) && user.restaurantId === session.table.floor.branch.restaurantId);
    const isGuest = Boolean(guestToken && session.guestToken === guestToken);
    const isCust = Boolean(user?.userId && session.customerId === user.userId);
    if (!isStaff && !isGuest && !isCust) {
      return c.json({ success: false, message: 'Forbidden' }, 403);
    }

    const restaurantId = session.table.floor.branch.restaurantId;
    const items = session.orders.flatMap((o) =>
      o.items.map((it) => ({
        menuItemId: it.menuItemId,
        quantity: it.quantity,
        totalPrice: Number(it.totalPrice),
      }))
    );
    const subtotal = session.orders.reduce((s, o) => s + Number(o.subtotal), 0);

    const parsedToken = verifyLoyaltyToken(body.loyaltyToken);
    const custId = await activeCustomerId(
      parsedToken && parsedToken.restaurantId === restaurantId && parsedToken.customerId === session.customerId
        ? parsedToken.customerId
        : null
    );

    const evalRes = await evaluateCheckoutRewards({
      restaurantId,
      customerId: custId,
      items,
      subtotal,
      manualRewardCode: body.rewardCode,
      skipAuto: body.skipAuto,
      redeemPoints: body.redeemPoints,
    });

    await db.tableSession.update({
      where: { id: session.id },
      data: {
        appliedRewardCodeId: evalRes.appliedRewardCode?.id || null,
        appliedRewardLabel:
          body.skipAuto && !body.rewardCode && !body.redeemPoints
            ? '__SKIPPED__'
            : evalRes.summaryLabel,
        discountAmount: evalRes.discountAmount,
        loyaltyPointsUsed: evalRes.pointsUsed,
      },
    });

    const details = await TableService.getSessionDetails(session.id, {
      userId: user?.userId,
      role: user?.role,
      guestToken,
    });
    const previewTotals = details.previewTotals;

    return c.json({
      success: true,
      data: {
        evaluation: evalRes,
        previewTotals,
      },
    });
  }
);

// Face-to-Face Cashier Lookup in /manager Settle Drawer
router.get('/staff-lookup', authMiddleware(), async (c) => {
  const user = c.get('user');
  const phoneRaw = c.req.query('phone') || '';
  const phone = phoneRaw.replace(/\D/g, '').slice(-10);
  const staff = await db.staff.findUnique({ where: { id: user.userId } });
  if (!staff || !staff.isActive) return c.json({ success: false, message: 'Forbidden' }, 403);
  if (phone.length < 10) return c.json({ success: true, data: { customer: null, rewardCodes: [] } });

  const customer = await db.customer.findUnique({
    where: { phone },
    select: { id: true, name: true, phone: true },
  });
  if (!customer) return c.json({ success: true, data: { customer: null, rewardCodes: [] } });

  const now = new Date();
  const [codes, account] = await Promise.all([
    db.rewardCode.findMany({
      where: {
        restaurantId: staff.restaurantId,
        customerId: customer.id,
        status: 'ACTIVE',
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: { createdAt: 'desc' },
    }),
    db.loyaltyAccount.findUnique({ where: { customerId: customer.id } }),
  ]);

  return c.json({
    success: true,
    data: {
      customer,
      pointsBalance: Number(account?.totalPoints || 0),
      rewardCodes: codes.map((rc) => ({
        id: rc.id,
        code: rc.code,
        title: rc.title,
        rewardType: rc.rewardType,
        rewardValue: Number(rc.rewardValue),
      })),
    },
  });
});

// Customer self-service export. The response identifies its bounded history.
router.get('/me/export', authMiddleware(), async (c) => {
  const user = c.get('user');
  if (user.role) return c.json({ success: false, message: 'Customer account required' }, 403);
  const customer = await db.customer.findFirst({
    where: { id: user.userId, isActive: true },
    select: {
      id: true, name: true, phone: true, email: true, createdAt: true,
      loyaltyAccount: { include: { transactions: { orderBy: { createdAt: 'desc' }, take: 100 } } },
      restaurantProfiles: true,
      rewardCodes: true,
      orders: {
        select: { id: true, restaurantId: true, invoiceNumber: true, type: true, totalAmount: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 200,
      },
    },
  });
  if (!customer) return c.json({ success: false, message: 'Customer not found' }, 404);
  return c.json({
    success: true,
    data: {
      exportedAt: new Date().toISOString(),
      notice: 'Includes up to 100 recent loyalty transactions and 200 recent orders; this is not a complete data export.',
      customer,
    },
  });
});

// Deactivate the profile and revoke refresh sessions; retained records are not erased here.
router.delete('/me', authMiddleware(), async (c) => {
  const user = c.get('user');
  if (user.role) return c.json({ success: false, message: 'Customer account required' }, 403);
  const deactivated = await db.$transaction(async (tx) => {
    const result = await tx.customer.updateMany({
      where: { id: user.userId, isActive: true },
      data: {
        name: 'Deleted Diner',
        phone: `del_${randomUUID()}`,
        email: null,
        passwordHash: null,
        isActive: false,
      },
    });
    if (!result.count) return false;
    await tx.customerSession.deleteMany({ where: { customerId: user.userId } });
    await tx.rewardCode.updateMany({
      where: { customerId: user.userId, status: 'ACTIVE' },
      data: { status: 'EXPIRED' },
    });
    await tx.tableSession.updateMany({
      where: { customerId: user.userId },
      data: { guestName: 'Deleted Diner', guestPhone: null },
    });
    return true;
  });
  if (!deactivated) return c.json({ success: false, message: 'Customer not found' }, 404);
  clearRefreshTokenCookie(c, 'customerRefreshToken');
  clearAccessTokenCookie(c, 'foodmood_token');
  return c.json({ success: true, message: 'Customer profile deactivated and refresh sessions revoked. Other records may be retained.' });
});

export const loyaltyRouter = router;