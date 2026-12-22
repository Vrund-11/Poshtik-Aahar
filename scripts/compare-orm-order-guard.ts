import 'dotenv/config';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { db } from '@foodmart/database';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';

// Disposable local PostgreSQL only; this compares the order status guard,
// not the full order transaction or HTTP path.
async function main() {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_orm_comparison_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  const pool = new Pool({ connectionString: url.toString(), max: 8 });
  const drizzleDb = drizzle(pool);
  let restaurantId = '';
  const transition = async (kind: 'prisma' | 'drizzle', id: string, failAfter = false) => {
    if (kind === 'prisma') return db.$transaction(async tx => {
      const result = await tx.order.updateMany({
        where: { id, status: { not: 'CANCELLED' },
          OR: [{ gatewayOrderId: null }, { paymentStatus: 'CONFIRMED' }] },
        data: { status: 'PREPARING' },
      });
      if (result.count !== 1) throw new Error('guard rejected');
      if (failAfter) throw new Error('rollback');
      return (await tx.order.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;
    });
    return drizzleDb.transaction(async tx => {
      const updated = await tx.execute(sql`UPDATE "Order" SET status = 'PREPARING'::"OrderStatus", "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${id} AND status <> 'CANCELLED'::"OrderStatus"
          AND ("gatewayOrderId" IS NULL OR "paymentStatus" = 'CONFIRMED'::"PaymentStatus") RETURNING id`);
      if (updated.rowCount !== 1) throw new Error('guard rejected');
      if (failAfter) throw new Error('rollback');
      const result = await tx.execute<{status: string}>(sql`SELECT status FROM "Order" WHERE id = ${id}`);
      return result.rows[0].status;
    });
  };
  try {
    const restaurant = await db.restaurant.create({ data: { name: 'ORM isolated comparison', planExpiresAt: new Date(Date.now() + 86400000) } });
    restaurantId = restaurant.id;
    const make = (gatewayOrderId: string | null, paymentStatus: 'PENDING' | 'CONFIRMED', status: 'RECEIVED' | 'CANCELLED' = 'RECEIVED') =>
      db.order.create({ data: { restaurantId, type: 'TAKEAWAY', source: 'TAKEAWAY_COUNTER', subtotal: 10,
        totalAmount: 10, status, gatewayOrderId, paymentStatus } });
    for (const kind of ['prisma', 'drizzle'] as const) {
      const permitted = await make(null, 'PENDING');
      assert.equal(await transition(kind, permitted.id), 'PREPARING');
      const captured = await make('order_capture_' + kind, 'CONFIRMED');
      assert.equal(await transition(kind, captured.id), 'PREPARING');
      for (const row of [await make('order_pending_' + kind, 'PENDING'), await make(null, 'PENDING', 'CANCELLED')]) {
        await assert.rejects(transition(kind, row.id), /guard rejected/);
        assert.equal((await db.order.findUniqueOrThrow({where:{id:row.id}})).status, row.status);
      }
      const rollback = await make(null, 'PENDING');
      await assert.rejects(transition(kind, rollback.id, true), /rollback/);
      assert.equal((await db.order.findUniqueOrThrow({where:{id:rollback.id}})).status, 'RECEIVED');
    }
    const ids = { prisma: (await make(null, 'PENDING')).id, drizzle: (await make(null, 'PENDING')).id };
    const samples: Record<string, number[]> = { prisma: [], drizzle: [] };
    for (let i = 0; i < 110; i++) {
      for (const kind of (i % 2 ? ['drizzle', 'prisma'] : ['prisma', 'drizzle']) as Array<'prisma' | 'drizzle'>) {
        await db.order.update({ where: {id: ids[kind]}, data: {status: 'RECEIVED'} });
        const start = performance.now();
        assert.equal(await transition(kind, ids[kind]), 'PREPARING');
        const elapsed = performance.now() - start;
        if (i >= 10) samples[kind].push(elapsed);
      }
    }
    const metrics = Object.fromEntries(Object.entries(samples).map(([kind, times]) => {
      times.sort((a,b) => a-b);
      const at = (p: number) => Number(times[Math.ceil(times.length*p)-1].toFixed(3));
      return [kind, {samples: times.length, p50Ms: at(.5), p95Ms: at(.95), p99Ms: at(.99)}];
    }));
    console.log(JSON.stringify({scope:'order status guard only; no HTTP, table update, inventory, parallel load or full order parity',
      concurrency:1, warmupPerVariant:10, parity:'pass: permitted, confirmed, pending, cancelled, rollback', metrics}, null, 2));
  } finally {
    if (restaurantId) {
      await db.order.deleteMany({where:{restaurantId}});
      await db.restaurant.delete({where:{id:restaurantId}});
    }
    await pool.end();
    await db.$disconnect();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
