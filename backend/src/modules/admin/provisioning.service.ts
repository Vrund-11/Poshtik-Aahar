import crypto from 'node:crypto';
import type { z } from 'zod';
import { db, Prisma } from '@foodmart/database';
import { createRestaurantSchema } from '@foodmart/shared';
import { hashPassword } from '../../lib/password';
import { randomShortCode } from '../../lib/tableCodes';

export class ProvisioningConflict extends Error {}
type Input = z.infer<typeof createRestaurantSchema>;

/** Atomic tenant creation; no external email, payment, or AI call. */
export async function provisionRestaurant(body: Input) {
  const existing = await db.staff.findFirst({ where: { email: { equals: body.ownerEmail, mode: 'insensitive' } }, select: { id: true } });
  if (existing) throw new ProvisioningConflict('Owner email already exists. Open the existing restaurant or use a different email.');
  const temporaryPassword = crypto.randomBytes(12).toString('base64url');
  const passwordHash = await hashPassword(temporaryPassword);
  const planExpiresAt = new Date(Date.now() + body.planDurationDays * 86400000);
  const modules = ['LOYALTY', 'RATINGS', ...(body.allowDineIn ? ['DINE_IN','QUEUE'] : []), ...(body.allowTakeaway ? ['TAKEAWAY'] : []), ...(body.allowReservations ? ['RESERVATIONS'] : [])];
  const outlet = body.initialOutlet;
  for (let attempt = 0; attempt < 3; attempt++) {
    const codes = new Set<string>();
    while (codes.size < (outlet?.tableCount ?? 0)) codes.add(randomShortCode(6));
    const tables = [...codes].map((shortCode, i) => ({ number: i + 1, capacity: outlet!.tableCapacity, shortCode }));
    try {
      const result = await db.$transaction(async tx => {
        const restaurant = await tx.restaurant.create({
          data: {
            name: body.name, description: body.description, cuisineType: body.cuisineType,
            plan: body.plan, status: body.plan === 'TRIAL' ? 'TRIAL' : 'ACTIVE', planExpiresAt,
            allowDineIn: body.allowDineIn, allowTakeaway: body.allowTakeaway, allowReservations: body.allowReservations,
            enabledModules: modules, setupCompleted: false, qrOrderingPaused: true, onlinePayEnabled: false,
            staff: { create: { name: body.ownerName, email: body.ownerEmail, phone: body.ownerPhone, passwordHash, role: 'OWNER', mustChangePassword: true } },
            menus: { create: { name: 'Main Menu', isActive: true } },
            loyaltyConfig: { create: { pointsPerHundred: 1, isActive: true } },
            ...(outlet ? { branches: { create: { name: outlet.name, address: outlet.address, phone: body.ownerPhone,
              ...(body.allowDineIn ? { floors: { create: { name: outlet.floorName, tables: { create: tables } } } } : {}) } } } : {}),
          },
          select: { id: true, name: true, plan: true, status: true, planExpiresAt: true, staff: { select: { id: true, name: true, email: true } }, branches: { select: { id: true, name: true, floors: { select: { id: true, tables: { select: { id: true } } } } } } },
        });
        // No assumed tax rate. Owner must review and save explicit billing settings.
        await tx.taxConfig.create({ data: { restaurantId: restaurant.id, gstPercent: 0, cgstPercent: 0, sgstPercent: 0, isActive: false } });
        return restaurant;
      }, { timeout: 15000 });
      const { staff, branches, ...restaurant } = result;
      return { restaurant, owner: { ...staff[0], temporaryPassword }, provisioning: { branches: branches.length, tables: branches.reduce((n,b)=>n+b.floors.reduce((m,f)=>m+f.tables.length,0),0), credentialDelivery: 'MANUAL' as const } };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        if (String(err.meta?.target).includes('shortCode') && attempt < 2) continue;
        throw new ProvisioningConflict('A conflicting email or table code already exists. Check the restaurant list before retrying.');
      }
      throw err;
    }
  }
  throw new ProvisioningConflict('Could not allocate unique table codes. Please retry.');
}
