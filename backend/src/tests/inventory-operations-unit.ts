import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enqueueInventoryOperation, inventoryPayloadForItems } from '../modules/inventory/inventory-operations';

test('inventory payload snapshots aggregated recipe use for order items', async () => {
  const tx = {
    menuItemRecipe: { findMany: async () => [
      { menuItemId: 'dish-a', rawMaterialId: 'flour', qtyPerServing: 0.25 },
      { menuItemId: 'dish-a', rawMaterialId: 'oil', qtyPerServing: 0.1 },
      { menuItemId: 'dish-b', rawMaterialId: 'flour', qtyPerServing: 0.5 },
    ] },
  };
  const result = await inventoryPayloadForItems(tx, 'restaurant-a', [
    { menuItemId: 'dish-a', quantity: 2 },
    { menuItemId: 'dish-b', quantity: 1 },
  ]);
  assert.deepEqual(result, [
    { rawMaterialId: 'flour', deltaQty: -1 },
    { rawMaterialId: 'oil', deltaQty: -0.2 },
  ]);
});

test('inventory operation enqueue is stable and idempotent by order and operation', async () => {
  const calls: any[] = [];
  const tx = { inventoryOperation: { upsert: async (input: any) => calls.push(input) } };
  const args = { orderId: 'order-1', restaurantId: 'restaurant-a', operation: 'DEDUCT' as const, payload: [{ rawMaterialId: 'flour', deltaQty: -1 }] };
  await enqueueInventoryOperation(tx, args);
  await enqueueInventoryOperation(tx, args);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].where.idempotencyKey, 'order-1:DEDUCT');
  assert.deepEqual(calls[0].create.payload, args.payload);
  assert.deepEqual(calls[1].update, {});
});
