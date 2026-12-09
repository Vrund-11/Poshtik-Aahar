import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { db } from '@foodmart/database';
import { authMiddleware } from '../../middleware/auth';
import { rateLimit } from '../../middleware/rateLimit';
import { TokenPayload } from '../../lib/jwt';

const crmRouter = new Hono();

export function resolveCustomerTier(
  visitsCount: number,
  tierConfig: {
    isActive: boolean;
    silverMinVisits: number;
    silverDiscount: any;
    goldMinVisits: number;
    goldDiscount: any;
    platMinVisits: number;
    platDiscount: any;
  } | null
): { tier: 'PLATINUM' | 'GOLD' | 'SILVER' | null; discountPercent: number } {
  if (!tierConfig || !tierConfig.isActive) return { tier: null, discountPercent: 0 };
  if (visitsCount >= tierConfig.platMinVisits) {
    return { tier: 'PLATINUM', discountPercent: Number(tierConfig.platDiscount) };
  }
  if (visitsCount >= tierConfig.goldMinVisits) {
    return { tier: 'GOLD', discountPercent: Number(tierConfig.goldDiscount) };
  }
  if (visitsCount >= tierConfig.silverMinVisits) {
    return { tier: 'SILVER', discountPercent: Number(tierConfig.silverDiscount) };
  }
  return { tier: null, discountPercent: 0 };
}

// Guest Returning Profile + "Welcome back + Your usual" (rate-limited & PII-minimized)
crmRouter.get(
  '/guest-profile',
  rateLimit({ keyPrefix: 'crm_guest', windowSec: 60, max: 20 }),
  async (c) => {
    const restaurantId = c.req.query('restaurantId') || '';
    const phoneRaw = c.req.query('phone') || '';
    const phone = phoneRaw.replace(/\D/g, '').slice(-10);

    if (!restaurantId || phone.length < 10) {
      return c.json({ success: true, data: null });
    }

    const customer = await db.customer.findUnique({ where: { phone } });
    if (!customer) {
      return c.json({ success: true, data: null });
    }

    const [profile, tierConfig, stampConfig, recentOrders] = await Promise.all([
      db.customerRestaurantProfile.findUnique({
        where: { restaurantId_customerId: { restaurantId, customerId: customer.id } },
      }),
      db.tierConfig.findUnique({ where: { restaurantId } }),
      db.stampCardConfig.findUnique({ where: { restaurantId } }),
      db.order.findMany({
        where: { restaurantId, customerId: customer.id, status: { not: 'CANCELLED' } },
        select: {
          items: { select: { menuItemId: true, name: true, unitPrice: true, quantity: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
    ]);

    const itemCounts = new Map<string, { menuItemId: string; name: string; price: number; count: number }>();
    for (const ord of recentOrders) {
      for (const it of ord.items) {
        const prev = itemCounts.get(it.menuItemId) || {
          menuItemId: it.menuItemId,
          name: it.name,
          price: Number(it.unitPrice),
          count: 0,
        };
        prev.count += it.quantity;
        itemCounts.set(it.menuItemId, prev);
      }
    }

    const usualItems = Array.from(itemCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 2);

    const visitsCount = profile?.visitsCount || 0;
    const tierInfo = resolveCustomerTier(visitsCount, tierConfig);
    const firstName = customer.name.trim().split(/\s+/)[0] || 'Guest';

    return c.json({
      success: true,
      data: {
        customerName: firstName,
        visitsCount,
        tier: tierInfo.tier,
        tierDiscountPercent: tierInfo.discountPercent,
        stampsCount: profile?.stampsCount || 0,
        stampsRequired: stampConfig?.isActive ? stampConfig.stampsRequired : null,
        rewardType: stampConfig?.rewardType || null,
        usualItems,
      },
    });
  }
);

// Staff: Get & Update Tier + Stamp Card configs
crmRouter.get('/config', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await db.staff.findUnique({ where: { id: user.userId } });
  if (!staff || !staff.isActive) return c.json({ success: false, message: 'Forbidden' }, 403);

  const [tierConfig, stampConfig] = await Promise.all([
    db.tierConfig.findUnique({ where: { restaurantId: staff.restaurantId } }),
    db.stampCardConfig.findUnique({ where: { restaurantId: staff.restaurantId } }),
  ]);

  return c.json({ success: true, data: { tierConfig, stampCardConfig: stampConfig } });
});

crmRouter.patch(
  '/config',
  authMiddleware(),
  zValidator(
    'json',
    z.object({
      tierConfig: z
        .object({
          silverMinVisits: z.coerce.number().int().min(1),
          silverDiscount: z.coerce.number().min(0).max(50),
          goldMinVisits: z.coerce.number().int().min(2),
          goldDiscount: z.coerce.number().min(0).max(50),
          platMinVisits: z.coerce.number().int().min(3),
          platDiscount: z.coerce.number().min(0).max(50),
          isActive: z.boolean(),
        })
        .optional(),
      stampCardConfig: z
        .object({
          stampsRequired: z.coerce.number().int().min(2).max(30),
          rewardType: z.enum(['FREE_ITEM', 'FLAT_OFF', 'PERCENT_OFF']),
          rewardValue: z.coerce.number().min(0),
          expiryDays: z.coerce.number().int().min(7).max(365),
          isActive: z.boolean(),
        })
        .optional(),
    })
  ),
  async (c) => {
    const user = c.get('user') as TokenPayload;
    const staff = await db.staff.findUnique({ where: { id: user.userId } });
    if (!staff || !staff.isActive || !['OWNER', 'MANAGER'].includes(staff.role)) {
      return c.json({ success: false, message: 'Forbidden' }, 403);
    }
    const body = c.req.valid('json');

    let updatedTier = null;
    if (body.tierConfig) {
      updatedTier = await db.tierConfig.upsert({
        where: { restaurantId: staff.restaurantId },
        update: body.tierConfig,
        create: { restaurantId: staff.restaurantId, ...body.tierConfig },
      });
    }

    let updatedStamp = null;
    if (body.stampCardConfig) {
      updatedStamp = await db.stampCardConfig.upsert({
        where: { restaurantId: staff.restaurantId },
        update: body.stampCardConfig,
        create: { restaurantId: staff.restaurantId, ...body.stampCardConfig },
      });
    }

    return c.json({ success: true, data: { tierConfig: updatedTier, stampCardConfig: updatedStamp } });
  }
);

// Staff: Segmented Customers & 30/60/90d Win-Back links
crmRouter.get('/customers', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await db.staff.findUnique({
    where: { id: user.userId },
    include: { restaurant: { select: { id: true, name: true } } },
  });
  if (!staff || !staff.isActive || !['OWNER', 'MANAGER'].includes(staff.role)) {
    return c.json({ success: false, message: 'Forbidden' }, 403);
  }

  const segment = c.req.query('segment') || 'ALL';
  const now = Date.now();
  const minDaysMap: Record<string, number> = {
    DORMANT_30: 30,
    DORMANT_60: 60,
    DORMANT_90: 90,
  };

  const [profiles, tierConfig] = await Promise.all([
    db.customerRestaurantProfile.findMany({
      where: { restaurantId: staff.restaurantId },
      include: { customer: { select: { id: true, name: true, phone: true } } },
      orderBy: { lastVisitAt: 'desc' },
    }),
    db.tierConfig.findUnique({ where: { restaurantId: staff.restaurantId } }),
  ]);

  const rows = profiles
    .map((p) => {
      const daysSince = Math.floor((now - p.lastVisitAt.getTime()) / 86400000);
      const tier = resolveCustomerTier(p.visitsCount, tierConfig);
      const waText = encodeURIComponent(
        `Hi ${p.customer.name}, we miss you at ${staff.restaurant.name}! Show this message on your next visit for a special welcome-back treat.`
      );
      return {
        id: p.id,
        customerId: p.customerId,
        name: p.customer.name,
        phone: p.customer.phone,
        visitsCount: p.visitsCount,
        totalSpend: Number(p.totalSpend),
        stampsCount: p.stampsCount,
        daysSinceLastVisit: daysSince,
        lastVisitAt: p.lastVisitAt,
        tier: tier.tier,
        waUrl: `https://wa.me/91${p.customer.phone.replace(/\D/g, '').slice(-10)}?text=${waText}`,
      };
    })
    .filter((r) => {
      if (segment === 'ACTIVE') return r.daysSinceLastVisit < 30;
      const minD = minDaysMap[segment];
      if (minD) return r.daysSinceLastVisit >= minD;
      return true;
    });

  return c.json({ success: true, data: rows });
});

export { crmRouter };

// Dish Punch Reward Rules ("Order 4x -> 5th Free")
crmRouter.get('/dish-rules', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await db.staff.findUnique({ where: { id: user.userId } });
  if (!staff || !staff.isActive) return c.json({ success: false, message: 'Forbidden' }, 403);
  const rules = await db.dishRewardRule.findMany({
    where: { restaurantId: staff.restaurantId },
    orderBy: { createdAt: 'desc' },
  });
  return c.json({
    success: true,
    data: rules.map((r) => ({ ...r, rewardValue: r.rewardValue ? Number(r.rewardValue) : null })),
  });
});

crmRouter.post(
  '/dish-rules',
  authMiddleware(),
  zValidator(
    'json',
    z.object({
      menuItemId: z.string().min(1),
      requiredCount: z.coerce.number().int().min(2).max(20).default(4),
      rewardType: z.enum(['FREE_ITEM', 'FLAT', 'PERCENT']).default('FREE_ITEM'),
      rewardItemId: z.string().optional().nullable(),
      rewardValue: z.coerce.number().min(0).optional().nullable(),
    })
  ),
  async (c) => {
    const user = c.get('user') as TokenPayload;
    const staff = await db.staff.findUnique({ where: { id: user.userId } });
    if (!staff || !staff.isActive || !['OWNER', 'MANAGER'].includes(staff.role)) {
      return c.json({ success: false, message: 'Forbidden' }, 403);
    }
    const body = c.req.valid('json');
    const rule = await db.dishRewardRule.upsert({
      where: {
        restaurantId_menuItemId: { restaurantId: staff.restaurantId, menuItemId: body.menuItemId },
      },
      update: {
        requiredCount: body.requiredCount,
        rewardType: body.rewardType,
        rewardItemId: body.rewardItemId || body.menuItemId,
        rewardValue: body.rewardValue ?? null,
        isActive: true,
      },
      create: {
        restaurantId: staff.restaurantId,
        menuItemId: body.menuItemId,
        requiredCount: body.requiredCount,
        rewardType: body.rewardType,
        rewardItemId: body.rewardItemId || body.menuItemId,
        rewardValue: body.rewardValue ?? null,
        isActive: true,
      },
    });
    return c.json({ success: true, data: rule });
  }
);

crmRouter.delete('/dish-rules/:id', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await db.staff.findUnique({ where: { id: user.userId } });
  if (!staff || !staff.isActive || !['OWNER', 'MANAGER'].includes(staff.role)) {
    return c.json({ success: false, message: 'Forbidden' }, 403);
  }
  await db.dishRewardRule.deleteMany({
    where: { id: c.req.param('id'), restaurantId: staff.restaurantId },
  });
  return c.json({ success: true, message: 'Dish rule deleted' });
});
