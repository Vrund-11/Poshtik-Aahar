import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { getCookie } from 'hono/cookie';
import crypto from 'crypto';

import { db } from '@foodmart/database';
import { registerCustomerSchema, loginCustomerSchema, loginStaffSchema } from '@foodmart/shared';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '../../lib/jwt';
import { hashPassword, verifyPassword } from '../../lib/password';
import {
  setRefreshTokenCookie,
  clearRefreshTokenCookie,
  setAccessTokenCookie,
  clearAccessTokenCookie,
} from '../../lib/cookie';
import { env } from '../../config/env';
import { redis } from '../../config/redis';
import { rateLimit } from '../../middleware/rateLimit';
import { authMiddleware } from '../../middleware/auth';

const router = new Hono();

function hashTokenKey(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// ─────────────────────────────────────────────
// CUSTOMER AUTH ENDPOINTS
// ─────────────────────────────────────────────

router.post('/customer/register', rateLimit({ keyPrefix: 'cust_reg', windowSec: 60, max: 10 }), zValidator('json', registerCustomerSchema), async (c) => {
  const { name, phone, email, password } = c.req.valid('json');

  // Check if duplicate email or phone exists
  const existingCustomer = await db.customer.findFirst({
    where: {
      OR: [
        { email },
        { phone },
      ],
    },
  });

  if (existingCustomer) {
    c.status(400);
    return c.json({
      success: false,
      message: 'Email or phone number is already registered',
    });
  }

  // Hash password
  const passwordHash = await hashPassword(password);

  // Create customer
  const customer = await db.customer.create({
    data: {
      name,
      phone,
      email,
      passwordHash,
    },
  });

  // Generate tokens
  const payload = { userId: customer.id, email: customer.email || '' };
  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);

  // Save session in DB
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 30);
  await db.customerSession.create({
    data: {
      customerId: customer.id,
      refreshToken,
      expiresAt,
    },
  });

  // Set httpOnly cookies
  setRefreshTokenCookie(c, 'customerRefreshToken', refreshToken);
  setAccessTokenCookie(c, 'foodmood_token', accessToken);

  return c.json({
    success: true,
    accessToken,
    customer: {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
    },
  });
});

router.post('/customer/login', rateLimit({ keyPrefix: 'cust_login', windowSec: 60, max: 10 }), zValidator('json', loginCustomerSchema), async (c) => {
  const { email, password } = c.req.valid('json');

  // Find customer
  const customer = await db.customer.findUnique({
    where: { email },
  });

  if (!customer || !customer.isActive || !customer.passwordHash) {
    c.status(401);
    return c.json({
      success: false,
      message: 'Invalid credentials or inactive account',
    });
  }

  // Verify password
  const isValidPassword = await verifyPassword(password, customer.passwordHash);
  if (!isValidPassword) {
    c.status(401);
    return c.json({
      success: false,
      message: 'Invalid credentials',
    });
  }

  // Generate tokens
  const payload = { userId: customer.id, email: customer.email || '' };
  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);

  // Save session in DB
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 30);
  await db.customerSession.create({
    data: {
      customerId: customer.id,
      refreshToken,
      expiresAt,
    },
  });

  // Set httpOnly cookies
  setRefreshTokenCookie(c, 'customerRefreshToken', refreshToken);
  setAccessTokenCookie(c, 'foodmood_token', accessToken);

  return c.json({
    success: true,
    accessToken,
    customer: {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
    },
  });
});

router.post('/customer/logout', async (c) => {
  const refreshToken = getCookie(c, 'customerRefreshToken');

  if (refreshToken) {
    await redis.del(`refresh_grace:cust:${hashTokenKey(refreshToken)}`).catch(() => {});
    try {
      await db.customerSession.delete({
        where: { refreshToken },
      });
    } catch (e) {
      // Ignore if session not found
    }
  }

  clearRefreshTokenCookie(c, 'customerRefreshToken');
  clearAccessTokenCookie(c, 'foodmood_token');

  return c.json({
    success: true,
    message: 'Logged out successfully',
  });
});

router.get('/customer/me', authMiddleware(), async (c) => {
  const user = c.get('user');
  const customer = await db.customer.findUnique({
    where: { id: user.userId },
    select: { id: true, name: true, email: true, phone: true, isActive: true },
  });
  if (!customer || !customer.isActive) {
    return c.json({ success: false, message: 'Customer account inactive' }, 401);
  }
  return c.json({
    success: true,
    data: {
      userId: customer.id,
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
    },
  });
});

router.post('/customer/refresh', async (c) => {
  const refreshToken = getCookie(c, 'customerRefreshToken');

  if (!refreshToken) {
    c.status(401);
    return c.json({
      success: false,
      message: 'Refresh token not found',
    });
  }

  try {
    // Verify token signature
    const decoded = verifyRefreshToken(refreshToken);

    // Check active customer account
    const customer = await db.customer.findUnique({
      where: { id: decoded.userId },
      select: { id: true, email: true, isActive: true },
    });
    if (!customer || !customer.isActive) {
      clearRefreshTokenCookie(c, 'customerRefreshToken');
      clearAccessTokenCookie(c, 'foodmood_token');
      c.status(401);
      return c.json({ success: false, message: 'Account inactive' });
    }

    // Check narrow 10s grace window for concurrent rotation races (only set when DB rotation succeeded)
    const graceKey = `refresh_grace:cust:${hashTokenKey(refreshToken)}`;
    const graceRaw = await redis.get(graceKey);
    if (graceRaw) {
      const grace = JSON.parse(graceRaw) as { accessToken: string; refreshToken: string };
      setRefreshTokenCookie(c, 'customerRefreshToken', grace.refreshToken);
      setAccessTokenCookie(c, 'foodmood_token', grace.accessToken);
      return c.json({ success: true, accessToken: grace.accessToken });
    }

    // Verify session in DB
    const session = await db.customerSession.findUnique({
      where: { refreshToken },
    });

    if (!session || session.expiresAt < new Date()) {
      clearRefreshTokenCookie(c, 'customerRefreshToken');
      clearAccessTokenCookie(c, 'foodmood_token');
      c.status(401);
      return c.json({
        success: false,
        message: 'Invalid or expired session',
      });
    }

    // Generate new pair
    const payload = { userId: customer.id, email: customer.email || '' };
    const newAccessToken = signAccessToken(payload);
    const newRefreshToken = signRefreshToken(payload);

    // Rotate token in DB
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 30);
    await db.customerSession.update({
      where: { refreshToken },
      data: {
        refreshToken: newRefreshToken,
        expiresAt,
      },
    });

    await redis.set(
      graceKey,
      JSON.stringify({ accessToken: newAccessToken, refreshToken: newRefreshToken }),
      'EX',
      10
    );

    // Set new HttpOnly cookies
    setRefreshTokenCookie(c, 'customerRefreshToken', newRefreshToken);
    setAccessTokenCookie(c, 'foodmood_token', newAccessToken);

    return c.json({
      success: true,
      accessToken: newAccessToken,
    });
  } catch (e) {
    clearRefreshTokenCookie(c, 'customerRefreshToken');
    clearAccessTokenCookie(c, 'foodmood_token');
    c.status(401);
    return c.json({
      success: false,
      message: 'Unauthorized: Invalid refresh token',
    });
  }
});

const selfRegisterRestaurantSchema = z.object({
  restaurantName: z.string().min(2),
  cuisineType: z.string().optional(),
  address: z.string().min(5),
  ownerName: z.string().min(2),
  email: z.string().email(),
  phone: z.string().min(10),
  password: z.string().min(6),
});

router.post('/restaurant/register', rateLimit({ keyPrefix: 'rest_reg', windowSec: 60, max: 5 }), zValidator('json', selfRegisterRestaurantSchema), async (c) => {
  const { restaurantName, cuisineType, address, ownerName, email, phone, password } = c.req.valid('json');

  const existing = await db.staff.findUnique({ where: { email } });
  if (existing) {
    c.status(400);
    return c.json({ success: false, message: 'Email is already registered as a staff account' });
  }

  const passwordHash = await hashPassword(password);
  const planExpiresAt = new Date();
  planExpiresAt.setDate(planExpiresAt.getDate() + 30);

  const { restaurant, owner } = await db.$transaction(async (tx) => {
    const rest = await tx.restaurant.create({
      data: {
        name: restaurantName,
        cuisineType: cuisineType || 'Multi-Cuisine',
        plan: 'TRIAL',
        status: 'TRIAL',
        planExpiresAt,
        securityMode: 'OPEN',
      },
    });

    const staff = await tx.staff.create({
      data: {
        restaurantId: rest.id,
        name: ownerName,
        email,
        phone,
        role: 'OWNER',
        passwordHash,
        isActive: true,
      },
    });

    await tx.menu.create({ data: { restaurantId: rest.id, name: 'Main Menu', isActive: true } });
    await tx.taxConfig.create({ data: { restaurantId: rest.id, gstPercent: 5.0, cgstPercent: 2.5, sgstPercent: 2.5, isActive: true } });
    await tx.loyaltyConfig.create({ data: { restaurantId: rest.id, pointsPerHundred: 1.0, isActive: true } });

    const branch = await tx.branch.create({
      data: { restaurantId: rest.id, name: 'Main Branch', address, phone },
    });
    const floor = await tx.floor.create({
      data: { branchId: branch.id, name: 'Ground Floor', sortOrder: 1 },
    });
    for (let num = 1; num <= 4; num++) {
      await tx.table.create({
        data: { floorId: floor.id, number: num, capacity: 4, status: 'AVAILABLE' },
      });
    }

    return { restaurant: rest, owner: staff };
  });

  const payload = {
    userId: owner.id,
    email: owner.email,
    role: owner.role,
    name: owner.name,
    restaurantId: restaurant.id,
  };
  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);

  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 30);
  await db.staffSession.create({ data: { staffId: owner.id, refreshToken, expiresAt } });
  setRefreshTokenCookie(c, 'staffRefreshToken', refreshToken);
  setAccessTokenCookie(c, 'staff_token', accessToken);

  return c.json({
    success: true,
    accessToken,
    user: {
      id: owner.id,
      name: owner.name,
      email: owner.email,
      role: owner.role,
      restaurantId: restaurant.id,
    },
  });
});

// ─────────────────────────────────────────────
// STAFF & ADMIN AUTH ENDPOINTS
// ─────────────────────────────────────────────

router.post('/staff/login', rateLimit({ keyPrefix: 'staff_login', windowSec: 60, max: 10 }), zValidator('json', loginStaffSchema), async (c) => {
  const { email, password } = c.req.valid('json');

  // 1. Try to find user in Staff table
  const staff = await db.staff.findUnique({
    where: { email },
  });

  if (staff) {
    if (!staff.isActive) {
      c.status(401);
      return c.json({
        success: false,
        message: 'Inactive account',
      });
    }

    // Check if the restaurant's plan is active and not expired
    const restaurant = await db.restaurant.findUnique({
      where: { id: staff.restaurantId },
    });

    if (restaurant) {
      if (restaurant.status === 'SUSPENDED') {
        c.status(403);
        return c.json({
          success: false,
          message: 'Restaurant access has been suspended',
        });
      }

      if (restaurant.planExpiresAt < new Date() && restaurant.plan !== 'BASIC') {
        // Gracefully downgrade expired TRIAL/GROWTH to Free Starter BASIC instead of locking owner out
        await db.restaurant.update({
          where: { id: restaurant.id },
          data: { plan: 'BASIC', status: 'ACTIVE' },
        });
      }
    }

    // Verify password
    const isValid = await verifyPassword(password, staff.passwordHash);
    if (!isValid) {
      c.status(401);
      return c.json({
        success: false,
        message: 'Invalid credentials',
      });
    }

    // Generate tokens
    const payload = { 
      userId: staff.id, 
      email: staff.email, 
      role: staff.role,
      name: staff.name,
      restaurantId: staff.restaurantId
    };
    const accessToken = signAccessToken(payload);
    const refreshToken = signRefreshToken(payload);

    // Save session in DB
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 30);
    await db.staffSession.create({
      data: {
        staffId: staff.id,
        refreshToken,
        expiresAt,
      },
    });

    // Set httpOnly cookies
    setRefreshTokenCookie(c, 'staffRefreshToken', refreshToken);
    setAccessTokenCookie(c, 'staff_token', accessToken);

    return c.json({
      success: true,
      accessToken,
      user: {
        id: staff.id,
        name: staff.name,
        email: staff.email,
        role: staff.role,
        restaurantId: staff.restaurantId,
        mustChangePassword: staff.mustChangePassword,
        permissionsOverride: staff.permissionsOverride,
        setupCompleted: restaurant?.setupCompleted ?? true,
        rolePermissions: restaurant?.rolePermissions ?? {},
        enabledModules: restaurant?.enabledModules ?? [],
      },
    });
  }

  // 2. Try to find user in Admin table
  const admin = await db.admin.findUnique({
    where: { email },
  });

  if (admin) {
    // Verify password
    const isValid = await verifyPassword(password, admin.passwordHash);
    if (!isValid) {
      c.status(401);
      return c.json({
        success: false,
        message: 'Invalid credentials',
      });
    }

    // Generate tokens (role encoded as ADMIN in payload)
    const payload = { 
      userId: admin.id, 
      email: admin.email, 
      role: 'ADMIN',
      name: admin.name
    };
    const accessToken = signAccessToken(payload);
    const refreshToken = signRefreshToken(payload);

    // Save session in DB
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 30);
    await db.adminSession.create({
      data: {
        adminId: admin.id,
        refreshToken,
        expiresAt,
      },
    });

    // Set httpOnly cookies
    setRefreshTokenCookie(c, 'staffRefreshToken', refreshToken);
    setAccessTokenCookie(c, 'admin_token', accessToken);

    return c.json({
      success: true,
      accessToken,
      user: {
        id: admin.id,
        name: admin.name,
        email: admin.email,
        role: 'ADMIN',
      },
    });
  }

  c.status(401);
  return c.json({
    success: false,
    message: 'Invalid credentials',
  });
});

router.post('/staff/logout', async (c) => {
  const refreshToken = getCookie(c, 'staffRefreshToken');

  if (refreshToken) {
    await redis.del(`refresh_grace:staff:${hashTokenKey(refreshToken)}`).catch(() => {});
    try {
      // Try to delete from staff sessions
      await db.staffSession.delete({
        where: { refreshToken },
      });
    } catch (e) {
      try {
        // Try to delete from admin sessions
        await db.adminSession.delete({
          where: { refreshToken },
        });
      } catch (err) {
        // Ignore if not found
      }
    }
  }

  clearRefreshTokenCookie(c, 'staffRefreshToken');
  clearAccessTokenCookie(c, 'staff_token');
  clearAccessTokenCookie(c, 'admin_token');

  return c.json({
    success: true,
    message: 'Logged out successfully',
  });
});

router.post('/staff/refresh', async (c) => {
  const refreshToken = getCookie(c, 'staffRefreshToken');

  if (!refreshToken) {
    c.status(401);
    return c.json({
      success: false,
      message: 'Refresh token not found',
    });
  }

  try {
    // Verify token signature
    const decoded = verifyRefreshToken(refreshToken);

    // Narrow 10s grace window ONLY for tokens that were rotated moments ago (never bypasses DB revocation)
    const graceKey = `refresh_grace:staff:${hashTokenKey(refreshToken)}`;
    const graceRaw = await redis.get(graceKey);
    if (graceRaw) {
      const grace = JSON.parse(graceRaw) as {
        accessToken: string;
        refreshToken: string;
        cookieName: 'staff_token' | 'admin_token';
      };
      // Re-verify active status even in grace window
      if (grace.cookieName === 'staff_token') {
        const st = await db.staff.findUnique({
          where: { id: decoded.userId },
          include: { restaurant: { select: { status: true } } },
        });
        if (!st || !st.isActive || st.restaurant?.status === 'SUSPENDED') {
          clearRefreshTokenCookie(c, 'staffRefreshToken');
          clearAccessTokenCookie(c, 'staff_token');
          c.status(401);
          return c.json({ success: false, message: 'Staff account inactive or suspended' });
        }
      }
      setRefreshTokenCookie(c, 'staffRefreshToken', grace.refreshToken);
      setAccessTokenCookie(c, grace.cookieName, grace.accessToken);
      return c.json({ success: true, accessToken: grace.accessToken });
    }

    // Try finding staff session in DB (required — revoked sessions are strictly rejected)
    const staffSession = await db.staffSession.findUnique({
      where: { refreshToken },
      include: {
        staff: {
          include: {
            restaurant: { select: { status: true } },
          },
        },
      },
    });

    if (staffSession && staffSession.expiresAt >= new Date()) {
      const staff = staffSession.staff;
      if (!staff || !staff.isActive || staff.restaurant?.status === 'SUSPENDED') {
        await db.staffSession.delete({ where: { id: staffSession.id } }).catch(() => {});
        clearRefreshTokenCookie(c, 'staffRefreshToken');
        clearAccessTokenCookie(c, 'staff_token');
        c.status(401);
        return c.json({
          success: false,
          message: 'Account inactive or restaurant suspended',
        });
      }

      const payload = {
        userId: staff.id,
        email: staff.email,
        role: staff.role,
        name: staff.name,
        restaurantId: staff.restaurantId,
      };
      const newAccessToken = signAccessToken(payload);
      const newRefreshToken = signRefreshToken(payload);

      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 30);

      await db.staffSession.update({
        where: { id: staffSession.id },
        data: {
          refreshToken: newRefreshToken,
          expiresAt,
        },
      });

      await redis.set(
        graceKey,
        JSON.stringify({
          accessToken: newAccessToken,
          refreshToken: newRefreshToken,
          cookieName: 'staff_token',
        }),
        'EX',
        10
      );

      setRefreshTokenCookie(c, 'staffRefreshToken', newRefreshToken);
      setAccessTokenCookie(c, 'staff_token', newAccessToken);

      return c.json({
        success: true,
        accessToken: newAccessToken,
      });
    }

    // Try finding admin session in DB (required)
    const adminSession = await db.adminSession.findUnique({
      where: { refreshToken },
      include: { admin: true },
    });

    if (adminSession && adminSession.expiresAt >= new Date() && adminSession.admin) {
      const payload = {
        userId: adminSession.admin.id,
        email: adminSession.admin.email,
        role: 'ADMIN',
        name: adminSession.admin.name,
      };
      const newAccessToken = signAccessToken(payload);
      const newRefreshToken = signRefreshToken(payload);

      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 30);

      await db.adminSession.update({
        where: { id: adminSession.id },
        data: {
          refreshToken: newRefreshToken,
          expiresAt,
        },
      });

      await redis.set(
        graceKey,
        JSON.stringify({
          accessToken: newAccessToken,
          refreshToken: newRefreshToken,
          cookieName: 'admin_token',
        }),
        'EX',
        10
      );

      setRefreshTokenCookie(c, 'staffRefreshToken', newRefreshToken);
      setAccessTokenCookie(c, 'admin_token', newAccessToken);

      return c.json({
        success: true,
        accessToken: newAccessToken,
      });
    }

    // Invalid, expired, or revoked session in DB — strictly reject (no JWT-only fallback)
    clearRefreshTokenCookie(c, 'staffRefreshToken');
    clearAccessTokenCookie(c, 'staff_token');
    clearAccessTokenCookie(c, 'admin_token');
    c.status(401);
    return c.json({
      success: false,
      message: 'Invalid or revoked session',
    });
  } catch (e) {
    clearRefreshTokenCookie(c, 'staffRefreshToken');
    clearAccessTokenCookie(c, 'staff_token');
    clearAccessTokenCookie(c, 'admin_token');
    c.status(401);
    return c.json({
      success: false,
      message: 'Unauthorized: Invalid refresh token',
    });
  }
});

// Single-use 60-second opaque SSE ticket so JWTs never appear in URLs or proxy logs
router.post('/sse-ticket', authMiddleware(), async (c) => {
  const user = c.get('user');
  if (user.role !== 'ADMIN') {
    const staff = await db.staff.findUnique({
      where: { id: user.userId },
      select: { id: true, restaurantId: true, role: true, isActive: true },
    });
    if (!staff || !staff.isActive) {
      return c.json({ success: false, message: 'Forbidden' }, 403);
    }
  }

  const ticket = crypto.randomBytes(32).toString('hex');
  await redis.set(
    `sse_ticket:${ticket}`,
    JSON.stringify({
      userId: user.userId,
      email: user.email,
      role: user.role,
      restaurantId: user.restaurantId,
    }),
    'EX',
    60
  );

  return c.json({
    success: true,
    data: { ticket, expiresInSec: 60 },
  });
});

// ─────────────────────────────────────────────
// PASSWORD RESET ENDPOINTS (OWNER ONLY)
// ─────────────────────────────────────────────

router.post('/forgot-password', rateLimit({ keyPrefix: 'forgot_pw', windowSec: 60, max: 5 }), zValidator('json', z.object({
  email: z.string().email('Invalid email address'),
})), async (c) => {
  const { email } = c.req.valid('json');

  // Find owner by email
  const owner = await db.staff.findFirst({
    where: {
      email,
      role: 'OWNER',
    },
  });

  // Standard security practice: return success anyway even if email doesn't exist
  if (!owner) {
    return c.json({
      success: true,
      message: 'If the email matches an owner account, a password reset link has been sent.',
    });
  }

  // Generate crypto token
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

  // Store in DB
  await db.passwordResetToken.upsert({
    where: { email },
    update: {
      tokenHash,
      expiresAt,
    },
    create: {
      email,
      tokenHash,
      expiresAt,
    },
  });

  // Send reset email via direct Resend fetch API call
  const resetUrl = `${env.PARTNER_APP_URL || 'http://localhost:8000'}/reset-password?token=${token}`;
  
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.RESEND_FROM || 'noreply@foodmart.com',
        to: email,
        subject: 'Reset your password - PostiKK Aaharr Restaurant OS',
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
            <h2 style="color: #4f46e5;">PostiKK Aaharr Restaurant OS</h2>
            <p>Hello ${owner.name},</p>
            <p>You requested a password reset for your restaurant owner account. Please click the button below to set a new password:</p>
            <div style="margin: 30px 0; text-align: center;">
              <a href="${resetUrl}" style="background-color: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; font-weight: bold; display: inline-block;">Reset Password</a>
            </div>
            <p style="color: #666; font-size: 14px;">This link is valid for <strong>5 minutes</strong>. If you did not request a password reset, please ignore this email.</p>
          </div>
        `,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error('Failed to send email via Resend:', errText);
    }
  } catch (err) {
    console.error('Error sending forgot-password email:', err);
  }

  return c.json({
    success: true,
    message: 'If the email matches an owner account, a password reset link has been sent.',
  });
});

router.post('/reset-password', rateLimit({ keyPrefix: 'reset_pw', windowSec: 60, max: 10 }), zValidator('json', z.object({
  token: z.string().min(1, 'Token is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
})), async (c) => {
  const { token, password } = c.req.valid('json');

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

  // Verify token in DB
  const resetRecord = await db.passwordResetToken.findFirst({
    where: { tokenHash },
  });

  if (!resetRecord || resetRecord.expiresAt < new Date()) {
    c.status(400);
    return c.json({
      success: false,
      message: 'Invalid or expired reset token',
    });
  }

  // Find owner
  const owner = await db.staff.findFirst({
    where: {
      email: resetRecord.email,
      role: 'OWNER',
    },
  });

  if (!owner) {
    c.status(400);
    return c.json({
      success: false,
      message: 'Owner account not found',
    });
  }

  // Hash new password
  const passwordHash = await hashPassword(password);

  // Update password
  await db.staff.update({
    where: { id: owner.id },
    data: { passwordHash },
  });

  // Revoke all active sessions for this staff member
  await db.staffSession.deleteMany({
    where: { staffId: owner.id },
  });

  // Delete the reset token
  await db.passwordResetToken.delete({
    where: { id: resetRecord.id },
  });

  return c.json({
    success: true,
    message: 'Password reset successfully. Please log in with your new password.',
  });
});

router.get('/staff/me', authMiddleware(), async (c) => {
  const user = c.get('user');
  if (user.role === 'ADMIN') {
    const admin = await db.admin.findUnique({ where: { id: user.userId }, select: { id: true, name: true, email: true } });
    return c.json({ success: true, data: { ...admin, role: 'ADMIN' } });
  }
  const staff = await db.staff.findUnique({
    where: { id: user.userId },
    include: {
      restaurant: {
        select: {
          id: true,
          name: true,
          setupCompleted: true,
          rolePermissions: true,
          enabledModules: true,
          qrOrderingPaused: true,
          allowDineIn: true,
          allowTakeaway: true,
          allowReservations: true,
          securityMode: true,
        },
      },
    },
  });
  if (!staff || !staff.isActive) {
    return c.json({ success: false, message: 'Staff account not active' }, 401);
  }
  return c.json({
    success: true,
    data: {
      id: staff.id,
      name: staff.name,
      email: staff.email,
      role: staff.role,
      restaurantId: staff.restaurantId,
      mustChangePassword: staff.mustChangePassword,
      permissionsOverride: staff.permissionsOverride,
      impersonatedBy: (user as any).impersonatedBy || undefined,
      setupCompleted: staff.restaurant.setupCompleted,
      rolePermissions: staff.restaurant.rolePermissions,
      enabledModules: staff.restaurant.enabledModules,
      restaurant: staff.restaurant,
    },
  });
});

router.post(
  '/staff/change-first-password',
  authMiddleware(),
  zValidator('json', z.object({ newPassword: z.string().min(6, 'Password must be at least 6 characters') })),
  async (c) => {
    const user = c.get('user') as any;
    if (user.impersonatedBy) {
      return c.json({ success: false, message: 'Forbidden during Admin impersonation session' }, 403);
    }
    const { newPassword } = c.req.valid('json');
    const staff = await db.staff.findUnique({ where: { id: user.userId }, select: { isActive: true, mustChangePassword: true } });
    if (!staff?.isActive || !staff.mustChangePassword) return c.json({ success: false, message: 'First-password change is not available for this account' }, 403);
    const passwordHash = await hashPassword(newPassword);
    const changed = await db.staff.updateMany({ where: { id: user.userId, isActive: true, mustChangePassword: true }, data: { passwordHash, mustChangePassword: false } });
    if (changed.count !== 1) return c.json({ success: false, message: 'Password was already changed' }, 409);
    return c.json({ success: true, message: 'Password updated successfully' });
  }
);

export const authRouter = router;
