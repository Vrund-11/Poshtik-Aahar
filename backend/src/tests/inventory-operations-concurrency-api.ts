import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { db } from '@foodmart/database';
import { enqueueInventoryOperation } from '../modules/inventory/inventory-operations';

function runWorker(): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      'node_modules/tsx/dist/cli.mjs', 'backend/src/tests/inventory-worker-child.ts',
    ], { cwd: process.cwd(), env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve() : reject(new Error('Worker failed: ' + output)));
  });
}

test('parallel inventory workers claim once and recover a stale claim', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_inventory_concurrency_20261216');
  assert.equal(process.env.NODE_ENV, 'test');

  const restaurant = await db.restaurant.create({
    data: { name: 'Inventory concurrency ' + randomUUID(), planExpiresAt: new Date(Date.now() + 86400_000) },
  });
  t.after(async () => {
    await db.inventoryOperation.deleteMany({ where: { restaurantId: restaurant.id } });
    await db.restaurant.delete({ where: { id: restaurant.id } });
    await db.$disconnect();
  });
  const material = await db.rawMaterial.create({
    data: { restaurantId: restaurant.id, name: 'Flour', unit: 'kg', currentStock: 100 },
  });

  for (let n = 0; n < 30; n++) {
    await db.$transaction(tx => enqueueInventoryOperation(tx, {
      restaurantId: restaurant.id, orderId: randomUUID(), operation: 'DEDUCT',
      payload: [{ rawMaterialId: material.id, deltaQty: -1 }],
    }));
  }
  await Promise.all([runWorker(), runWorker(), runWorker()]);
  assert.equal(await db.inventoryOperation.count({ where: { restaurantId: restaurant.id, status: 'COMPLETED' } }), 30);
  assert.equal(await db.stockMovement.count({ where: { rawMaterialId: material.id, reason: 'ORDER_DEDUCTION' } }), 30);
  assert.equal((await db.rawMaterial.findUniqueOrThrow({ where: { id: material.id } })).currentStock.toNumber(), 70);

  const orderId = randomUUID();
  await db.$transaction(tx => enqueueInventoryOperation(tx, {
    restaurantId: restaurant.id, orderId, operation: 'DEDUCT',
    payload: [{ rawMaterialId: material.id, deltaQty: -1 }],
  }));
  await db.inventoryOperation.update({
    where: { idempotencyKey: orderId + ':DEDUCT' },
    data: { status: 'PROCESSING', attempts: 1, updatedAt: new Date(Date.now() - 180_000) },
  });
  await runWorker();
  assert.equal((await db.inventoryOperation.findUniqueOrThrow({
    where: { idempotencyKey: orderId + ':DEDUCT' },
  })).status, 'COMPLETED');
  assert.equal(await db.stockMovement.count({ where: { rawMaterialId: material.id, reason: 'ORDER_DEDUCTION' } }), 31);
  assert.equal((await db.rawMaterial.findUniqueOrThrow({ where: { id: material.id } })).currentStock.toNumber(), 69);
});
