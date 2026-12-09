import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { db } from '@foodmart/database';
import { authMiddleware } from '../../middleware/auth';
import { TokenPayload } from '../../lib/jwt';
import { InventoryService } from './inventory.service';

const inventoryRouter = new Hono();

async function resolveStaff(userId: string) {
  return db.staff.findUnique({
    where: { id: userId },
    select: { restaurantId: true, role: true, isActive: true },
  });
}

inventoryRouter.get('/materials', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await resolveStaff(user.userId);
  if (!staff || !staff.isActive) return c.json({ success: false, message: 'Forbidden' }, 403);

  const materials = await db.rawMaterial.findMany({
    where: { restaurantId: staff.restaurantId },
    orderBy: { name: 'asc' },
  });

  const data = materials.map((m) => ({
    ...m,
    currentStock: Number(m.currentStock),
    minAlertQty: Number(m.minAlertQty),
    costPerUnit: Number(m.costPerUnit),
    isLowStock: Number(m.currentStock) <= Number(m.minAlertQty),
  }));

  return c.json({ success: true, data });
});

inventoryRouter.post(
  '/materials',
  authMiddleware(),
  zValidator(
    'json',
    z.object({
      name: z.string().min(1),
      unit: z.string().min(1),
      currentStock: z.coerce.number().min(0).default(0),
      minAlertQty: z.coerce.number().min(0).default(0),
      costPerUnit: z.coerce.number().min(0).default(0),
      supplierName: z.string().optional(),
    })
  ),
  async (c) => {
    const user = c.get('user') as TokenPayload;
    const staff = await resolveStaff(user.userId);
    if (!staff || !staff.isActive || !['OWNER', 'MANAGER'].includes(staff.role)) {
      return c.json({ success: false, message: 'Forbidden' }, 403);
    }
    const body = c.req.valid('json');
    const created = await db.rawMaterial.create({
      data: { ...body, restaurantId: staff.restaurantId },
    });
    return c.json({ success: true, data: created });
  }
);

inventoryRouter.post(
  '/materials/:id/adjust',
  authMiddleware(),
  zValidator(
    'json',
    z.object({
      deltaQty: z.coerce.number(),
      reason: z.enum(['PURCHASE', 'WASTAGE', 'ADJUSTMENT']),
      note: z.string().optional(),
    })
  ),
  async (c) => {
    const user = c.get('user') as TokenPayload;
    const staff = await resolveStaff(user.userId);
    if (!staff || !staff.isActive || !['OWNER', 'MANAGER', 'CHEF'].includes(staff.role)) {
      return c.json({ success: false, message: 'Forbidden' }, 403);
    }
    const id = c.req.param('id') || '';
    const body = c.req.valid('json');

    const material = await db.rawMaterial.findFirst({
      where: { id, restaurantId: staff.restaurantId },
    });
    if (!material) return c.json({ success: false, message: 'Material not found' }, 404);

    const signedDelta = body.reason === 'PURCHASE' ? Math.abs(body.deltaQty) : body.reason === 'WASTAGE' ? -Math.abs(body.deltaQty) : body.deltaQty;

    const updated = await db.$transaction(async (tx) => {
      const m = await tx.rawMaterial.update({
        where: { id },
        data: { currentStock: { increment: signedDelta } },
      });
      await tx.stockMovement.create({
        data: {
          rawMaterialId: id,
          deltaQty: signedDelta,
          reason: body.reason,
          referenceId: body.note || null,
        },
      });
      return m;
    });

    return c.json({
      success: true,
      data: { ...updated, currentStock: Number(updated.currentStock) },
    });
  }
);

inventoryRouter.delete('/materials/:id', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await resolveStaff(user.userId);
  if (!staff || !staff.isActive || !['OWNER', 'MANAGER'].includes(staff.role)) {
    return c.json({ success: false, message: 'Forbidden' }, 403);
  }
  const id = c.req.param('id') || '';
  await db.rawMaterial.deleteMany({ where: { id, restaurantId: staff.restaurantId } });
  return c.json({ success: true });
});

inventoryRouter.get('/recipes/:menuItemId', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await resolveStaff(user.userId);
  if (!staff || !staff.isActive) return c.json({ success: false, message: 'Forbidden' }, 403);

  const menuItemId = c.req.param('menuItemId') || '';
  const recipes = await db.menuItemRecipe.findMany({
    where: { menuItemId, rawMaterial: { restaurantId: staff.restaurantId } },
    include: { rawMaterial: true },
  });

  return c.json({
    success: true,
    data: recipes.map((r) => ({
      id: r.id,
      rawMaterialId: r.rawMaterialId,
      materialName: r.rawMaterial.name,
      unit: r.rawMaterial.unit,
      qtyPerServing: Number(r.qtyPerServing),
    })),
  });
});

inventoryRouter.put(
  '/recipes/:menuItemId',
  authMiddleware(),
  zValidator(
    'json',
    z.object({
      ingredients: z.array(
        z.object({
          rawMaterialId: z.string().min(1),
          qtyPerServing: z.coerce.number().positive(),
        })
      ),
    })
  ),
  async (c) => {
    const user = c.get('user') as TokenPayload;
    const staff = await resolveStaff(user.userId);
    if (!staff || !staff.isActive || !['OWNER', 'MANAGER'].includes(staff.role)) {
      return c.json({ success: false, message: 'Forbidden' }, 403);
    }
    const menuItemId = c.req.param('menuItemId') || '';
    const { ingredients } = c.req.valid('json');

    await db.$transaction(async (tx) => {
      await tx.menuItemRecipe.deleteMany({ where: { menuItemId } });
      if (ingredients.length > 0) {
        await tx.menuItemRecipe.createMany({
          data: ingredients.map((ing) => ({
            menuItemId,
            rawMaterialId: ing.rawMaterialId,
            qtyPerServing: ing.qtyPerServing,
          })),
        });
      }
    });

    return c.json({ success: true, message: 'Recipe saved' });
  }
);

inventoryRouter.get('/forecast', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const staff = await resolveStaff(user.userId);
  if (!staff || !staff.isActive) return c.json({ success: false, message: 'Forbidden' }, 403);

  const data = await InventoryService.getTomorrowPrepForecast(staff.restaurantId);
  return c.json({ success: true, data });
});

export { inventoryRouter };
