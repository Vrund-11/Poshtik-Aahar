import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { drainInventoryOperations, enqueueInventoryOperation } from '../modules/inventory/inventory-operations';

test('inventory outbox applies, reverses, and retries exactly once', async (t) => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_inventory_check_20261214');
  assert.equal(process.env.NODE_ENV, 'test');

  const restaurant = await db.restaurant.create({
    data: { name: 'Inventory outbox test', planExpiresAt: new Date(Date.now() + 86400_000) },
  });
  const orderId = randomUUID();
  const retryOrderId = randomUUID();
  t.after(async () => {
    await db.inventoryOperation.deleteMany({ where: { restaurantId: restaurant.id } });
    await db.restaurant.delete({ where: { id: restaurant.id } });
    await db.$disconnect();
  });
  const material = await db.rawMaterial.create({
    data: { restaurantId: restaurant.id, name: 'Flour', unit: 'kg', currentStock: 10 },
  });
  await db.$transaction(tx => enqueueInventoryOperation(tx, {
    restaurantId: restaurant.id, orderId, operation: 'DEDUCT',
    payload: [{ rawMaterialId: material.id, deltaQty: -2 }],
  }));
  assert.equal(await drainInventoryOperations(), 1);
  assert.equal((await db.rawMaterial.findUniqueOrThrow({ where: { id: material.id } })).currentStock.toNumber(), 8);
  assert.equal((await db.inventoryOperation.findUniqueOrThrow({ where: { idempotencyKey: orderId + ':DEDUCT' } })).status, 'COMPLETED');
  await db.$transaction(tx => enqueueInventoryOperation(tx, {
    restaurantId: restaurant.id, orderId, operation: 'DEDUCT',
    payload: [{ rawMaterialId: material.id, deltaQty: -2 }],
  }));
  assert.equal(await drainInventoryOperations(), 0);
  assert.equal(await db.stockMovement.count({ where: { referenceId: orderId, reason: 'ORDER_DEDUCTION' } }), 1);

  await db.$transaction(tx => enqueueInventoryOperation(tx, { restaurantId: restaurant.id, orderId, operation: 'REVERSE' }));
  assert.equal(await drainInventoryOperations(), 1);
  assert.equal((await db.rawMaterial.findUniqueOrThrow({ where: { id: material.id } })).currentStock.toNumber(), 10);
  assert.equal(await db.stockMovement.count({ where: { referenceId: 'void:' + orderId } }), 1);

  const laterMaterialId = 'retry_' + randomUUID().replaceAll('-', '');
  await db.$transaction(tx => enqueueInventoryOperation(tx, {
    restaurantId: restaurant.id, orderId: retryOrderId, operation: 'DEDUCT',
    payload: [{ rawMaterialId: laterMaterialId, deltaQty: -3 }],
  }));
  assert.equal(await drainInventoryOperations(), 1);
  const pending = await db.inventoryOperation.findUniqueOrThrow({ where: { idempotencyKey: retryOrderId + ':DEDUCT' } });
  assert.equal(pending.status, 'PENDING');
  assert.equal(pending.attempts, 1);
  assert.ok(pending.lastError);
  await db.rawMaterial.create({
    data: { id: laterMaterialId, restaurantId: restaurant.id, name: 'Late flour', unit: 'kg', currentStock: 10 },
  });
  await db.inventoryOperation.update({ where: { id: pending.id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
  assert.equal(await drainInventoryOperations(), 1);
  assert.equal((await db.rawMaterial.findUniqueOrThrow({ where: { id: laterMaterialId } })).currentStock.toNumber(), 7);
  assert.equal(await db.stockMovement.count({ where: { referenceId: retryOrderId } }), 1);
  assert.equal((await db.inventoryOperation.findUniqueOrThrow({ where: { id: pending.id } })).status, 'COMPLETED');
});
