import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import crypto from 'crypto';

import { db } from '@foodmart/database';
import {
  createRestaurantSchema,
  updateRestaurantSchema,
  menuCategorySchema,
  menuItemSchema,
  floorSchema,
  tableSchema,
} from '@foodmart/shared';
import { authMiddleware } from '../../middleware/auth';
import { rbacMiddleware } from '../../middleware/rbac';
import { hashPassword } from '../../lib/password';
import { signAccessToken } from '../../lib/jwt';
import { setAccessTokenCookie } from '../../lib/cookie';
import { redis } from '../../config/redis';
import { publish } from '../../lib/sse';
import { env } from '../../config/env';
import { generateUniqueTableShortCode, ensureTablesHaveShortCodes } from '../../lib/tableCodes';
import { uploadToR2, validateImageMagicBytes } from '../../lib/r2';
import {
  commitImportedMenu,
  extractMenuFromMedia,
  getOrCreateMainMenuId,
  importedMenuSchema,
  MAX_MENU_IMAGE_BYTES,
  MAX_MENU_PDF_BYTES,
  MenuImportError,
  parseUniversalMenuInput,
  resolveBatchMenuPhotos,
} from '../owner/menuImport.service';

const router = new Hono();

// Apply admin protection to all routes
router.use('*', authMiddleware());
router.use('*', rbacMiddleware(['ADMIN']));

// ─────────────────────────────────────────────
// GET /admin/restaurants
// ─────────────────────────────────────────────
router.get('/restaurants', async (c) => {
  const search = c.req.query('search') || '';
  const plan = c.req.query('plan');
  const status = c.req.query('status');

  // Build query filter
  const where: any = {};
  
  if (search) {
    where.name = {
      contains: search,
      mode: 'insensitive',
    };
  }

  if (plan) {
    where.plan = plan;
  }

  if (status) {
    where.status = status;
  }

  const restaurants = await db.restaurant.findMany({
    where,
    include: {
      staff: {
        where: { role: 'OWNER' },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  return c.json({
    success: true,
    data: restaurants,
  });
});

// ─────────────────────────────────────────────
// POST /admin/restaurants (Create + Owner Account)
// ─────────────────────────────────────────────
router.post('/restaurants', zValidator('json', createRestaurantSchema), async (c) => {
  const body = c.req.valid('json');

  // Check if owner email is already registered in Staff table
  const existingStaff = await db.staff.findUnique({
    where: { email: body.ownerEmail },
  });

  if (existingStaff) {
    c.status(400);
    return c.json({
      success: false,
      message: 'Owner email is already registered as a staff or owner account',
    });
  }

  // Generate a random 10-character password for the owner
  const generatedPassword = crypto.randomBytes(5).toString('hex');
  const passwordHash = await hashPassword(generatedPassword);

  // Set plan expiration date
  const planExpiresAt = new Date();
  planExpiresAt.setDate(planExpiresAt.getDate() + body.planDurationDays);

  // Use transaction to create everything atomically
  const result = await db.$transaction(async (tx) => {
    // 1. Create restaurant
    const restaurant = await tx.restaurant.create({
      data: {
        name: body.name,
        description: body.description,
        cuisineType: body.cuisineType,
        plan: body.plan,
        status: body.plan === 'TRIAL' ? 'TRIAL' : 'ACTIVE',
        planExpiresAt,
        allowDineIn: body.allowDineIn !== undefined ? body.allowDineIn : true,
        allowTakeaway: body.allowTakeaway !== undefined ? body.allowTakeaway : true,
        allowReservations: body.allowReservations !== undefined ? body.allowReservations : true,
      },
    });

    // 2. Create Owner account
    const owner = await tx.staff.create({
      data: {
        restaurantId: restaurant.id,
        name: body.ownerName,
        email: body.ownerEmail,
        phone: body.ownerPhone,
        passwordHash,
        role: 'OWNER',
        mustChangePassword: true,
      },
    });

    // 3. Create default active main Menu
    const menu = await tx.menu.create({
      data: {
        restaurantId: restaurant.id,
        name: 'Main Menu',
        isActive: true,
      },
    });

    // 4. Create default configs (Tax, Loyalty)
    await tx.taxConfig.create({
      data: {
        restaurantId: restaurant.id,
        gstPercent: 5.0, // default 5%
        isActive: true,
      },
    });

    await tx.loyaltyConfig.create({
      data: {
        restaurantId: restaurant.id,
        pointsPerHundred: 1.0, // default 1 point per 100 Rs spent
        isActive: true,
      },
    });

    return { restaurant, owner, menu };
  });

  // Send credentials email via Resend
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
        to: body.ownerEmail,
        subject: 'Welcome to PostiKK Aaharr! Your Owner Credentials',
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
            <h2 style="color: #4f46e5;">Welcome to PostiKK Aaharr Restaurant OS</h2>
            <p>Hello ${body.ownerName},</p>
            <p>Your restaurant <strong>${body.name}</strong> has been successfully registered on our platform.</p>
            <p>Here are your owner dashboard login credentials:</p>
            <div style="background-color: #f3f4f6; padding: 15px; border-radius: 5px; margin: 20px 0;">
              <p style="margin: 5px 0;"><strong>Login URL:</strong> <a href="${loginUrl}">${loginUrl}</a></p>
              <p style="margin: 5px 0;"><strong>Username / Email:</strong> ${body.ownerEmail}</p>
              <p style="margin: 5px 0;"><strong>Temporary Password:</strong> ${generatedPassword}</p>
            </div>
            <p style="color: #ef4444; font-size: 14px;"><strong>Please change your password immediately after logging in.</strong></p>
            <p>Your plan is set to <strong>${body.plan}</strong>, expiring on ${planExpiresAt.toDateString()}.</p>
          </div>
        `,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error('Failed to send onboarding email via Resend:', errText);
    }
  } catch (err) {
    console.error('Error sending onboarding email:', err);
  }

  return c.json({
    success: true,
    message: 'Restaurant and owner account created successfully. Credentials emailed.',
    data: {
      restaurant: result.restaurant,
      owner: {
        id: result.owner.id,
        name: result.owner.name,
        email: result.owner.email,
        temporaryPassword: generatedPassword, // returned for test validation
      },
    },
  });
});

// ─────────────────────────────────────────────
// PATCH /admin/restaurants/:id (Update Plan/Status)
// ─────────────────────────────────────────────
router.patch('/restaurants/:id', zValidator('json', updateRestaurantSchema), async (c) => {
  const id = c.req.param('id');
  const body = c.req.valid('json');

  const restaurant = await db.restaurant.findUnique({
    where: { id },
  });

  if (!restaurant) {
    c.status(404);
    return c.json({
      success: false,
      message: 'Restaurant not found',
    });
  }

  // Build update payload
  const updateData: any = {};
  if (body.plan) {
    updateData.plan = body.plan;
  }
  if (body.planExpiresAt) {
    updateData.planExpiresAt = new Date(body.planExpiresAt);
  }
  if (body.status) {
    updateData.status = body.status;
  }
  if (body.allowDineIn !== undefined) {
    updateData.allowDineIn = body.allowDineIn;
  }
  if (body.allowTakeaway !== undefined) {
    updateData.allowTakeaway = body.allowTakeaway;
  }
  if (body.allowReservations !== undefined) {
    updateData.allowReservations = body.allowReservations;
  }

  const updatedRestaurant = await db.restaurant.update({
    where: { id },
    data: updateData,
  });

  return c.json({
    success: true,
    message: 'Restaurant updated successfully',
    data: updatedRestaurant,
  });
});

// ─────────────────────────────────────────────
// GET /admin/restaurants/:id (Get Single Restaurant)
// ─────────────────────────────────────────────
router.get('/restaurants/:id', async (c) => {
  const id = c.req.param('id');
  const restaurant = await db.restaurant.findUnique({
    where: { id },
    include: {
      staff: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          isActive: true,
          mustChangePassword: true,
          permissionsOverride: true,
          baseMonthlySalary: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      },
      branches: true,
      photos: true,
      complaints: true,
    },
  });

  if (!restaurant) {
    c.status(404);
    return c.json({
      success: false,
      message: 'Restaurant not found',
    });
  }

  const owner = restaurant.staff.find((s) => s.role === 'OWNER') || null;

  // Calculate statistics
  const totalOrders = await db.order.count({ where: { restaurantId: id } });
  
  const orders = await db.order.findMany({
    where: { restaurantId: id },
    select: { totalAmount: true },
  });
  const totalRevenue = orders.reduce((sum, o) => sum + Number(o.totalAmount), 0);

  const [ratingComplaints, dishRatingsAgg, prepOrders] = await Promise.all([
    db.complaint.findMany({
      where: { restaurantId: id, rating: { not: null } },
      select: { rating: true },
    }),
    db.dishRating.aggregate({
      where: { restaurantId: id },
      _avg: { rating: true },
      _count: { rating: true },
    }),
    db.order.findMany({
      where: { restaurantId: id, status: { in: ['SERVED', 'DELIVERED'] } },
      select: { createdAt: true, updatedAt: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
  ]);
  const ratingSum =
    ratingComplaints.reduce((s, c) => s + (c.rating || 0), 0) +
    Number(dishRatingsAgg._avg.rating || 0) * dishRatingsAgg._count.rating;
  const ratingTotal = ratingComplaints.length + dishRatingsAgg._count.rating;
  const avgRating = ratingTotal > 0 ? Math.round((ratingSum / ratingTotal) * 10) / 10 : null;
  const prepDurations = prepOrders
    .map((o) => (o.updatedAt.getTime() - o.createdAt.getTime()) / 60000)
    .filter((mins) => mins >= 1 && mins <= 120);
  const avgPrepTime =
    prepDurations.length > 0
      ? Math.round(prepDurations.reduce((a, b) => a + b, 0) / prepDurations.length)
      : null;

  const recentOrders = await db.order.findMany({
    where: { restaurantId: id },
    include: {
      customer: {
        select: { name: true, email: true },
      },
      items: {
        select: { name: true, quantity: true },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 5,
  });

  return c.json({
    success: true,
    data: {
      ...restaurant,
      owner,
      stats: {
        totalOrders,
        totalRevenue: Math.round(totalRevenue * 100) / 100,
        avgRating,
        avgPrepTime,
      },
      recentOrders: recentOrders.map((o) => ({
        id: o.id,
        totalAmount: Number(o.totalAmount),
        createdAt: o.createdAt,
        status: o.status,
        customerName: o.customer?.name || 'Guest',
        itemsSummary: o.items.map((i) => `${i.quantity}x ${i.name}`).join(', '),
      })),
    },
  });
});

// ─────────────────────────────────────────────
// GET /admin/analytics
// ─────────────────────────────────────────────
router.get('/analytics', async (c) => {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const [
    totalRestaurants,
    activeRestaurants,
    totalCustomers,
    totalActiveSessions,
    todayOrders,
    totalOrdersAllTime,
    openComplaints,
    planGroups,
    paidInvoices,
  ] = await Promise.all([
    db.restaurant.count(),
    db.restaurant.count({ where: { status: { in: ['ACTIVE', 'TRIAL'] } } }),
    db.customer.count(),
    db.tableSession.count({
      where: { status: { in: ['ACTIVE', 'BILL_REQUESTED', 'PAYMENT_PENDING'] } },
    }),
    db.order.findMany({
      where: { createdAt: { gte: todayStart }, status: { notIn: ['CANCELLED'] } },
      select: { totalAmount: true },
    }),
    db.order.count({ where: { status: { notIn: ['CANCELLED'] } } }),
    db.complaint.count({ where: { isResolved: false } }),
    db.restaurant.groupBy({ by: ['plan'], _count: { _all: true } }),
    db.subscriptionPayment.findMany({
      where: { status: 'CONFIRMED' },
      select: { amountInr: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
  ]);

  const todayGmv = Math.round(todayOrders.reduce((s, o) => s + Number(o.totalAmount), 0) * 100) / 100;
  const planBreakdown: Record<string, number> = { TRIAL: 0, BASIC: 0, GROWTH: 0, SUSPENDED: 0 };
  for (const g of planGroups) {
    planBreakdown[g.plan] = g._count._all;
  }
  const saasRevenueTotal = Math.round(paidInvoices.reduce((s, p) => s + Number(p.amountInr), 0) * 100) / 100;
  const estimatedMrr = (planBreakdown.GROWTH || 0) * 499;

  return c.json({
    success: true,
    data: {
      totalRestaurants,
      activeRestaurants,
      totalCustomers,
      totalActiveSessions,
      totalOrdersToday: todayOrders.length,
      todayGmv,
      totalOrdersAllTime,
      openComplaints,
      planBreakdown,
      saasRevenueTotal,
      estimatedMrr,
      paidInvoicesCount: paidInvoices.length,
    },
  });
});

// ─────────────────────────────────────────────
// GET /admin/customers
// ─────────────────────────────────────────────
router.get('/customers', async (c) => {
  const search = c.req.query('search') || '';

  const where: any = {};
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search, mode: 'insensitive' } },
    ];
  }

  const customers = await db.customer.findMany({
    where,
    include: {
      orders: {
        select: {
          totalAmount: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  const data = customers.map((cust) => {
    const totalSpent = cust.orders.reduce((sum, o) => sum + Number(o.totalAmount), 0);
    return {
      id: cust.id,
      name: cust.name,
      email: cust.email,
      phone: cust.phone,
      createdAt: cust.createdAt,
      totalOrders: cust.orders.length,
      totalSpent: Math.round(totalSpent * 100) / 100,
      isActive: cust.isActive,
    };
  });

  return c.json({
    success: true,
    data,
  });
});

// ─────────────────────────────────────────────
// GET /admin/complaints
// ─────────────────────────────────────────────
router.get('/complaints', async (c) => {
  const status = c.req.query('status'); // 'RESOLVED', 'UNRESOLVED'
  const category = c.req.query('category');
  const urgency = c.req.query('urgency');

  const where: any = {};
  if (status) {
    where.isResolved = status === 'RESOLVED';
  }
  if (category) {
    where.category = category;
  }
  if (urgency) {
    where.urgency = urgency;
  }

  const complaints = await db.complaint.findMany({
    where,
    include: {
      restaurant: {
        select: {
          name: true,
        },
      },
      customer: {
        select: {
          name: true,
          email: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  return c.json({
    success: true,
    data: complaints,
  });
});

// ─────────────────────────────────────────────
// PATCH /admin/complaints/:id/resolve
// ─────────────────────────────────────────────
router.patch('/complaints/:id/resolve', async (c) => {
  const id = c.req.param('id');

  const complaint = await db.complaint.findUnique({
    where: { id },
  });

  if (!complaint) {
    c.status(404);
    return c.json({
      success: false,
      message: 'Complaint not found',
    });
  }

  const updated = await db.complaint.update({
    where: { id },
    data: {
      isResolved: true,
      resolvedAt: new Date(),
    },
  });

  return c.json({
    success: true,
    message: 'Complaint marked as resolved',
    data: updated,
  });
});

// ─────────────────────────────────────────────
// GET /admin/complaints/:id (Get Single Complaint)
// ─────────────────────────────────────────────
router.get('/complaints/:id', async (c) => {
  const id = c.req.param('id');
  const complaint = await db.complaint.findUnique({
    where: { id },
    include: {
      restaurant: {
        select: {
          id: true,
          name: true,
        },
      },
      customer: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
        },
      },
    },
  });

  if (!complaint) {
    c.status(404);
    return c.json({
      success: false,
      message: 'Complaint not found',
    });
  }

  return c.json({
    success: true,
    data: complaint,
  });
});

// ─────────────────────────────────────────────
// PATCH /admin/customers/:id
// ─────────────────────────────────────────────
router.patch('/customers/:id', async (c) => {
  const id = c.req.param('id');
  const { isActive } = await c.req.json();

  const customer = await db.customer.findUnique({
    where: { id },
  });

  if (!customer) {
    c.status(404);
    return c.json({
      success: false,
      message: 'Customer not found',
    });
  }

  const updated = await db.customer.update({
    where: { id },
    data: { isActive },
  });

  return c.json({
    success: true,
    message: `Customer account ${isActive ? 'activated' : 'deactivated'} successfully`,
    data: updated,
  });
});

// ─────────────────────────────────────────────
// ADMIN MASTER CONTROL (OUTLETS, MENUS, TABLES, IMPERSONATION & SETTINGS)
// ─────────────────────────────────────────────

async function invalidateRestaurantMenuAndNotify(restaurantId: string) {
  await redis.del(`menu:${restaurantId}`).catch(() => {});
  publish(`restaurant:${restaurantId}`, 'MENU_UPDATED', { restaurantId });
  publish(`menu:${restaurantId}`, 'MENU_UPDATED', { restaurantId });
}

router.post('/restaurants/:id/reset-owner-password', async (c) => {
  const id = c.req.param('id');
  const owner = await db.staff.findFirst({
    where: { restaurantId: id, role: 'OWNER' },
    select: { id: true, name: true, email: true, phone: true },
  });
  if (!owner) return c.json({ success: false, message: 'Owner account not found' }, 404);

  const tempPassword = `FM-${crypto.randomBytes(3).toString('hex')}`;
  const passwordHash = await hashPassword(tempPassword);
  await db.staff.update({
    where: { id: owner.id },
    data: { passwordHash, mustChangePassword: true },
  });

  return c.json({
    success: true,
    message: 'Temporary owner password generated',
    data: { tempPassword, ownerEmail: owner.email, ownerName: owner.name, ownerPhone: owner.phone },
  });
});

router.post('/restaurants/:id/impersonate', async (c) => {
  const id = c.req.param('id');
  const adminUser = c.get('user');
  const owner = await db.staff.findFirst({
    where: { restaurantId: id, role: 'OWNER', isActive: true },
    select: { id: true, name: true, email: true, role: true, restaurantId: true },
  });
  if (!owner) return c.json({ success: false, message: 'Active owner account not found' }, 404);

  const token = signAccessToken(
    {
      userId: owner.id,
      email: owner.email,
      role: 'OWNER',
      name: owner.name,
      restaurantId: owner.restaurantId,
      impersonatedBy: adminUser.userId,
    },
    '20m'
  );

  setAccessTokenCookie(c, 'staff_token', token, 20 * 60);

  return c.json({
    success: true,
    accessToken: token,
    user: {
      id: owner.id,
      name: owner.name,
      email: owner.email,
      role: 'OWNER',
      restaurantId: owner.restaurantId,
      impersonatedBy: adminUser.userId,
    },
  });
});

router.get('/restaurants/:id/menu', async (c) => {
  const id = c.req.param('id');
  const menuId = await getOrCreateMainMenuId(id);
  const [categories, branches, invoices] = await Promise.all([
    db.menuCategory.findMany({
      where: { menuId },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { sortOrder: 'asc' },
    }),
    db.branch.findMany({
      where: { restaurantId: id },
      include: {
        floors: {
          orderBy: { sortOrder: 'asc' },
          include: { tables: { orderBy: { number: 'asc' } } },
        },
      },
      orderBy: { createdAt: 'asc' },
    }),
    db.subscriptionPayment.findMany({
      where: { restaurantId: id },
      orderBy: { createdAt: 'desc' },
      take: 20,
    }),
  ]);

  const hydratedBranches = await Promise.all(
    branches.map(async (b) => ({
      ...b,
      floors: await Promise.all(
        b.floors.map(async (fl) => ({
          ...fl,
          tables: await ensureTablesHaveShortCodes(fl.tables),
        }))
      ),
    }))
  );

  return c.json({
    success: true,
    data: {
      categories: categories.map((cat) => ({
        ...cat,
        items: cat.items.map((item) => ({
          ...item,
          price: Number(item.price),
          avgRating: Number(item.avgRating || 0),
        })),
      })),
      branches: hydratedBranches,
      invoices: invoices.map((inv) => ({ ...inv, amount: Number(inv.amountInr) })),
    },
  });
});

router.post('/restaurants/:id/menu/parse-paste', async (c) => {
  const restaurantId = c.req.param('id');
  try {
    const body = await c.req.json();
    const parsed = parseUniversalMenuInput(String(body?.rawText || ''));
    const resolvePhotos = body?.resolvePhotos !== false;
    const categories = resolvePhotos ? await resolveBatchMenuPhotos(restaurantId, parsed) : parsed;
    return c.json({ success: true, data: { categories } });
  } catch (err) {
    if (err instanceof MenuImportError) return c.json({ success: false, message: err.message }, err.status as any);
    return c.json({ success: false, message: 'Failed to parse pasted menu' }, 400);
  }
});

router.post('/restaurants/:id/menu/import', async (c) => {
  const restaurantId = c.req.param('id');
  const contentType = c.req.header('content-type') || '';
  try {
    if (contentType.includes('application/json')) {
      const json = await c.req.json();
      const parsed = importedMenuSchema.safeParse(json);
      if (!parsed.success) {
        return c.json({ success: false, message: 'Invalid menu import payload' }, 400);
      }
      const menuId = await getOrCreateMainMenuId(restaurantId);
      const result = await commitImportedMenu(menuId, parsed.data.categories, parsed.data.mode);
      await invalidateRestaurantMenuAndNotify(restaurantId);
      return c.json({
        success: true,
        message: `Imported ${result.createdItems} new, updated ${result.updatedItems} dishes`,
        data: result,
      });
    }

    const form = await c.req.parseBody();
    const file = form.image || form.file;
    if (!file || !(file instanceof File)) {
      return c.json({ success: false, message: 'No menu image or PDF uploaded' }, 400);
    }
    if (file.size > MAX_MENU_PDF_BYTES) {
      return c.json({ success: false, message: 'File exceeds 5MB limit' }, 400);
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const categories = await extractMenuFromMedia(buffer, restaurantId);
    if (String(form.preview || '').toLowerCase() === 'true') {
      return c.json({ success: true, data: { preview: true, categories } });
    }
    const mode = String(form.mode || 'ADD_ONLY') === 'UPSERT' ? 'UPSERT' : 'ADD_ONLY';
    const menuId = await getOrCreateMainMenuId(restaurantId);
    const result = await commitImportedMenu(menuId, categories, mode);
    await invalidateRestaurantMenuAndNotify(restaurantId);
    return c.json({ success: true, data: result });
  } catch (err) {
    if (err instanceof MenuImportError) return c.json({ success: false, message: err.message }, err.status as any);
    return c.json({ success: false, message: 'Admin menu import failed' }, 500);
  }
});

router.post('/restaurants/:id/menu/items/upload-image', async (c) => {
  const form = await c.req.parseBody();
  const file = form.image || form.file;
  if (!file || !(file instanceof File)) return c.json({ success: false, message: 'No image uploaded' }, 400);
  if (file.size > MAX_MENU_IMAGE_BYTES) return c.json({ success: false, message: 'Image exceeds 2MB' }, 400);
  const buffer = Buffer.from(await file.arrayBuffer());
  if (!validateImageMagicBytes(buffer)) return c.json({ success: false, message: 'Invalid image format' }, 400);
  const url = await uploadToR2(buffer, file.name || 'dish.webp', file.type || 'image/webp');
  return c.json({ success: true, data: { url } });
});

router.patch('/restaurants/:id/menu/categories/:catId', zValidator('json', menuCategorySchema.partial()), async (c) => {
  const restaurantId = c.req.param('id');
  const catId = c.req.param('catId');
  const body = c.req.valid('json');
  const cat = await db.menuCategory.findFirst({ where: { id: catId, menu: { restaurantId } } });
  if (!cat) return c.json({ success: false, message: 'Category not found' }, 404);
  const updated = await db.menuCategory.update({ where: { id: catId }, data: body });
  await invalidateRestaurantMenuAndNotify(restaurantId);
  return c.json({ success: true, data: updated });
});

router.patch('/restaurants/:id/menu/items/:itemId', zValidator('json', menuItemSchema.partial()), async (c) => {
  const restaurantId = c.req.param('id');
  const itemId = c.req.param('itemId');
  const body = c.req.valid('json');
  const item = await db.menuItem.findFirst({
    where: { id: itemId, category: { menu: { restaurantId } } },
  });
  if (!item) return c.json({ success: false, message: 'Menu item not found' }, 404);
  const updateData: any = { ...body };
  if (body.dietaryType) updateData.isVeg = body.dietaryType === 'VEG';
  else if (typeof body.isVeg === 'boolean') updateData.dietaryType = body.isVeg ? 'VEG' : 'NON_VEG';
  if (body.modifiers) updateData.modifiers = JSON.stringify(body.modifiers);
  const updated = await db.menuItem.update({ where: { id: itemId }, data: updateData });
  await invalidateRestaurantMenuAndNotify(restaurantId);
  return c.json({ success: true, data: { ...updated, price: Number(updated.price) } });
});

router.post('/restaurants/:id/floors', zValidator('json', floorSchema), async (c) => {
  const restaurantId = c.req.param('id');
  const body = c.req.valid('json');
  const branch = await db.branch.findFirst({ where: { restaurantId }, orderBy: { createdAt: 'asc' } });
  if (!branch) return c.json({ success: false, message: 'No branch found for restaurant' }, 404);
  const floor = await db.floor.create({ data: { branchId: branch.id, name: body.name, sortOrder: body.sortOrder } });
  return c.json({ success: true, data: floor });
});

router.post('/restaurants/:id/tables', zValidator('json', tableSchema.extend({ floorId: z.string().min(1) })), async (c) => {
  const restaurantId = c.req.param('id');
  const body = c.req.valid('json');
  const floor = await db.floor.findFirst({ where: { id: body.floorId, branch: { restaurantId } } });
  if (!floor) return c.json({ success: false, message: 'Floor not found' }, 404);
  const shortCode = await generateUniqueTableShortCode();
  const table = await db.table.create({
    data: { floorId: floor.id, number: body.number, capacity: body.capacity, shortCode, isActive: body.isActive },
  });
  return c.json({ success: true, data: table });
});

router.get('/settings', async (c) => {
  let cfg = await db.platformConfig.findUnique({ where: { id: 'default' } });
  if (!cfg) {
    cfg = await db.platformConfig.create({
      data: {
        id: 'default',
        platformName: 'PostiKK Aaharr',
        supportEmail: 'support@postikkaaharr.in',
        plans: [
          { code: 'TRIAL', name: '30-Day Free Trial', priceInr: 0, maxTables: 10 },
          { code: 'BASIC', name: 'Free Starter', priceInr: 0, maxTables: 8 },
          { code: 'GROWTH', name: 'Growth Plan', priceInr: 499, maxTables: 100 },
        ],
        defaultLimits: { defaultPlan: 'TRIAL', trialDays: 30 },
      },
    });
  }
  return c.json({ success: true, data: cfg });
});

router.patch('/settings', async (c) => {
  const body = await c.req.json();
  const cfg = await db.platformConfig.upsert({
    where: { id: 'default' },
    update: {
      ...(body.platformName !== undefined ? { platformName: String(body.platformName).slice(0, 80) } : {}),
      ...(body.supportEmail !== undefined ? { supportEmail: String(body.supportEmail).slice(0, 120) } : {}),
      ...(body.maintenanceMode !== undefined ? { maintenanceMode: Boolean(body.maintenanceMode) } : {}),
      ...(body.plans !== undefined ? { plans: body.plans } : {}),
      ...(body.defaultLimits !== undefined ? { defaultLimits: body.defaultLimits } : {}),
    },
    create: {
      id: 'default',
      platformName: String(body.platformName || 'PostiKK Aaharr'),
      supportEmail: String(body.supportEmail || 'support@postikkaaharr.in'),
      maintenanceMode: Boolean(body.maintenanceMode),
      plans: body.plans || [],
      defaultLimits: body.defaultLimits || {},
    },
  });
  return c.json({ success: true, message: 'Platform settings saved', data: cfg });
});

router.patch('/profile', async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const data: any = {};
  if (typeof body.name === 'string' && body.name.trim().length >= 2) {
    data.name = body.name.trim();
  }
  if (typeof body.newPassword === 'string' && body.newPassword.length >= 6) {
    data.passwordHash = await hashPassword(body.newPassword);
  }
  const updated = await db.admin.update({
    where: { id: user.userId },
    data,
    select: { id: true, name: true, email: true },
  });
  return c.json({ success: true, message: 'Admin profile updated', data: updated });
});

export const adminRouter = router;
