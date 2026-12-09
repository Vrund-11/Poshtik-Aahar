import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { db } from '@foodmart/database';
import { authMiddleware } from '../../middleware/auth';
import { TokenPayload } from '../../lib/jwt';

const hrRouter = new Hono();

async function getManagerOrOwner(userId: string) {
  return db.staff.findUnique({
    where: { id: userId },
    select: { id: true, restaurantId: true, role: true, isActive: true },
  });
}

hrRouter.get('/attendance', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const actor = await getManagerOrOwner(user.userId);
  if (!actor || !actor.isActive || !['OWNER', 'MANAGER'].includes(actor.role)) {
    return c.json({ success: false, message: 'Forbidden' }, 403);
  }

  const dateStr = c.req.query('date') || new Date().toISOString().slice(0, 10);
  const dateObj = new Date(`${dateStr}T00:00:00.000Z`);

  const staffList = await db.staff.findMany({
    where: { restaurantId: actor.restaurantId, isActive: true },
    select: {
      id: true,
      name: true,
      role: true,
      baseMonthlySalary: true,
      attendances: {
        where: { date: dateObj },
        take: 1,
      },
    },
    orderBy: { name: 'asc' },
  });

  return c.json({
    success: true,
    data: {
      date: dateStr,
      staff: staffList.map((s) => ({
        id: s.id,
        name: s.name,
        role: s.role,
        baseMonthlySalary: Number(s.baseMonthlySalary || 0),
        status: s.attendances[0]?.status || null,
        notes: s.attendances[0]?.notes || '',
      })),
    },
  });
});

hrRouter.post(
  '/attendance',
  authMiddleware(),
  zValidator(
    'json',
    z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      entries: z.array(
        z.object({
          staffId: z.string().min(1),
          status: z.enum(['PRESENT', 'HALF_DAY', 'ABSENT', 'LEAVE', 'WEEK_OFF']),
          notes: z.string().optional(),
        })
      ),
    })
  ),
  async (c) => {
    const user = c.get('user') as TokenPayload;
    const actor = await getManagerOrOwner(user.userId);
    if (!actor || !actor.isActive || !['OWNER', 'MANAGER'].includes(actor.role)) {
      return c.json({ success: false, message: 'Forbidden' }, 403);
    }

    const { date, entries } = c.req.valid('json');
    const dateObj = new Date(`${date}T00:00:00.000Z`);

    await db.$transaction(async (tx) => {
      for (const e of entries) {
        const target = await tx.staff.findFirst({
          where: { id: e.staffId, restaurantId: actor.restaurantId },
          select: { id: true },
        });
        if (!target) continue;
        await tx.staffAttendance.upsert({
          where: { staffId_date: { staffId: e.staffId, date: dateObj } },
          update: { status: e.status, notes: e.notes || null, markedBy: actor.id },
          create: {
            staffId: e.staffId,
            date: dateObj,
            status: e.status,
            notes: e.notes || null,
            markedBy: actor.id,
          },
        });
      }
    });

    return c.json({ success: true, message: 'Attendance saved' });
  }
);

hrRouter.patch(
  '/staff/:id/salary',
  authMiddleware(),
  zValidator('json', z.object({ baseMonthlySalary: z.coerce.number().min(0) })),
  async (c) => {
    const user = c.get('user') as TokenPayload;
    const actor = await getManagerOrOwner(user.userId);
    if (!actor || !actor.isActive || actor.role !== 'OWNER') {
      return c.json({ success: false, message: 'Only Owner can set base salary' }, 403);
    }
    const id = c.req.param('id') || '';
    const { baseMonthlySalary } = c.req.valid('json');

    await db.staff.updateMany({
      where: { id, restaurantId: actor.restaurantId },
      data: { baseMonthlySalary },
    });

    return c.json({ success: true, message: 'Salary updated' });
  }
);

hrRouter.post(
  '/advances',
  authMiddleware(),
  zValidator(
    'json',
    z.object({
      staffId: z.string().min(1),
      amount: z.coerce.number().positive(),
      type: z.enum(['ADVANCE', 'DEDUCTION', 'BONUS']),
      note: z.string().optional(),
    })
  ),
  async (c) => {
    const user = c.get('user') as TokenPayload;
    const actor = await getManagerOrOwner(user.userId);
    if (!actor || !actor.isActive || actor.role !== 'OWNER') {
      return c.json({ success: false, message: 'Only Owner can record advances/bonuses' }, 403);
    }
    const body = c.req.valid('json');
    const target = await db.staff.findFirst({
      where: { id: body.staffId, restaurantId: actor.restaurantId },
    });
    if (!target) return c.json({ success: false, message: 'Staff not found' }, 404);

    const created = await db.staffAdvance.create({ data: body });
    return c.json({ success: true, data: created });
  }
);

hrRouter.get('/payroll', authMiddleware(), async (c) => {
  const user = c.get('user') as TokenPayload;
  const actor = await getManagerOrOwner(user.userId);
  if (!actor || !actor.isActive || !['OWNER', 'MANAGER'].includes(actor.role)) {
    return c.json({ success: false, message: 'Forbidden' }, 403);
  }

  const monthStr = c.req.query('month') || new Date().toISOString().slice(0, 7);
  const [yrStr, moStr] = monthStr.split('-');
  const yr = Number(yrStr);
  const mo = Number(moStr);
  const daysInMonth = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
  const start = new Date(Date.UTC(yr, mo - 1, 1));
  const end = new Date(Date.UTC(yr, mo, 1));

  const staffRows = await db.staff.findMany({
    where: { restaurantId: actor.restaurantId, isActive: true },
    include: {
      attendances: { where: { date: { gte: start, lt: end } } },
      advances: { where: { date: { gte: start, lt: end } } },
    },
    orderBy: { name: 'asc' },
  });

  const slips = staffRows.map((s) => {
    const base = Number(s.baseMonthlySalary || 0);
    const dailyRate = base / daysInMonth;
    let present = 0;
    let half = 0;
    let absent = 0;
    let leave = 0;
    let weekOff = 0;

    for (const a of s.attendances) {
      if (a.status === 'PRESENT') present++;
      else if (a.status === 'HALF_DAY') half++;
      else if (a.status === 'ABSENT') absent++;
      else if (a.status === 'LEAVE') leave++;
      else if (a.status === 'WEEK_OFF') weekOff++;
    }

    const paidDays = present + leave + weekOff + half * 0.5;
    const grossEarned = Number((dailyRate * paidDays).toFixed(2));
    const deductions = s.advances
      .filter((x) => x.type === 'ADVANCE' || x.type === 'DEDUCTION')
      .reduce((acc, x) => acc + Number(x.amount), 0);
    const bonuses = s.advances
      .filter((x) => x.type === 'BONUS')
      .reduce((acc, x) => acc + Number(x.amount), 0);
    const netPayable = Number(Math.max(0, grossEarned - deductions + bonuses).toFixed(2));

    return {
      staffId: s.id,
      name: s.name,
      role: s.role,
      baseMonthlySalary: base,
      daysInMonth,
      present,
      half,
      absent,
      leave,
      weekOff,
      paidDays,
      grossEarned,
      deductions,
      bonuses,
      netPayable,
    };
  });

  return c.json({ success: true, data: { month: monthStr, slips } });
});

export { hrRouter };
