import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import crypto from 'crypto';

import { db, Prisma } from '@foodmart/database';
import {
  branchSchema,
  floorSchema,
  tableSchema,
  menuCategorySchema,
  menuItemSchema,
  createStaffSchema,
  updateStaffSchema,
  taxConfigSchema,
  loyaltyConfigSchema,
  updateRestaurantProfileSchema,
  hasStaffPermission,
  ROLE_PERMISSION_TEMPLATES,
  onboardingSetupSchema,
  StaffPermissionKey,
  isValidSafeImageUrl
} from '@foodmart/shared';
import { authMiddleware } from '../../middleware/auth';
import { rbacMiddleware } from '../../middleware/rbac';
import { rateLimit } from '../../middleware/rateLimit';
import { getIstDayRange, getIstWindowStart } from '../../lib/dateIst';
import { refundHasRecognizedSale, refundIsLateCapture, refundSaleOrderSelect } from '../table/table.repository';
import { hashPassword } from '../../lib/password';
import { env } from '../../config/env';
import { redis } from '../../config/redis';
import { publish } from '../../lib/sse';
import { generateUniqueTableShortCode, ensureTablesHaveShortCodes } from '../../lib/tableCodes';
import { uploadToR2, deleteFromR2, validateImageMagicBytes } from '../../lib/r2';
import { BillingService } from '../billing/billing.service';
import { encryptSecret } from '../../lib/crypto';
import { generateRestaurantExportWorkbook } from './export.service';
import { getOnboardingReadiness } from './onboarding.service';
import { getPublicVapidKey } from '../../lib/push';
import { auditModifierConfiguration } from '../../lib/modifierAudit';
import {
  commitImportedMenu,
  extractMenuFromImage,
  extractMenuFromMedia,
  getOrCreateMainMenuId,
  importedMenuSchema,
  MAX_MENU_IMAGE_BYTES,
  MAX_MENU_PDF_BYTES,
  MenuImportError,
  parseUniversalMenuInput,
  resolveBatchMenuPhotos,
  searchWikimediaFoodImages,
} from './menuImport.service';

const router = new Hono();

// Global protection for restaurant staff
router.use('*', authMiddleware());
router.use('*', rbacMiddleware(['OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'CHEF']));

// Context middleware to get restaurantId & enforce granular role access
router.use('*', async (c, next) => {
  const user = c.get('user');

  const staff = await db.staff.findUnique({
    where: { id: user.userId },
    include: {
      restaurant: {
        select: { id: true, rolePermissions: true },
      },
    },
  });

  if (!staff || !staff.isActive) {
    c.status(403);
    return c.json({ success: false, message: 'Forbidden: Staff account is inactive or not found' });
  }

  const path = c.req.path;
  const method = c.req.method;
  if (staff.mustChangePassword && !(user as any).impersonatedBy) {
    return c.json({ success: false, message: 'Change your temporary password before opening the owner workspace' }, 403);
  }
  const hasPerm = (perm: StaffPermissionKey) =>
    hasStaffPermission(
      staff.role,
      perm,
      staff.restaurant?.rolePermissions,
      staff.permissionsOverride
    );

  const isStaffOperationalRead =
    method === 'GET' &&
    (path.endsWith('/branches') ||
      (path.includes('/branches/') && path.endsWith('/floors')) ||
      (path.includes('/floors/') && path.endsWith('/tables')) ||
      path.endsWith('/menus/categories') ||
      path.endsWith('/tax') ||
      path.endsWith('/profile') ||
      path.endsWith('/push/vapid-public-key'));
  const isStaffPushSubscribe = method === 'POST' && path.endsWith('/push/subscribe');
  const isAllowedByPerm =
    (method === 'PATCH' && /\/tables\/[^/]+$/.test(path) && hasPerm('FLOOR')) ||
    ((path.includes('/menus/categories/') || path.includes('/menus/items/')) &&
      ['PATCH', 'POST'].includes(method) &&
      hasPerm('MENU_TOGGLE')) ||
    (method === 'GET' && (path.endsWith('/analytics') || path.endsWith('/export')) && hasPerm('REPORTS'));

  if (staff.role !== 'OWNER' && !isStaffOperationalRead && !isStaffPushSubscribe && !isAllowedByPerm) {
    c.status(403);
    return c.json({ success: false, message: 'Forbidden: Insufficient permissions' });
  }

  if ((user as any).impersonatedBy && method === 'PATCH' && path.endsWith('/payment-gateway')) {
    c.status(403);
    return c.json({ success: false, message: 'Forbidden during Admin support impersonation session' });
  }

  c.set('restaurantId' as any, staff.restaurantId);
  await next();
});

// Helper to get active menu ID for cache invalidation
async function getMenuId(restaurantId: string): Promise<string> {
  let menu = await db.menu.findFirst({
    where: { restaurantId, isActive: true },
  });
  if (!menu) {
    menu = await db.menu.create({
      data: { restaurantId, name: 'Main Menu', isActive: true },
    });
  }
  return menu.id;
}

// Helper to invalidate menu cache
async function invalidateMenuCache(restaurantId: string) {
  try {
    await redis.del(`menu:${restaurantId}`);
    publish(`restaurant:${restaurantId}`, 'MENU_UPDATED', { restaurantId });
    publish(`menu:${restaurantId}`, 'MENU_UPDATED', { restaurantId });
  } catch (err) {
    console.error('Failed to invalidate menu cache:', err);
  }
}

// ─────────────────────────────────────────────
// BRANCH ENDPOINTS
// ─────────────────────────────────────────────

router.get('/branches', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const branches = await db.branch.findMany({
    where: { restaurantId },
    orderBy: { createdAt: 'desc' },
  });
  return c.json({ success: true, data: branches });
});

router.post('/branches', zValidator('json', branchSchema), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const body = c.req.valid('json');
  try {
    await BillingService.assertFeatureEnabled(restaurantId, 'MULTI_BRANCH');
  } catch (err: any) {
    c.status(403);
    return c.json({ success: false, message: err.message });
  }

  const branch = await db.branch.create({
    data: {
      restaurantId,
      name: body.name,
      address: body.address,
      phone: body.phone,
      isActive: body.isActive,
    },
  });

  return c.json({ success: true, message: 'Branch created successfully', data: branch });
});

router.patch('/branches/:id', zValidator('json', branchSchema.partial()), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');
  const body = c.req.valid('json');

  const branch = await db.branch.findFirst({
    where: { id, restaurantId },
  });

  if (!branch) {
    c.status(404);
    return c.json({ success: false, message: 'Branch not found or unauthorized' });
  }

  const updated = await db.branch.update({
    where: { id },
    data: body,
  });

  return c.json({ success: true, message: 'Branch updated successfully', data: updated });
});

router.delete('/branches/:id', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');

  const branch = await db.branch.findFirst({
    where: { id, restaurantId },
  });

  if (!branch) {
    c.status(404);
    return c.json({ success: false, message: 'Branch not found or unauthorized' });
  }

  // Deactivate instead of deleting
  const updated = await db.branch.update({
    where: { id },
    data: { isActive: false },
  });

  return c.json({ success: true, message: 'Branch deactivated successfully', data: updated });
});

// ─────────────────────────────────────────────
// FLOOR ENDPOINTS
// ─────────────────────────────────────────────

router.get('/branches/:branchId/floors', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const branchId = c.req.param('branchId');

  const branch = await db.branch.findFirst({
    where: { id: branchId, restaurantId },
  });

  if (!branch) {
    c.status(404);
    return c.json({ success: false, message: 'Branch not found or unauthorized' });
  }

  const floors = await db.floor.findMany({
    where: { branchId },
    orderBy: { sortOrder: 'asc' },
  });

  return c.json({ success: true, data: floors });
});

router.post('/branches/:branchId/floors', zValidator('json', floorSchema), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const branchId = c.req.param('branchId');
  const body = c.req.valid('json');

  const branch = await db.branch.findFirst({
    where: { id: branchId, restaurantId },
  });

  if (!branch) {
    c.status(404);
    return c.json({ success: false, message: 'Branch not found or unauthorized' });
  }

  const floor = await db.floor.create({
    data: {
      branchId,
      name: body.name,
      sortOrder: body.sortOrder,
    },
  });

  return c.json({ success: true, message: 'Floor created successfully', data: floor });
});

router.patch('/floors/:id', zValidator('json', floorSchema.partial()), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');
  const body = c.req.valid('json');

  const floor = await db.floor.findFirst({
    where: {
      id,
      branch: { restaurantId },
    },
  });

  if (!floor) {
    c.status(404);
    return c.json({ success: false, message: 'Floor not found or unauthorized' });
  }

  const updated = await db.floor.update({
    where: { id },
    data: body,
  });

  return c.json({ success: true, message: 'Floor updated successfully', data: updated });
});

router.delete('/floors/:id', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');

  const floor = await db.floor.findFirst({
    where: {
      id,
      branch: { restaurantId },
    },
  });

  if (!floor) {
    c.status(404);
    return c.json({ success: false, message: 'Floor not found or unauthorized' });
  }

  await db.floor.delete({
    where: { id },
  });

  return c.json({ success: true, message: 'Floor deleted successfully' });
});

// ─────────────────────────────────────────────
// TABLE ENDPOINTS
// ─────────────────────────────────────────────

router.get('/floors/:floorId/tables', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const floorId = c.req.param('floorId');

  const floor = await db.floor.findFirst({
    where: {
      id: floorId,
      branch: { restaurantId },
    },
  });

  if (!floor) {
    c.status(404);
    return c.json({ success: false, message: 'Floor not found or unauthorized' });
  }

  const tables = await db.table.findMany({
    where: { floorId },
    orderBy: { number: 'asc' },
  });

  const hydrated = await ensureTablesHaveShortCodes(tables);
  return c.json({ success: true, data: hydrated });
});

router.post('/floors/:floorId/tables', zValidator('json', tableSchema), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const floorId = c.req.param('floorId');
  const body = c.req.valid('json');
  try {
    await BillingService.assertTableCapForRestaurant(restaurantId);
  } catch (err: any) {
    c.status(403);
    return c.json({ success: false, message: err.message });
  }

  const floor = await db.floor.findFirst({
    where: {
      id: floorId,
      branch: { restaurantId },
    },
  });

  if (!floor) {
    c.status(404);
    return c.json({ success: false, message: 'Floor not found or unauthorized' });
  }

  // Check unique table number on floor
  const existingTable = await db.table.findUnique({
    where: {
      floorId_number: {
        floorId,
        number: body.number,
      },
    },
  });

  if (existingTable) {
    c.status(400);
    return c.json({ success: false, message: `Table number ${body.number} already exists on this floor` });
  }

  const shortCode = await generateUniqueTableShortCode();
  const table = await db.table.create({
    data: {
      floorId,
      number: body.number,
      capacity: body.capacity,
      shortCode,
      isActive: body.isActive,
    },
  });

  return c.json({ success: true, message: 'Table created successfully', data: table });
});

router.patch('/tables/:id', zValidator('json', tableSchema.partial()), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');
  const body = c.req.valid('json');

  const table = await db.table.findFirst({
    where: {
      id,
      floor: {
        branch: { restaurantId },
      },
    },
  });

  if (!table) {
    c.status(404);
    return c.json({ success: false, message: 'Table not found or unauthorized' });
  }

  // If changing table number, verify uniqueness on that floor
  if (body.number && body.number !== table.number) {
    const existingTable = await db.table.findUnique({
      where: {
        floorId_number: {
          floorId: table.floorId,
          number: body.number,
        },
      },
    });

    if (existingTable) {
      c.status(400);
      return c.json({ success: false, message: `Table number ${body.number} already exists on this floor` });
    }
  }

  const result = await db.$transaction(async (tx) => {
    // Serialize administrative resets for this table. Billable sessions must use checkout.
    await tx.$queryRaw`SELECT id FROM "Table" WHERE id = ${id} FOR UPDATE`;
    const activeSessions = await tx.tableSession.findMany({
      where: { tableId: id, status: { not: 'CLOSED' } },
      select: { id: true },
    });
    if (activeSessions.length && (body.status === 'AVAILABLE' || body.isActive === false)) {
      const sessionIds = activeSessions.map((session) => session.id);
      const [orders, payments, billPayments] = await Promise.all([
        tx.order.count({ where: { sessionId: { in: sessionIds } } }),
        tx.sessionPayment.count({ where: { sessionId: { in: sessionIds } } }),
        tx.billPayment.count({ where: { sessionId: { in: sessionIds } } }),
      ]);
      if (orders || payments || billPayments) return { conflict: true as const };
    }
    const tbl = await tx.table.update({ where: { id }, data: body });
    if (body.status === 'AVAILABLE') {
      await tx.tableSession.updateMany({
        where: { tableId: id, status: { not: 'CLOSED' } },
        data: { status: 'CLOSED', closedAt: new Date() },
      });
    }
    return { conflict: false as const, table: tbl };
  });
  if (result.conflict) return c.json({ success: false, message: 'Settle or cancel the open bill before resetting this table' }, 409);
  return c.json({ success: true, message: 'Table updated successfully', data: result.table });
});

router.delete('/tables/:id', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');

  const table = await db.table.findFirst({
    where: {
      id,
      floor: {
        branch: { restaurantId },
      },
    },
  });

  if (!table) {
    c.status(404);
    return c.json({ success: false, message: 'Table not found or unauthorized' });
  }

  const result = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Table" WHERE id = ${id} FOR UPDATE`;
    const openSession = await tx.tableSession.findFirst({
      where: { tableId: id, status: { not: 'CLOSED' } },
      select: { id: true },
    });
    if (openSession) return { conflict: true as const };
    const updated = await tx.table.update({ where: { id }, data: { isActive: false } });
    return { conflict: false as const, table: updated };
  });
  if (result.conflict) return c.json({ success: false, message: 'Close the active session before deactivating this table' }, 409);
  return c.json({ success: true, message: 'Table deactivated successfully', data: result.table });
});

// GET QR Code Deep Link
router.post('/tables/:id/qr', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');

  const table = await db.table.findFirst({
    where: {
      id,
      floor: {
        branch: { restaurantId },
      },
    },
  });

  if (!table) {
    c.status(404);
    return c.json({ success: false, message: 'Table not found or unauthorized' });
  }

  const customerAppUrl = env.CUSTOMER_APP_URL || 'http://localhost:3000';
  const qrUrl = `${customerAppUrl}/t/${table.qrCode}`;

  return c.json({
    success: true,
    data: {
      qrCode: table.qrCode,
      qrUrl,
    },
  });
});

// ─────────────────────────────────────────────
// MENU MANAGEMENT ENDPOINTS
// ─────────────────────────────────────────────

router.get('/menus/categories', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const menuId = await getMenuId(restaurantId);

  const categories = await db.menuCategory.findMany({
    where: { menuId },
    include: {
      items: {
        orderBy: { sortOrder: 'asc' },
      },
    },
    orderBy: { sortOrder: 'asc' },
  });

  return c.json({ success: true, data: categories });
});

router.post('/menus/categories', zValidator('json', menuCategorySchema), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const menuId = await getMenuId(restaurantId);
  const body = c.req.valid('json');

  const category = await db.menuCategory.create({
    data: {
      menuId,
      name: body.name,
      sortOrder: body.sortOrder,
      isActive: body.isActive,
    },
  });

  await invalidateMenuCache(restaurantId);

  return c.json({ success: true, message: 'Category created successfully', data: category });
});

router.patch('/menus/categories/:id', zValidator('json', menuCategorySchema.partial()), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');
  const body = c.req.valid('json');

  const category = await db.menuCategory.findFirst({
    where: {
      id,
      menu: { restaurantId },
    },
  });

  if (!category) {
    c.status(404);
    return c.json({ success: false, message: 'Category not found or unauthorized' });
  }

  const updated = await db.menuCategory.update({
    where: { id },
    data: body,
  });

  await invalidateMenuCache(restaurantId);

  return c.json({ success: true, message: 'Category updated successfully', data: updated });
});

router.delete('/menus/categories/:id', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');

  const category = await db.menuCategory.findFirst({
    where: {
      id,
      menu: { restaurantId },
    },
  });

  if (!category) {
    c.status(404);
    return c.json({ success: false, message: 'Category not found or unauthorized' });
  }

  await db.menuCategory.delete({
    where: { id },
  });

  await invalidateMenuCache(restaurantId);

  return c.json({ success: true, message: 'Category deleted successfully' });
});

router.post('/menus/items', zValidator('json', menuItemSchema.extend({ categoryId: z.string().min(1) })), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const { categoryId, ...body } = c.req.valid('json');

  // Verify category belongs to owner's restaurant
  const category = await db.menuCategory.findFirst({
    where: {
      id: categoryId,
      menu: { restaurantId },
    },
  });

  if (!category) {
    c.status(400);
    return c.json({ success: false, message: 'Invalid categoryId or unauthorized' });
  }

  if (auditModifierConfiguration({ price: body.price, modifiers: body.modifiers }) === 'invalid') {
    return c.json({ success: false, message: 'Modifier configuration is invalid. Check group names, prices and selection limits.' }, 400);
  }
  const dietaryType = body.dietaryType || (body.isVeg === false ? 'NON_VEG' : 'VEG');
  const item = await db.menuItem.create({
    data: {
      categoryId,
      name: body.name,
      description: body.description,
      price: body.price,
      imageUrl: body.imageUrl,
      isVeg: dietaryType === 'VEG',
      dietaryType,
      isAvailable: body.isAvailable,
      sortOrder: body.sortOrder,
      modifiers: body.modifiers ? JSON.stringify(body.modifiers) : '[]',
    },
  });

  await invalidateMenuCache(restaurantId);

  return c.json({ success: true, message: 'Menu item created successfully', data: item });
});

router.patch('/menus/items/:id', zValidator('json', menuItemSchema.partial().extend({ expectedModifiers: z.any().optional() })), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');
  const body = c.req.valid('json');
  // Zod defaults can populate omitted fields even on a partial update.
  const rawBody = await c.req.json();
  for (const key of Object.keys(body)) {
    if (!Object.prototype.hasOwnProperty.call(rawBody, key)) delete (body as Record<string, unknown>)[key];
  }

  const item = await db.menuItem.findFirst({
    where: {
      id,
      category: {
        menu: { restaurantId },
      },
    },
  });

  if (!item) {
    c.status(404);
    return c.json({ success: false, message: 'Menu item not found or unauthorized' });
  }

  if (body.modifiers !== undefined && auditModifierConfiguration({ price: body.price ?? item.price, modifiers: body.modifiers }) === 'invalid') {
    return c.json({ success: false, message: 'Modifier configuration is invalid. Check group names, prices and selection limits.' }, 400);
  }
  const { expectedModifiers, ...updateFields } = body;
  if (expectedModifiers !== undefined && body.modifiers === undefined) {
    return c.json({ success: false, message: 'Expected modifiers require a modifier update.' }, 400);
  }
  const updateData: any = { ...updateFields };
  if (body.dietaryType) {
    updateData.isVeg = body.dietaryType === 'VEG';
  } else if (typeof body.isVeg === 'boolean') {
    updateData.dietaryType = body.isVeg ? 'VEG' : 'NON_VEG';
  }
  if (body.modifiers) {
    updateData.modifiers = JSON.stringify(body.modifiers);
  }

  let updated;
  if (expectedModifiers !== undefined) {
    const result = await db.menuItem.updateMany({
      where: { id, category: { menu: { restaurantId } }, modifiers: { equals: expectedModifiers === null ? Prisma.JsonNull : expectedModifiers } },
      data: updateData,
    });
    if (result.count !== 1) return c.json({ success: false, message: 'Menu options changed. Refresh and try again.' }, 409);
    updated = await db.menuItem.findUniqueOrThrow({ where: { id } });
  } else {
    // Legacy clients remain supported but cannot detect concurrent option edits.
    updated = await db.menuItem.update({ where: { id }, data: updateData });
  }

  await invalidateMenuCache(restaurantId);

  return c.json({ success: true, message: 'Menu item updated successfully', data: updated });
});

router.delete('/menus/items/:id', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');

  const item = await db.menuItem.findFirst({
    where: {
      id,
      category: {
        menu: { restaurantId },
      },
    },
  });

  if (!item) {
    c.status(404);
    return c.json({ success: false, message: 'Menu item not found or unauthorized' });
  }

  await db.menuItem.delete({
    where: { id },
  });

  await invalidateMenuCache(restaurantId);

  return c.json({ success: true, message: 'Menu item deleted successfully' });
});

router.patch('/menus/items/:id/availability', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');

  const item = await db.menuItem.findFirst({
    where: {
      id,
      category: {
        menu: { restaurantId },
      },
    },
  });

  if (!item) {
    c.status(404);
    return c.json({ success: false, message: 'Menu item not found or unauthorized' });
  }

  const updated = await db.menuItem.update({
    where: { id },
    data: {
      isAvailable: !item.isAvailable,
    },
  });

  await invalidateMenuCache(restaurantId);

  return c.json({
    success: true,
    message: `Availability toggled to ${updated.isAvailable ? 'Available' : 'Unavailable'}`,
    data: updated,
  });
});

router.post('/menu/parse-paste', rateLimit({ keyPrefix: 'menu_paste', windowSec: 60, max: 20 }), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  try {
    const body = await c.req.json();
    const parsed = parseUniversalMenuInput(String(body?.rawText || ''));
    const resolvePhotos = body?.resolvePhotos !== false;
    const categories = resolvePhotos ? await resolveBatchMenuPhotos(restaurantId, parsed) : parsed;
    return c.json({
      success: true,
      message: `Parsed ${categories.reduce((acc, cat) => acc + cat.items.length, 0)} dishes`,
      data: { categories },
    });
  } catch (err) {
    if (err instanceof MenuImportError) {
      return c.json({ success: false, message: err.message }, err.status as any);
    }
    return c.json({ success: false, message: 'Failed to parse pasted menu data' }, 400);
  }
});

router.get('/menu/wikimedia-search', async (c) => {
  const q = c.req.query('q') || '';
  const urls = await searchWikimediaFoodImages(q, 8);
  return c.json({ success: true, data: urls });
});

router.post('/menus/items/upload-image', async (c) => {
  const form = await c.req.parseBody();
  const file = form.image || form.file;
  if (!file || !(file instanceof File)) {
    return c.json({ success: false, message: 'No image file provided' }, 400);
  }
  if (file.size > MAX_MENU_IMAGE_BYTES) {
    return c.json({ success: false, message: 'Image exceeds 2MB limit' }, 400);
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  if (!validateImageMagicBytes(buffer)) {
    return c.json({ success: false, message: 'Invalid image format (JPEG/PNG/WebP only)' }, 400);
  }
  const url = await uploadToR2(buffer, file.name || 'dish.webp', file.type || 'image/webp');
  return c.json({ success: true, data: { url } });
});

router.post('/menu/import-from-image', rateLimit({ keyPrefix: 'menu_import', windowSec: 60, max: 10 }), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const contentType = c.req.header('content-type') || '';

  try {
    if (contentType.includes('application/json')) {
      const json = await c.req.json();
      const parsed = importedMenuSchema.safeParse(json);
      if (!parsed.success) {
        return c.json(
          { success: false, message: 'Invalid menu import payload', errors: parsed.error.flatten() },
          400
        );
      }
      const menuId = await getOrCreateMainMenuId(restaurantId);
      const result = await commitImportedMenu(menuId, parsed.data.categories, parsed.data.mode);
      await invalidateMenuCache(restaurantId);
      return c.json({
        success: true,
        message: `Imported ${result.createdItems} new, updated ${result.updatedItems} dishes across ${result.createdCategories} new categories`,
        data: result,
      });
    }

    const form = await c.req.parseBody();
    const file = form.image || form.file;
    if (!file || !(file instanceof File)) {
      return c.json(
        { success: false, message: 'No menu image/PDF uploaded (form field "image" or "file")' },
        400
      );
    }

    if (file.size > MAX_MENU_PDF_BYTES) {
      return c.json({ success: false, message: 'File size exceeds maximum limit of 5MB' }, 400);
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const categories = await extractMenuFromMedia(buffer, restaurantId);

    if (String(form.preview || '').toLowerCase() === 'true') {
      return c.json({
        success: true,
        message: `Detected ${categories.reduce((acc, cat) => acc + cat.items.length, 0)} dishes`,
        data: { preview: true, categories },
      });
    }

    const mode = String(form.mode || 'ADD_ONLY') === 'UPSERT' ? 'UPSERT' : 'ADD_ONLY';
    const menuId = await getOrCreateMainMenuId(restaurantId);
    const result = await commitImportedMenu(menuId, categories, mode);
    await invalidateMenuCache(restaurantId);
    return c.json({
      success: true,
      message: `Imported ${result.createdItems} new, updated ${result.updatedItems} dishes`,
      data: result,
    });
  } catch (err) {
    if (err instanceof MenuImportError) {
      return c.json({ success: false, message: err.message }, err.status as any);
    }
    console.error('[MenuImport] Unexpected error:', err);
    return c.json({ success: false, message: 'Failed to import menu' }, 500);
  }
});

// ─────────────────────────────────────────────
// STAFF MANAGEMENT ENDPOINTS
// ─────────────────────────────────────────────

router.get('/staff', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  
  const staffList = await db.staff.findMany({
    where: {
      restaurantId,
      role: { in: ['MANAGER', 'CASHIER', 'CHEF', 'WAITER'] },
    },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      isActive: true,
      mustChangePassword: true,
      permissionsOverride: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' },
  });

  return c.json({ success: true, data: staffList });
});

router.post('/staff', zValidator('json', createStaffSchema), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const body = c.req.valid('json');

  // Verify uniqueness of email
  const existing = await db.staff.findUnique({
    where: { email: body.email },
  });

  if (existing) {
    c.status(400);
    return c.json({ success: false, message: 'Email is already registered' });
  }

  // Generate temporary password
  const tempPassword = crypto.randomBytes(5).toString('hex');
  const passwordHash = await hashPassword(tempPassword);

  const staff = await db.staff.create({
    data: {
      restaurantId,
      name: body.name,
      email: body.email,
      phone: body.phone,
      role: body.role,
      passwordHash,
      isActive: true,
    },
  });

  // Send onboarding email via Resend
  const loginUrl = `${env.PARTNER_APP_URL}/login`;
  
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.RESEND_FROM || 'noreply@foodmart.com',
        to: body.email,
        subject: `Your Staff Credentials - PostiKK Aaharr Restaurant OS`,
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
            <h2 style="color: #4f46e5;">PostiKK Aaharr Restaurant OS</h2>
            <p>Hello ${body.name},</p>
            <p>You have been registered as a <strong>${body.role}</strong> on our platform.</p>
            <p>Here are your login credentials:</p>
            <div style="background-color: #f3f4f6; padding: 15px; border-radius: 5px; margin: 20px 0;">
              <p style="margin: 5px 0;"><strong>Login URL:</strong> <a href="${loginUrl}">${loginUrl}</a></p>
              <p style="margin: 5px 0;"><strong>Username / Email:</strong> ${body.email}</p>
              <p style="margin: 5px 0;"><strong>Temporary Password:</strong> ${tempPassword}</p>
            </div>
            <p style="color: #ef4444; font-size: 14px;"><strong>Please update your password after logging in.</strong></p>
          </div>
        `,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error('Failed to send staff onboarding email:', errText);
    }
  } catch (err) {
    console.error('Error sending staff email:', err);
  }

  return c.json({
    success: true,
    message: 'Staff account created successfully. Credentials emailed.',
    data: {
      id: staff.id,
      name: staff.name,
      email: staff.email,
      role: staff.role,
      temporaryPassword: tempPassword, // returned for verification in tests
    },
  });
});

router.patch('/staff/:id', zValidator('json', updateStaffSchema), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');
  const body = c.req.valid('json');

  const staff = await db.staff.findFirst({
    where: { id, restaurantId, role: { in: ['MANAGER', 'CASHIER', 'CHEF', 'WAITER'] } },
  });

  if (!staff) {
    c.status(404);
    return c.json({ success: false, message: 'Staff member not found or unauthorized' });
  }

  // Verify email uniqueness if being updated
  if (body.email && body.email !== staff.email) {
    const existing = await db.staff.findUnique({
      where: { email: body.email },
    });

    if (existing) {
      c.status(400);
      return c.json({ success: false, message: 'Email is already taken' });
    }
  }

  const updateData: any = { ...body };
  if (body.permissionsOverride === null) {
    updateData.permissionsOverride = Prisma.DbNull;
  }

  const updated = await db.staff.update({
    where: { id },
    data: updateData,
  });

  return c.json({ success: true, message: 'Staff member updated successfully', data: updated });
});

router.put('/role-permissions', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const body = await c.req.json();
  const parsed = z
    .object({
      templateKey: z.enum(['SOLO_CAFE', 'WAITER_KITCHEN', 'FULL_TEAM']).optional(),
      rolePermissions: z.record(z.string(), z.record(z.string(), z.boolean())).optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    c.status(400);
    return c.json({ success: false, message: 'Invalid role permissions payload' });
  }

  const nextMatrix = parsed.data.templateKey
    ? ROLE_PERMISSION_TEMPLATES[parsed.data.templateKey].matrix
    : parsed.data.rolePermissions;

  if (!nextMatrix) {
    c.status(400);
    return c.json({ success: false, message: 'Provide templateKey or rolePermissions' });
  }

  const updated = await db.restaurant.update({
    where: { id: restaurantId },
    data: { rolePermissions: nextMatrix as any },
    select: { id: true, rolePermissions: true },
  });

  return c.json({
    success: true,
    message: 'Role permissions updated successfully',
    data: updated.rolePermissions,
  });
});

router.delete('/staff/:id', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');

  const staff = await db.staff.findFirst({
    where: { id, restaurantId, role: { in: ['MANAGER', 'CASHIER', 'CHEF', 'WAITER'] } },
  });

  if (!staff) {
    c.status(404);
    return c.json({ success: false, message: 'Staff member not found or unauthorized' });
  }

  // Deactivate instead of deleting
  const updated = await db.staff.update({
    where: { id },
    data: { isActive: false },
  });

  // Revoke active sessions
  await db.staffSession.deleteMany({
    where: { staffId: id },
  });

  return c.json({ success: true, message: 'Staff member deactivated successfully', data: updated });
});

// ─────────────────────────────────────────────
// SETTINGS (TAX + LOYALTY)
// ─────────────────────────────────────────────

router.get('/tax', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const tax = await db.$transaction(async tx => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Restaurant" WHERE id = ${restaurantId} FOR UPDATE`;
    if (!rows.length) throw new Error('Restaurant not found');
    return tx.taxConfig.upsert({ where: { restaurantId }, update: {},
      create: { restaurantId, gstPercent: 5.0, isActive: true } });
  });

  return c.json({ success: true, data: tax });
});

router.patch('/tax', zValidator('json', taxConfigSchema), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const body = c.req.valid('json');

  const tax = await db.$transaction(async tx => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Restaurant" WHERE id = ${restaurantId} FOR UPDATE`;
    if (!rows.length) throw new Error('Restaurant not found');
    return tx.taxConfig.upsert({ where: { restaurantId }, update: body, create: { restaurantId, ...body } });
  });

  return c.json({ success: true, message: 'Tax configuration updated successfully', data: tax });
});

router.get('/loyalty', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  let loyalty = await db.loyaltyConfig.findUnique({
    where: { restaurantId },
  });

  if (!loyalty) {
    loyalty = await db.loyaltyConfig.create({
      data: { restaurantId, pointsPerHundred: 1.0, isActive: true },
    });
  }

  return c.json({ success: true, data: loyalty });
});

router.patch('/loyalty', zValidator('json', loyaltyConfigSchema), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const body = c.req.valid('json');

  const loyalty = await db.loyaltyConfig.upsert({
    where: { restaurantId },
    update: body,
    create: { restaurantId, ...body },
  });

  return c.json({ success: true, message: 'Loyalty configuration updated successfully', data: loyalty });
});

// ─────────────────────────────────────────────
// RESTAURANT PROFILE & PHOTO ENDPOINTS
// ─────────────────────────────────────────────

router.get('/profile', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const [restaurant, taxConfig] = await Promise.all([
    db.restaurant.findUnique({
      where: { id: restaurantId },
      select: {
        id: true,
        name: true,
        description: true,
        cuisineType: true,
        logoUrl: true,
        plan: true,
        status: true,
        securityMode: true,
        allowDineIn: true,
        allowTakeaway: true,
        allowReservations: true,
        qrOrderingPaused: true,
        enabledModules: true,
        rolePermissions: true,
        setupCompleted: true,
        gstin: true,
        fssaiNumber: true,
        upiId: true,
        upiName: true,
        googleReviewUrl: true,
        instagramUrl: true,
        whatsappPhone: true,
      },
    }),
    db.taxConfig.findUnique({ where: { restaurantId } }),
  ]);
  return c.json({ success: true, data: { restaurant, taxConfig } });
});

router.get('/onboarding/readiness', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const data = await getOnboardingReadiness(restaurantId);
  if (!data) return c.json({ success: false, message: 'Restaurant not found' }, 404);
  return c.json({ success: true, data });
});

router.post('/onboarding', zValidator('json', onboardingSetupSchema), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const body = c.req.valid('json');
  const template = ROLE_PERMISSION_TEMPLATES[body.teamTemplate];
  const modules: string[] = ['LOYALTY', 'RATINGS'];
  if (body.allowDineIn) modules.push('DINE_IN', 'QUEUE');
  if (body.allowTakeaway) modules.push('TAKEAWAY');
  if (body.allowReservations) modules.push('RESERVATIONS');

  const halfGst = Number((body.gstPercent / 2).toFixed(2));
  const [restaurant] = await db.$transaction([
    db.restaurant.update({
      where: { id: restaurantId },
      data: {
        securityMode: body.securityMode,
        allowDineIn: body.allowDineIn,
        allowTakeaway: body.allowTakeaway,
        allowReservations: body.allowReservations,
        enabledModules: modules,
        rolePermissions: template.matrix as any,
        setupCompleted: true,
        ...(body.upiId !== undefined ? { upiId: body.upiId.trim() || null } : {}),
      },
    }),
    db.taxConfig.upsert({
      where: { restaurantId },
      update: {
        gstPercent: body.gstPercent,
        cgstPercent: halfGst,
        sgstPercent: halfGst,
        isActive: body.gstPercent > 0,
      },
      create: {
        restaurantId,
        gstPercent: body.gstPercent,
        cgstPercent: halfGst,
        sgstPercent: halfGst,
        isActive: body.gstPercent > 0,
      },
    }),
  ]);

  return c.json({ success: true, message: 'Business defaults saved', data: { id: restaurant.id, setupCompleted: restaurant.setupCompleted } });
});

// PATCH /owner/profile (Update details)
router.patch('/profile', zValidator('json', updateRestaurantProfileSchema), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const body = c.req.valid('json');

  const updatedRestaurant = await db.restaurant.update({
    where: { id: restaurantId },
    data: body,
  });

  return c.json({
    success: true,
    message: 'Profile updated successfully',
    data: updatedRestaurant,
  });
});

// GET /owner/payment-gateway
router.get('/payment-gateway', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const rest = await db.restaurant.findUnique({
    where: { id: restaurantId },
    select: {
      id: true,
      razorpayKeyId: true,
      razorpaySecretEnc: true,
      razorpayWebhookSecretEnc: true,
      onlinePayEnabled: true,
    },
  });
  return c.json({
    success: true,
    data: {
      restaurantId: rest?.id || restaurantId,
      razorpayKeyId: rest?.razorpayKeyId || '',
      hasSecret: Boolean(rest?.razorpaySecretEnc),
      hasWebhookSecret: Boolean(rest?.razorpayWebhookSecretEnc),
      webhookPath: `/api/v1/payments/razorpay/webhook/${restaurantId}`,
      onlinePayEnabled: Boolean(rest?.onlinePayEnabled),
    },
  });
});

// PATCH /owner/payment-gateway
router.patch(
  '/payment-gateway',
  zValidator(
    'json',
    z.object({
      razorpayKeyId: z.string().optional(),
      razorpaySecret: z.string().optional(),
      razorpayWebhookSecret: z.string().optional(),
      onlinePayEnabled: z.boolean().optional(),
    })
  ),
  async (c) => {
    const restaurantId = c.get('restaurantId' as any);
    const body = c.req.valid('json');
    const data: any = {};
    if (body.razorpayKeyId !== undefined) data.razorpayKeyId = body.razorpayKeyId.trim() || null;
    if (body.razorpaySecret && body.razorpaySecret.trim().length > 0) {
      data.razorpaySecretEnc = encryptSecret(body.razorpaySecret.trim());
    }
    if (body.razorpayWebhookSecret && body.razorpayWebhookSecret.trim().length > 0) {
      data.razorpayWebhookSecretEnc = encryptSecret(body.razorpayWebhookSecret.trim());
    }
    if (body.onlinePayEnabled !== undefined) data.onlinePayEnabled = body.onlinePayEnabled;

    const updated = await db.restaurant.update({
      where: { id: restaurantId },
      data,
      select: {
        id: true,
        razorpayKeyId: true,
        onlinePayEnabled: true,
        razorpaySecretEnc: true,
        razorpayWebhookSecretEnc: true,
      },
    });

    return c.json({
      success: true,
      message: 'Payment gateway settings updated',
      data: {
        restaurantId: updated.id,
        razorpayKeyId: updated.razorpayKeyId || '',
        hasSecret: Boolean(updated.razorpaySecretEnc),
        hasWebhookSecret: Boolean(updated.razorpayWebhookSecretEnc),
        webhookPath: `/api/v1/payments/razorpay/webhook/${restaurantId}`,
        onlinePayEnabled: updated.onlinePayEnabled,
      },
    });
  }
);

// POST /owner/photos (Upload photo to R2)
router.post('/photos', async (c) => {
  const restaurantId = c.get('restaurantId' as any);

  // Check if owner already has 5 photos
  const photoCount = await db.restaurantPhoto.count({
    where: { restaurantId },
  });

  if (photoCount >= 5) {
    c.status(400);
    return c.json({
      success: false,
      message: 'Maximum of 5 photos allowed per restaurant',
    });
  }

  // Parse body for file
  const form = await c.req.parseBody();
  const file = form.file || form.image;

  if (!file || !(file instanceof File)) {
    c.status(400);
    return c.json({
      success: false,
      message: 'No image file uploaded (form field "file" or "image")',
    });
  }

  // Size limit validation (2MB)
  const MAX_SIZE = 2 * 1024 * 1024;
  if (file.size > MAX_SIZE) {
    c.status(400);
    return c.json({
      success: false,
      message: 'Image size exceeds maximum limit of 2MB',
    });
  }

  // Validate magic bytes
  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const isValidType = validateImageMagicBytes(buffer);

  if (!isValidType) {
    c.status(400);
    return c.json({
      success: false,
      message: 'Invalid image format. Only JPEG, PNG, and WebP are allowed.',
    });
  }

  // Upload to R2
  let imageUrl = '';
  try {
    imageUrl = await uploadToR2(buffer, file.name, file.type);
  } catch (err) {
    console.error('R2 upload failed:', err);
    c.status(500);
    return c.json({
      success: false,
      message: 'Failed to upload photo to storage',
    });
  }

  // Save to DB
  const photo = await db.restaurantPhoto.create({
    data: {
      restaurantId,
      url: imageUrl,
      sortOrder: photoCount, // append to end
    },
  });

  return c.json({
    success: true,
    message: 'Photo uploaded successfully',
    data: photo,
  });
});

// DELETE /owner/photos/:id
router.delete('/photos/:id', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const photoId = c.req.param('id');

  // Retrieve photo
  const photo = await db.restaurantPhoto.findFirst({
    where: {
      id: photoId,
      restaurantId,
    },
  });

  if (!photo) {
    c.status(404);
    return c.json({
      success: false,
      message: 'Photo not found or does not belong to your restaurant',
    });
  }

  // Delete from storage
  await deleteFromR2(photo.url);

  // Delete from DB
  await db.restaurantPhoto.delete({
    where: { id: photoId },
  });

  return c.json({
    success: true,
    message: 'Photo deleted successfully',
  });
});

// ─────────────────────────────────────────────
// ANALYTICS ENDPOINTS
// ─────────────────────────────────────────────

router.get('/analytics', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const bypassCache = c.req.query('refresh') === '1';
  const cacheKey = `analytics:${restaurantId}`;

  if (!bypassCache) {
    const cached = await redis.get(cacheKey);
    if (cached) {
      try {
        return c.json({ success: true, data: JSON.parse(cached) });
      } catch {}
    }
  }

  const { startDate: todayStart, endDate: todayEnd } = getIstDayRange();
  const yesterdayStart = getIstWindowStart(1);
  const yesterdayEnd = new Date(todayStart.getTime() - 1);
  const sevenDaysStart = getIstWindowStart(6);
  const thirtyDaysStart = getIstWindowStart(29);

  // Batch 1 (2 queries instead of 8): single 30d order scan + single SQL rollup for counts
  const [thirtyDayOrdersAll, summaryRows, settledRevenueRows, processedRefunds] = await Promise.all([
    db.order.findMany({
      where: {
        restaurantId,
        createdAt: { gte: thirtyDaysStart, lte: todayEnd },
      },
      select: {
        id: true,
        status: true,
        totalAmount: true,
        source: true,
        cancelReason: true,
        createdAt: true,
      },
    }),
    db.$queryRaw<
      Array<{
        unique_customers: bigint | number;
        total_profiles: bigint | number;
        repeat_profiles: bigint | number;
        total_tables: bigint | number;
        active_tables: bigint | number;
        open_complaints: bigint | number;
      }>
    >`
      SELECT
        (SELECT COUNT(DISTINCT "customerId") FROM "Order" WHERE "restaurantId" = ${restaurantId} AND "status" <> 'CANCELLED' AND "customerId" IS NOT NULL) AS unique_customers,
        (SELECT COUNT(*) FROM "customer_restaurant_profiles" WHERE "restaurantId" = ${restaurantId}) AS total_profiles,
        (SELECT COUNT(*) FROM "customer_restaurant_profiles" WHERE "restaurantId" = ${restaurantId} AND "visitsCount" >= 2) AS repeat_profiles,
        (SELECT COUNT(*) FROM "Table" t INNER JOIN "Floor" f ON f."id" = t."floorId" INNER JOIN "Branch" b ON b."id" = f."branchId" WHERE b."restaurantId" = ${restaurantId} AND t."isActive" = true) AS total_tables,
        (SELECT COUNT(*) FROM "Table" t INNER JOIN "Floor" f ON f."id" = t."floorId" INNER JOIN "Branch" b ON b."id" = f."branchId" WHERE b."restaurantId" = ${restaurantId} AND t."isActive" = true AND t."status" <> 'AVAILABLE') AS active_tables,
        (SELECT COUNT(*) FROM "Complaint" WHERE "restaurantId" = ${restaurantId} AND "isResolved" = false) AS open_complaints
    `,
    db.$queryRaw<Array<{ settled_at: Date; amount: Prisma.Decimal }>>`
      SELECT s."closedAt" AS settled_at, s."grandTotal" AS amount
      FROM "TableSession" s
      INNER JOIN "Table" t ON t.id = s."tableId"
      INNER JOIN "Floor" f ON f.id = t."floorId"
      INNER JOIN "Branch" b ON b.id = f."branchId"
      INNER JOIN "SessionPayment" sp ON sp."sessionId" = s.id
      WHERE b."restaurantId" = ${restaurantId}
        AND s.status = 'CLOSED'
        AND sp.status = 'CONFIRMED'
        AND s."closedAt" >= ${thirtyDaysStart}
        AND s."closedAt" <= ${todayEnd}
      UNION ALL
      SELECT p."confirmedAt" AS settled_at, o."totalAmount" AS amount
      FROM "Payment" p
      INNER JOIN "Order" o ON o.id = p."orderId"
      WHERE o."restaurantId" = ${restaurantId}
        AND o.type = 'TAKEAWAY'
        AND o.status <> 'CANCELLED'
        AND p.status = 'CONFIRMED'
        AND p."confirmedAt" >= ${thirtyDaysStart}
        AND p."confirmedAt" <= ${todayEnd}
    `,
    db.paymentRefund.findMany({
      where: { restaurantId, state: 'PROCESSED', processedAt: { gte: thirtyDaysStart, lte: todayEnd } },
      select: { amountPaise: true, paymentId: true, processedAt: true,
        order: { select: refundSaleOrderSelect } },
    }),
  ]);

  // Batch 2 (3 queries): item sales aggregate, menu catalog, 30d dish complaints
  const [itemAggRaw, allMenuItems, complaintsRaw] = await Promise.all([
    db.orderItem.groupBy({
      by: ['menuItemId', 'name'],
      where: {
        order: {
          restaurantId,
          status: { notIn: ['CANCELLED'] },
          createdAt: { gte: thirtyDaysStart, lte: todayEnd },
        },
      },
      _sum: { quantity: true, totalPrice: true },
      orderBy: { _sum: { quantity: 'desc' } },
    }),
    db.menuItem.findMany({
      where: { category: { menu: { restaurantId } } },
      select: {
        id: true,
        name: true,
        price: true,
        avgRating: true,
        ratingCount: true,
        isAvailable: true,
        category: { select: { name: true } },
      },
    }),
    db.complaint.findMany({
      where: { restaurantId, createdAt: { gte: thirtyDaysStart } },
      select: { menuItemId: true, category: true, isResolved: true },
    }),
  ]);

  const summary = summaryRows[0] || {
    unique_customers: 0,
    total_profiles: 0,
    repeat_profiles: 0,
    total_tables: 0,
    active_tables: 0,
    open_complaints: 0,
  };

  const thirtyDayOrders = thirtyDayOrdersAll.filter((o) => o.status !== 'CANCELLED');
  const recentOrders = thirtyDayOrders.filter((o) => o.createdAt >= sevenDaysStart);
  const voidedOrdersRaw = thirtyDayOrdersAll.filter((o) => o.status === 'CANCELLED');
  const uniqueCustomersCount = Number(summary.unique_customers || 0);
  const totalProfilesCount = Number(summary.total_profiles || 0);
  const repeatProfilesCount = Number(summary.repeat_profiles || 0);
  const totalTables = Number(summary.total_tables || 0);
  const activeTables = Number(summary.active_tables || 0);
  const openComplaintsCount = Number(summary.open_complaints || 0);

  const toIstDate = (d: Date) => new Date(d.getTime() + 330 * 60 * 1000);

  const todayOrders = recentOrders.filter(
    (o) => o.createdAt >= todayStart && o.createdAt <= todayEnd
  );
  const yesterdayOrders = recentOrders.filter(
    (o) => o.createdAt >= yesterdayStart && o.createdAt <= yesterdayEnd
  );

  const todayOrderCount = todayOrders.length;
  // Orders are operational activity; revenue is recognized only after settlement.
  const todaySettlements = settledRevenueRows.filter(
    (row) => row.settled_at >= todayStart && row.settled_at <= todayEnd
  );
  const yesterdaySettlements = settledRevenueRows.filter(
    (row) => row.settled_at >= yesterdayStart && row.settled_at <= yesterdayEnd
  );
  const todayRevenue = todaySettlements.reduce((sum, row) => sum + Number(row.amount), 0);
  const yesterdayRevenue = yesterdaySettlements.reduce((sum, row) => sum + Number(row.amount), 0);
  const refundTotals = (rows: typeof processedRefunds) => ({
    amount: rows.reduce((sum, row) => sum + row.amountPaise, 0) / 100,
    exception: rows.filter(row => !refundHasRecognizedSale(row.paymentId, row.order))
      .reduce((sum, row) => sum + row.amountPaise, 0) / 100,
    lateCapture: rows.filter(row => refundIsLateCapture(row.paymentId, row.order))
      .reduce((sum, row) => sum + row.amountPaise, 0) / 100,
  });
  const todayRefunds = refundTotals(processedRefunds.filter(row =>
    row.processedAt && row.processedAt >= todayStart && row.processedAt <= todayEnd));
  const yesterdayRefunds = refundTotals(processedRefunds.filter(row =>
    row.processedAt && row.processedAt >= yesterdayStart && row.processedAt <= yesterdayEnd));
  const revenueDeltaPct =
    yesterdayRevenue > 0
      ? Math.round(((todayRevenue - yesterdayRevenue) / yesterdayRevenue) * 1000) / 10
      : null;

  const ordersByHour: number[] = Array(24).fill(0);
  todayOrders.forEach((o) => {
    const hour = toIstDate(new Date(o.createdAt)).getUTCHours();
    ordersByHour[hour]++;
  });

  const formatHourSlot = (hr: number) => {
    const ampm = hr >= 12 ? 'PM' : 'AM';
    const h12 = hr % 12 === 0 ? 12 : hr % 12;
    return `${h12} ${ampm}`;
  };
  const peakHours = ordersByHour
    .map((count, hour) => ({ hour, label: `${formatHourSlot(hour)} – ${formatHourSlot((hour + 1) % 24)}`, count }))
    .filter((h) => h.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  const weeklyRevenueByDay: Array<{ date: string; label: string; revenue: number; refundAmount: number; exceptionRefundAmount: number; lateCaptureRefundAmount: number; netRevenue: number; orders: number }> = [];
  for (let i = 6; i >= 0; i--) {
    const dIst = toIstDate(new Date(todayStart));
    dIst.setUTCDate(dIst.getUTCDate() - i);
    const key = dIst.toISOString().slice(0, 10);
    const dayOrders = recentOrders.filter((o) => toIstDate(new Date(o.createdAt)).toISOString().slice(0, 10) === key);
    const daySettlements = settledRevenueRows.filter(
      (row) => toIstDate(new Date(row.settled_at)).toISOString().slice(0, 10) === key
    );
    const gross = Math.round(daySettlements.reduce((s, row) => s + Number(row.amount), 0) * 100) / 100;
    const dayRefunds = refundTotals(processedRefunds.filter(row =>
      row.processedAt && toIstDate(row.processedAt).toISOString().slice(0, 10) === key));
    weeklyRevenueByDay.push({
      date: key,
      label: dIst.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' }),
      revenue: gross,
      refundAmount: dayRefunds.amount,
      exceptionRefundAmount: dayRefunds.exception,
      lateCaptureRefundAmount: dayRefunds.lateCapture,
      netRevenue: Math.round((gross - dayRefunds.amount) * 100) / 100,
      orders: dayOrders.length,
    });
  }

  const topDishes = itemAggRaw.slice(0, 5).map((d) => ({
    menuItemId: d.menuItemId,
    name: d.name,
    totalOrdered: d._sum.quantity || 0,
  }));

  // Channel share breakdown (30d)
  const channelCounts = { QR_GUEST: 0, COUNTER_POS: 0, TAKEAWAY: 0 };
  for (const o of thirtyDayOrders) {
    if (o.source === 'QR_GUEST') channelCounts.QR_GUEST++;
    else if (o.source === 'COUNTER_POS') channelCounts.COUNTER_POS++;
    else if (o.source === 'TAKEAWAY_ONLINE') channelCounts.TAKEAWAY++;
  }
  const total30d = Math.max(1, thirtyDayOrders.length);
  const channelShare = {
    totalOrders: thirtyDayOrders.length,
    qrGuest: { count: channelCounts.QR_GUEST, pct: Math.round((channelCounts.QR_GUEST / total30d) * 100) },
    counterPos: { count: channelCounts.COUNTER_POS, pct: Math.round((channelCounts.COUNTER_POS / total30d) * 100) },
    takeaway: { count: channelCounts.TAKEAWAY, pct: Math.round((channelCounts.TAKEAWAY / total30d) * 100) },
  };

  // 4-Quadrant Dish Matrix (Stars, Fix Now, Hidden Gems, Dead Weight)
  const qtyByItem = new Map<string, number>();
  const revByItem = new Map<string, number>();
  for (const r of itemAggRaw) {
    qtyByItem.set(r.menuItemId, r._sum.quantity || 0);
    revByItem.set(r.menuItemId, Number(r._sum.totalPrice || 0));
  }
  const complaintsByItem = new Map<string, number>();
  for (const cp of complaintsRaw) {
    if (cp.menuItemId) {
      complaintsByItem.set(cp.menuItemId, (complaintsByItem.get(cp.menuItemId) || 0) + 1);
    }
  }

  const orderedQuantities = Array.from(qtyByItem.values());
  const avgQtyThreshold =
    orderedQuantities.length > 0
      ? Math.max(2, orderedQuantities.reduce((s, q) => s + q, 0) / orderedQuantities.length)
      : 3;

  type MatrixDish = {
    id: string;
    name: string;
    categoryName: string;
    price: number;
    qty: number;
    revenue: number;
    avgRating: number;
    ratingCount: number;
    complaintCount: number;
  };
  const stars: MatrixDish[] = [];
  const fixNow: MatrixDish[] = [];
  const hiddenGems: MatrixDish[] = [];
  const deadWeight: MatrixDish[] = [];

  for (const mi of allMenuItems) {
    const entry: MatrixDish = {
      id: mi.id,
      name: mi.name,
      categoryName: mi.category?.name || 'Menu',
      price: Number(mi.price),
      qty: qtyByItem.get(mi.id) || 0,
      revenue: Math.round((revByItem.get(mi.id) || 0) * 100) / 100,
      avgRating: Number(mi.avgRating || 0),
      ratingCount: mi.ratingCount || 0,
      complaintCount: complaintsByItem.get(mi.id) || 0,
    };

    const isHighVolume = entry.qty >= avgQtyThreshold;
    const isQualityIssue = (entry.ratingCount > 0 && entry.avgRating < 3.6) || entry.complaintCount >= 2;
    const isLovedLowVol = !isHighVolume && entry.ratingCount >= 2 && entry.avgRating >= 4.2;

    if (isQualityIssue && entry.qty > 0) {
      fixNow.push(entry);
    } else if (isHighVolume) {
      stars.push(entry);
    } else if (isLovedLowVol) {
      hiddenGems.push(entry);
    } else if (entry.qty <= Math.max(1, Math.floor(avgQtyThreshold * 0.35))) {
      deadWeight.push(entry);
    }
  }

  stars.sort((a, b) => b.revenue - a.revenue);
  fixNow.sort((a, b) => b.complaintCount - a.complaintCount || a.avgRating - b.avgRating);
  hiddenGems.sort((a, b) => b.avgRating - a.avgRating || b.ratingCount - a.ratingCount);
  deadWeight.sort((a, b) => a.qty - b.qty);

  const topComplainedDishes = allMenuItems
    .map((mi) => ({
      id: mi.id,
      name: mi.name,
      complaintCount: complaintsByItem.get(mi.id) || 0,
      avgRating: Number(mi.avgRating || 0),
      ratingCount: mi.ratingCount || 0,
    }))
    .filter((d) => d.complaintCount > 0 || (d.ratingCount > 0 && d.avgRating < 3.8))
    .sort((a, b) => b.complaintCount - a.complaintCount || a.avgRating - b.avgRating)
    .slice(0, 5);

  const voidMap = new Map<string, { reason: string; count: number; lostValue: number }>();
  for (const vo of voidedOrdersRaw) {
    const reason = (vo.cancelReason || 'Cancelled without note').trim();
    const cur = voidMap.get(reason) || { reason, count: 0, lostValue: 0 };
    cur.count += 1;
    cur.lostValue += Number(vo.totalAmount || 0);
    voidMap.set(reason, cur);
  }
  const topVoidReasons = Array.from(voidMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
    .map((v) => ({ ...v, lostValue: Math.round(v.lostValue * 100) / 100 }));

  const repeatCustomerPct =
    totalProfilesCount > 0 ? Math.round((repeatProfilesCount / totalProfilesCount) * 100) : 0;

  const analyticsPayload = {
    todayOrderCount,
    todayRevenue: Math.round(todayRevenue * 100) / 100, // Existing gross field
    todayRefundAmount: todayRefunds.amount,
    todayExceptionRefundAmount: todayRefunds.exception,
    todayLateCaptureRefundAmount: todayRefunds.lateCapture,
    todayNetRevenue: Math.round((todayRevenue - todayRefunds.amount) * 100) / 100,
    yesterdayRevenue: Math.round(yesterdayRevenue * 100) / 100,
    yesterdayRefundAmount: yesterdayRefunds.amount,
    yesterdayExceptionRefundAmount: yesterdayRefunds.exception,
    yesterdayLateCaptureRefundAmount: yesterdayRefunds.lateCapture,
    yesterdayNetRevenue: Math.round((yesterdayRevenue - yesterdayRefunds.amount) * 100) / 100,
    revenueDeltaPct,
    totalUniqueCustomers: uniqueCustomersCount,
    repeatCustomerPct,
    totalTables,
    activeTables,
    openComplaintsCount,
    topDishes,
    ordersByHour,
    peakHours,
    weeklyRevenueByDay,
    channelShare,
    quadrants: {
      stars: stars.slice(0, 8),
      fixNow: fixNow.slice(0, 8),
      hiddenGems: hiddenGems.slice(0, 8),
      deadWeight: deadWeight.slice(0, 8),
    },
    topComplainedDishes,
    topVoidReasons,
  };

  await redis.set(cacheKey, JSON.stringify(analyticsPayload), 'EX', 20).catch(() => {});

  return c.json({
    success: true,
    data: analyticsPayload,
  });
});

// ─────────────────────────────────────────────
// UPSELL CONFIG ENDPOINTS
// ─────────────────────────────────────────────

router.get('/upsell-configs', async (c) => {
  const restaurantId = c.get('restaurantId' as any);

  const configs = await db.upsellConfig.findMany({
    where: { restaurantId },
    orderBy: { triggerPhase: 'asc' },
  });

  return c.json({
    success: true,
    data: configs,
  });
});

router.post('/upsell-configs', zValidator('json', z.object({
  triggerPhase: z.string().min(1),
  promptText: z.string().min(5),
  menuItemId: z.string().optional(),
  isActive: z.boolean().optional().default(true),
})), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const { triggerPhase, promptText, menuItemId, isActive } = c.req.valid('json');

  const config = await db.upsellConfig.create({
    data: {
      restaurantId,
      triggerPhase,
      promptText,
      menuItemId: menuItemId || null,
      isActive,
    },
  });

  return c.json({
    success: true,
    message: 'Upsell config created',
    data: config,
  });
});

router.patch('/upsell-configs/:id', zValidator('json', z.object({
  triggerPhase: z.string().min(1).optional(),
  promptText: z.string().min(5).optional(),
  menuItemId: z.string().optional(),
  isActive: z.boolean().optional(),
})), async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');
  const body = c.req.valid('json');

  const existing = await db.upsellConfig.findUnique({ where: { id } });
  if (!existing || existing.restaurantId !== restaurantId) {
    c.status(404);
    return c.json({ success: false, message: 'Upsell config not found' });
  }

  const updated = await db.upsellConfig.update({
    where: { id },
    data: body,
  });

  return c.json({
    success: true,
    message: 'Upsell config updated',
    data: updated,
  });
});

router.delete('/upsell-configs/:id', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const id = c.req.param('id');

  const existing = await db.upsellConfig.findUnique({ where: { id } });
  if (!existing || existing.restaurantId !== restaurantId) {
    c.status(404);
    return c.json({ success: false, message: 'Upsell config not found' });
  }

  await db.upsellConfig.update({
    where: { id },
    data: { isActive: false },
  });

  return c.json({
    success: true,
    message: 'Upsell config deactivated',
  });
});

// ─────────────────────────────────────────────
// MULTI-BRANCH MENU SYNC, .XLSX EXPORT & WEB PUSH
// ─────────────────────────────────────────────

router.get('/export', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const from = c.req.query('from');
  const to = c.req.query('to');
  let buf: Buffer;
  try {
    buf = await generateRestaurantExportWorkbook(restaurantId, from, to);
  } catch (error) {
    if (error instanceof RangeError) return c.json({ success: false, message: error.message }, 400);
    throw error;
  }

  c.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  c.header('Content-Disposition', 'attachment; filename="postikk-aaharr-data.xlsx"');
  return c.body(new Uint8Array(buf));
});

router.post(
  '/menus/sync-preview',
  zValidator(
    'json',
    z.object({
      sourceBranchId: z.string().min(1),
      targetBranchIds: z.array(z.string().min(1)).min(1),
      includePrices: z.boolean().default(true),
    })
  ),
  async (c) => {
    const restaurantId = c.get('restaurantId' as any);
    const body = c.req.valid('json');

    const sourceMenu = await db.menu.findFirst({
      where: { restaurantId, OR: [{ branchId: body.sourceBranchId }, { branchId: null }] },
      include: { categories: { include: { items: true } } },
    });
    if (!sourceMenu) return c.json({ success: false, message: 'Source menu not found' }, 404);

    const sourceItems = sourceMenu.categories.flatMap((cat) =>
      cat.items.map((it) => ({ ...it, categoryName: cat.name }))
    );

    const previews: any[] = [];
    for (const branchId of body.targetBranchIds) {
      const targetMenu = await db.menu.findFirst({
        where: { restaurantId, branchId },
        include: { categories: { include: { items: true } } },
      });
      const existingMap = new Map(
        (targetMenu?.categories || []).flatMap((cat) =>
          cat.items.map((it) => [`${cat.name}::${it.name}`, it] as const)
        )
      );

      let newDishes = 0;
      let priceChanges = 0;
      for (const sItem of sourceItems) {
        const match = existingMap.get(`${sItem.categoryName}::${sItem.name}`);
        if (!match) newDishes++;
        else if (body.includePrices && Number(match.price) !== Number(sItem.price)) priceChanges++;
      }
      previews.push({ branchId, newDishes, priceChanges });
    }

    return c.json({ success: true, data: previews });
  }
);

router.post(
  '/menus/sync-apply',
  zValidator(
    'json',
    z.object({
      sourceBranchId: z.string().min(1),
      targetBranchIds: z.array(z.string().min(1)).min(1),
      includePrices: z.boolean().default(true),
    })
  ),
  async (c) => {
    const restaurantId = c.get('restaurantId' as any);
    const body = c.req.valid('json');
    await BillingService.assertFeatureEnabled(restaurantId, 'MULTI_BRANCH');

    const sourceMenu = await db.menu.findFirst({
      where: { restaurantId, OR: [{ branchId: body.sourceBranchId }, { branchId: null }] },
      include: { categories: { include: { items: true }, orderBy: { sortOrder: 'asc' } } },
    });
    if (!sourceMenu) return c.json({ success: false, message: 'Source menu not found' }, 404);

    const snapshot: Array<{ itemId: string; oldPrice: number }> = [];

    await db.$transaction(async (tx) => {
      for (const branchId of body.targetBranchIds) {
        let targetMenu = await tx.menu.findFirst({
          where: { restaurantId, branchId },
          include: { categories: { include: { items: true } } },
        });
        if (!targetMenu) {
          targetMenu = await tx.menu.create({
            data: { restaurantId, branchId, name: `${sourceMenu.name}`, isActive: true },
            include: { categories: { include: { items: true } } },
          });
        }

        const catMap = new Map(targetMenu.categories.map((cat) => [cat.name, cat]));
        for (const sCat of sourceMenu.categories) {
          let tCat = catMap.get(sCat.name);
          if (!tCat) {
            tCat = await tx.menuCategory.create({
              data: {
                menuId: targetMenu.id,
                name: sCat.name,
                sortOrder: sCat.sortOrder,
                isActive: sCat.isActive,
              },
              include: { items: true },
            });
          }

          const itemMap = new Map(tCat.items.map((it) => [it.name, it]));
          for (const sItem of sCat.items) {
            const tItem = itemMap.get(sItem.name);
            if (!tItem) {
              await tx.menuItem.create({
                data: {
                  categoryId: tCat.id,
                  name: sItem.name,
                  nameHi: sItem.nameHi,
                  description: sItem.description,
                  price: sItem.price,
                  imageUrl: sItem.imageUrl,
                  isVeg: sItem.isVeg,
                  isAvailable: true,
                  spiceLevel: sItem.spiceLevel,
                  isChefSpecial: sItem.isChefSpecial,
                  isBestseller: sItem.isBestseller,
                  sortOrder: sItem.sortOrder,
                  modifiers: sItem.modifiers || [],
                },
              });
            } else if (body.includePrices && Number(tItem.price) !== Number(sItem.price)) {
              snapshot.push({ itemId: tItem.id, oldPrice: Number(tItem.price) });
              await tx.menuItem.update({
                where: { id: tItem.id },
                data: { price: sItem.price },
              });
            }
          }
        }
      }
    });

    const log = await db.menuSyncLog.create({
      data: {
        restaurantId,
        sourceBranchId: body.sourceBranchId,
        targetBranchIds: body.targetBranchIds,
        snapshot,
      },
    });

    await invalidateMenuCache(restaurantId);
    return c.json({ success: true, message: 'Branches synced', data: { logId: log.id, updatedPrices: snapshot.length } });
  }
);

router.post('/menus/sync-undo/:logId', async (c) => {
  const restaurantId = c.get('restaurantId' as any);
  const logId = c.req.param('logId') || '';
  const log = await db.menuSyncLog.findFirst({ where: { id: logId, restaurantId } });
  if (!log) return c.json({ success: false, message: 'Sync log not found' }, 404);

  const items = Array.isArray(log.snapshot) ? (log.snapshot as Array<{ itemId: string; oldPrice: number }>) : [];
  await db.$transaction(
    items.map((entry) =>
      db.menuItem.update({
        where: { id: entry.itemId },
        data: { price: entry.oldPrice },
      })
    )
  );
  await invalidateMenuCache(restaurantId);
  return c.json({ success: true, message: `Restored ${items.length} prices` });
});

router.get('/push/vapid-public-key', (c) => {
  return c.json({ success: true, data: { publicKey: getPublicVapidKey() } });
});

router.post(
  '/push/subscribe',
  zValidator(
    'json',
    z.object({
      endpoint: z.string().url(),
      keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
    })
  ),
  async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');
    await db.pushSubscription.upsert({
      where: { endpoint: body.endpoint },
      update: { staffId: user.userId, p256dh: body.keys.p256dh, auth: body.keys.auth },
      create: {
        staffId: user.userId,
        endpoint: body.endpoint,
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
      },
    });
    return c.json({ success: true, message: 'Push subscription saved' });
  }
);

export const ownerRouter = router;
