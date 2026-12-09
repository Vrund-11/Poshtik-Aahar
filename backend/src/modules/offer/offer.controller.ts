import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { db } from '@foodmart/database';
import { authMiddleware } from '../../middleware/auth';
import { TokenPayload } from '../../lib/jwt';
import { evaluateActiveOffers } from '../../lib/offerEngine';

const offerRouter = new Hono();

const createOfferSchema = z.object({
  title: z.string().min(2),
  discountType: z.enum(['PERCENT', 'FLAT', 'FREE_ITEM']),
  discountValue: z.coerce.number().min(0),
  minOrderAmt: z.coerce.number().min(0).optional().default(0),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).optional().default([]),
  startTime: z.string().optional().nullable(),
  endTime: z.string().optional().nullable(),
  categoryId: z.string().optional().nullable(),
  menuItemId: z.string().optional().nullable(),
  rewardItemId: z.string().optional().nullable(),
  rewardLabel: z.string().optional().nullable(),
  isActive: z.boolean().optional().default(true),
});

const createComboSchema = z.object({
  name: z.string().min(2),
  comboPrice: z.coerce.number().positive(),
  originalPrice: z.coerce.number().positive(),
  itemIds: z.array(z.string().min(1)).min(2),
  isActive: z.boolean().optional().default(true),
});

async function getAuthorizedStaff(userId: string) {
  return db.staff.findUnique({
    where: { id: userId },
    select: { restaurantId: true, role: true, isActive: true },
  });
}

// Public storefront feed of active offers & combos for guests
offerRouter.get('/restaurant/:restaurantId/public', async (c) => {
  const restaurantId = c.req.param('restaurantId') || '';
  const [offers, combos, stampConfig, tierConfig] = await Promise.all([
    db.offer.findMany({ where: { restaurantId, isActive: true }, orderBy: { createdAt: 'desc' } }),
    db.comboBundle.findMany({ where: { restaurantId, isActive: true }, orderBy: { createdAt: 'desc' } }),
    db.stampCardConfig.findUnique({ where: { restaurantId } }),
    db.tierConfig.findUnique({ where: { restaurantId } }),
  ]);

  const evaluated = evaluateActiveOffers(offers, [], 999999);

  // Hydrate combo items for 1-tap add
  const allComboItemIds = Array.from(new Set(combos.flatMap((cb) => cb.itemIds)));
  const comboItems =
    allComboItemIds.length > 0
      ? await db.menuItem.findMany({
          where: { id: { in: allComboItemIds }, isAvailable: true },
          select: { id: true, name: true, price: true, isVeg: true },
        })
      : [];
  const itemMap = new Map(comboItems.map((i) => [i.id, i]));

  return c.json({
    success: true,
    data: {
      activeOffers: evaluated.activeOffers.map((o: any) => ({
        ...o,
        discountValue: Number(o.discountValue),
        minOrderAmt: Number(o.minOrderAmt),
      })),
      itemBadges: evaluated.itemBadges,
      globalBanners: evaluated.globalBanners,
      combos: combos.map((cb) => ({
        ...cb,
        comboPrice: Number(cb.comboPrice),
        originalPrice: Number(cb.originalPrice),
        items: cb.itemIds
          .map((id) => itemMap.get(id))
          .filter(Boolean)
          .map((it: any) => ({ ...it, price: Number(it.price) })),
      })),
      stampCard: stampConfig?.isActive ? stampConfig : null,
      tiers: tierConfig?.isActive ? tierConfig : null,
    },
  });
});

// Staff Offer Management
offerRouter.get('/', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await getAuthorizedStaff(user.userId);
  if (!staff || !staff.isActive) return c.json({ success: false, message: 'Forbidden' }, 403);

  const [offers, combos] = await Promise.all([
    db.offer.findMany({ where: { restaurantId: staff.restaurantId }, orderBy: { createdAt: 'desc' } }),
    db.comboBundle.findMany({ where: { restaurantId: staff.restaurantId }, orderBy: { createdAt: 'desc' } }),
  ]);

  return c.json({
    success: true,
    data: {
      offers: offers.map((o) => ({
        ...o,
        discountValue: Number(o.discountValue),
        minOrderAmt: Number(o.minOrderAmt),
      })),
      combos: combos.map((cb) => ({
        ...cb,
        comboPrice: Number(cb.comboPrice),
        originalPrice: Number(cb.originalPrice),
      })),
    },
  });
});

offerRouter.post('/', authMiddleware(), zValidator('json', createOfferSchema), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await getAuthorizedStaff(user.userId);
  if (!staff || !staff.isActive || !['OWNER', 'MANAGER'].includes(staff.role)) {
    return c.json({ success: false, message: 'Forbidden' }, 403);
  }
  const body = c.req.valid('json');
  const created = await db.offer.create({
    data: { ...body, restaurantId: staff.restaurantId },
  });
  return c.json({ success: true, data: created });
});

offerRouter.patch('/:id', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await getAuthorizedStaff(user.userId);
  if (!staff || !staff.isActive || !['OWNER', 'MANAGER'].includes(staff.role)) {
    return c.json({ success: false, message: 'Forbidden' }, 403);
  }
  const id = c.req.param('id') || '';
  const body = await c.req.json();
  const updated = await db.offer.updateMany({
    where: { id, restaurantId: staff.restaurantId },
    data: { isActive: body.isActive },
  });
  return c.json({ success: true, data: updated });
});

offerRouter.delete('/:id', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await getAuthorizedStaff(user.userId);
  if (!staff || !staff.isActive || !['OWNER', 'MANAGER'].includes(staff.role)) {
    return c.json({ success: false, message: 'Forbidden' }, 403);
  }
  const id = c.req.param('id') || '';
  await db.offer.deleteMany({ where: { id, restaurantId: staff.restaurantId } });
  return c.json({ success: true, message: 'Offer deleted' });
});

// Combos + 60-day co-occurrence Smart Combo Generator
offerRouter.post('/combos', authMiddleware(), zValidator('json', createComboSchema), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await getAuthorizedStaff(user.userId);
  if (!staff || !staff.isActive || !['OWNER', 'MANAGER'].includes(staff.role)) {
    return c.json({ success: false, message: 'Forbidden' }, 403);
  }
  const body = c.req.valid('json');
  const created = await db.comboBundle.create({
    data: { ...body, restaurantId: staff.restaurantId },
  });
  return c.json({ success: true, data: created });
});

offerRouter.delete('/combos/:id', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await getAuthorizedStaff(user.userId);
  if (!staff || !staff.isActive || !['OWNER', 'MANAGER'].includes(staff.role)) {
    return c.json({ success: false, message: 'Forbidden' }, 403);
  }
  const id = c.req.param('id') || '';
  await db.comboBundle.deleteMany({ where: { id, restaurantId: staff.restaurantId } });
  return c.json({ success: true, message: 'Combo deleted' });
});

offerRouter.post('/combos/suggest', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await getAuthorizedStaff(user.userId);
  if (!staff || !staff.isActive) return c.json({ success: false, message: 'Forbidden' }, 403);

  const since = new Date(Date.now() - 60 * 86400 * 1000);
  const recentOrders = await db.order.findMany({
    where: {
      restaurantId: staff.restaurantId,
      status: { not: 'CANCELLED' },
      createdAt: { gte: since },
    },
    select: {
      items: { select: { menuItemId: true, name: true, unitPrice: true } },
    },
    take: 500,
  });

  const pairCount = new Map<string, { a: any; b: any; count: number }>();
  for (const ord of recentOrders) {
    const uniq = Array.from(new Map(ord.items.map((i) => [i.menuItemId, i])).values());
    for (let i = 0; i < uniq.length; i++) {
      for (let j = i + 1; j < uniq.length; j++) {
        const [first, second] = uniq[i].menuItemId < uniq[j].menuItemId ? [uniq[i], uniq[j]] : [uniq[j], uniq[i]];
        const key = `${first.menuItemId}::${second.menuItemId}`;
        const prev = pairCount.get(key) || { a: first, b: second, count: 0 };
        prev.count++;
        pairCount.set(key, prev);
      }
    }
  }

  const suggestions = Array.from(pairCount.values())
    .sort((x, y) => y.count - x.count)
    .slice(0, 5)
    .map((p) => {
      const original = Number(p.a.unitPrice) + Number(p.b.unitPrice);
      return {
        name: `${p.a.name} + ${p.b.name}`,
        itemIds: [p.a.menuItemId, p.b.menuItemId],
        coOccurrences: p.count,
        originalPrice: original,
        suggestedComboPrice: Math.round(original * 0.9),
      };
    });

  return c.json({ success: true, data: suggestions });
});

export { offerRouter };
