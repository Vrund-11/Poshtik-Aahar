import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { OrderRepository } from '../../backend/src/modules/order/order.repository';

// Destructive synthetic fixtures. Run only in the exact disposable database.
test('QR order transaction candidate contract for a future Rust comparison', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_rust_order_contract_local');
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.ALLOW_RUST_ORDER_CONTRACT, 'true');
  t.after(async () => db.$disconnect());

  const restaurant = await db.restaurant.create({ data: {
    name: 'Synthetic Rust order contract', planExpiresAt: new Date(Date.now() + 86400000),
    branches: { create: { name: 'Main', address: 'Test', floors: { create: { name: 'Main',
      tables: { create: { number: 1, capacity: 4, status: 'SEATED' } } } } } },
    menus: { create: { categories: { create: { name: 'Main',
      items: { create: { name: 'Synthetic dish', price: 100 } } } } } },
  }, include: {
    branches: { include: { floors: { include: { tables: true } } } },
    menus: { include: { categories: { include: { items: true } } } },
  } });
  const table = restaurant.branches[0].floors[0].tables[0];
  const item = restaurant.menus[0].categories[0].items[0];
  const session = await db.tableSession.create({ data: {
    tableId: table.id, status: 'ACTIVE', verifyCode: '00',
  } });
  const material = await db.rawMaterial.create({ data: {
    restaurantId: restaurant.id, name: 'Synthetic ingredient', unit: 'kg', currentStock: 20,
  } });
  await db.menuItemRecipe.create({ data: {
    menuItemId: item.id, rawMaterialId: material.id, qtyPerServing: 1,
  } });
  const key = () => 'contract_' + randomUUID();
  const place = (idempotencyKey: string, itemId = item.id) => OrderRepository.createOrderTransaction({
    sessionId: session.id, restaurantId: restaurant.id, type: 'DINE_IN', source: 'QR_GUEST',
    status: 'RECEIVED', roundNumber: 1, clientIdempotencyKey: idempotencyKey,
    subtotal: 200, taxAmount: 10, cgstAmount: 5, sgstAmount: 5, totalAmount: 210,
    orderedByName: 'Guest',
  }, [{
    menuItemId: itemId, name: item.name, quantity: 2, unitPrice: 100, totalPrice: 200,
    selectedModifiers: '[]',
  }], table.id);

  const keys = Array.from({ length: 8 }, key);
  const orders = await Promise.all(keys.map(k => place(k)));
  assert.deepEqual(orders.map(o => o.roundNumber).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(new Set(orders.map(o => o.kotNumber)).size, 8);
  assert.ok(orders.every(o => Number(o.totalAmount) === 210 && o.items.length === 1 &&
    o.items[0].quantity === 2 && Number(o.items[0].unitPrice) === 100));
  const operations = await db.inventoryOperation.findMany({
    where: { restaurantId: restaurant.id }, orderBy: { createdAt: 'asc' },
  });
  assert.equal(operations.length, 8);
  for (const op of operations) {
    assert.equal(op.operation, 'DEDUCT');
    assert.equal(op.idempotencyKey, op.orderId + ':DEDUCT');
    assert.deepEqual(op.payload, [{ rawMaterialId: material.id, deltaQty: -2 }]);
  }
  assert.equal((await db.rawMaterial.findUniqueOrThrow({ where: { id: material.id } })).currentStock.toNumber(), 20);
  assert.equal((await db.table.findUniqueOrThrow({ where: { id: table.id } })).status, 'ORDER_PENDING');

  // Duplicate keys and a foreign-key error must roll back KOT increments and all writes.
  const before = await db.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { kotSeq: true } });
  await assert.rejects(place(keys[0]), (error: any) => error?.code === 'P2002');
  await assert.rejects(place(key(), 'missing-menu-item'), (error: any) => error?.code === 'P2003');
  const after = await db.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { kotSeq: true } });
  assert.equal(after.kotSeq, before.kotSeq);
  assert.equal(await db.order.count({ where: { sessionId: session.id } }), 8);
  assert.equal(await db.inventoryOperation.count({ where: { restaurantId: restaurant.id } }), 8);

  await db.order.update({ where: { id: orders[0].id }, data: { status: 'CANCELLED' } });
  const next = await place(key());
  assert.equal(next.roundNumber, 9, 'cancelled rounds are not reused');
  await db.tableSession.update({ where: { id: session.id }, data: { status: 'CLOSED' } });
  await assert.rejects(place(key()), /session is no longer active/);
  assert.equal(await db.order.count({ where: { sessionId: session.id } }), 9);
});
