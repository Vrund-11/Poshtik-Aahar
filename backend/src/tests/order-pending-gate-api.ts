import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { OrderRepository } from '../modules/order/order.repository';

test('pending gateway orders cannot enter kitchen or void paths', async t => {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_order_pending_gate_20261216');
  assert.equal(process.env.NODE_ENV, 'test');

  const restaurant = await db.restaurant.create({
    data: { name: 'Pending order gate', planExpiresAt: new Date(Date.now() + 86400_000) },
  });
  t.after(async () => {
    await db.inventoryOperation.deleteMany({ where: { restaurantId: restaurant.id } });
    await db.order.deleteMany({ where: { restaurantId: restaurant.id } });
    await db.restaurant.delete({ where: { id: restaurant.id } });
    await db.$disconnect();
  });
  const order = await db.order.create({
    data: {
      restaurantId: restaurant.id, type: 'TAKEAWAY', source: 'TAKEAWAY_ONLINE',
      subtotal: 100, totalAmount: 100, paymentStatus: 'PENDING',
      gatewayOrderId: 'fm_' + randomUUID(),
    },
  });

  await assert.rejects(
    OrderRepository.updateOrderStatusAndTable(order.id, 'PREPARING', null, null),
    /Payment pending/
  );
  await assert.rejects(OrderRepository.voidOrder(order.id, 'Test', 'staff'), /Payment pending/);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status, 'RECEIVED');
  assert.equal(await db.inventoryOperation.count({ where: { orderId: order.id } }), 0);

  await db.order.update({ where: { id: order.id }, data: { paymentStatus: 'CONFIRMED', gatewayOrderId: 'order_' + randomUUID().replaceAll('-', '') } });
  await OrderRepository.updateOrderStatusAndTable(order.id, 'PREPARING', null, null);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status, 'PREPARING');
  await assert.rejects(
    OrderRepository.updateOrderStatusAndTable(order.id, 'CANCELLED', null, null),
    /authorized void/
  );
  await OrderRepository.voidOrder(order.id, 'Test', 'staff');
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status, 'CANCELLED');
  assert.equal(await db.inventoryOperation.count({ where: { orderId: order.id, operation: 'REVERSE' } }), 1);
  await assert.rejects(OrderRepository.updateOrderStatusAndTable(order.id, 'READY', null, null), /already cancelled/);
  await assert.rejects(OrderRepository.voidOrder(order.id, 'Again', 'staff'), /already cancelled/);
});
