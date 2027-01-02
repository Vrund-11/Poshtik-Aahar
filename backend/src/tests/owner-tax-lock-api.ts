import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { ownerRouter } from '../modules/owner/owner.controller';

test('owner tax settings are tenant scoped, authorized and concurrent creation safe', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_owner_tax_lock_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  t.after(async () => { await db.$disconnect(); });
  const restaurant = await db.restaurant.create({ data: {
    name: 'Tax owner', planExpiresAt: new Date(Date.now() + 86400000),
    staff: { create: [
      { name: 'Owner', email: randomUUID() + '@example.invalid', passwordHash: 'disabled', role: 'OWNER' },
      { name: 'Chef', email: randomUUID() + '@example.invalid', passwordHash: 'disabled', role: 'CHEF' },
    ] },
  }, include: { staff: true } });
  const owner = restaurant.staff.find(x => x.role === 'OWNER')!;
  const chef = restaurant.staff.find(x => x.role === 'CHEF')!;
  const token = (staff: typeof owner) => signAccessToken({ userId: staff.id, email: staff.email, role: staff.role });
  const request = (access: string, method = 'GET', body?: object) => ownerRouter.request('/tax', {
    method, headers: { authorization: 'Bearer ' + access, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  assert.equal((await request(token(chef), 'PATCH', { gstPercent: 12 })).status, 403);
  const gets = await Promise.all([request(token(owner)), request(token(owner))]);
  assert.ok(gets.every(r => r.status === 200));
  assert.equal(await db.taxConfig.count({ where: { restaurantId: restaurant.id } }), 1);
  assert.equal((await request(token(owner), 'PATCH', { gstPercent: 12, cgstPercent: 6, sgstPercent: 6 })).status, 200);
  const saved = await db.taxConfig.findUniqueOrThrow({ where: { restaurantId: restaurant.id } });
  assert.equal(Number(saved.gstPercent), 12);

  // The owner writer must wait while the ordering transaction owns the restaurant row.
  let unlock!: () => void;
  let acquired!: () => void;
  const locked = new Promise<void>(resolve => { acquired = resolve; });
  const proceed = new Promise<void>(resolve => { unlock = resolve; });
  const ordering = db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Restaurant" WHERE id = ${restaurant.id} FOR UPDATE`;
    acquired();
    await proceed;
  }, { timeout: 15000 });
  await locked;
  const pendingPatch = request(token(owner), 'PATCH', { gstPercent: 18, cgstPercent: 9, sgstPercent: 9 });
  try {
    const deadline = Date.now() + 5000;
    let waiting = false;
    while (Date.now() < deadline && !waiting) {
      const rows = await db.$queryRaw<Array<{ waiting: boolean }>>`
        SELECT EXISTS (
          SELECT 1 FROM pg_stat_activity
          WHERE datname = current_database() AND pid <> pg_backend_pid()
            AND wait_event_type = 'Lock' AND cardinality(pg_blocking_pids(pid)) > 0
            AND query LIKE '%SELECT id FROM "Restaurant"%FOR UPDATE%'
        ) AS waiting`;
      waiting = rows[0]?.waiting === true;
      if (!waiting) await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(waiting, true, 'owner tax PATCH should wait on the restaurant row lock');
    assert.equal(Number((await db.taxConfig.findUniqueOrThrow({ where: { restaurantId: restaurant.id } })).gstPercent), 12);
  } finally {
    unlock();
    await ordering;
  }
  assert.equal((await pendingPatch).status, 200);
  assert.equal(Number((await db.taxConfig.findUniqueOrThrow({ where: { restaurantId: restaurant.id } })).gstPercent), 18);
});
