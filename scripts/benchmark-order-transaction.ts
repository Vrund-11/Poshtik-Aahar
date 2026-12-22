import 'dotenv/config';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { db } from '@foodmart/database';
import { OrderRepository } from '../backend/src/modules/order/order.repository';

// Creates fixture data; only run against the named fresh local disposable database.
async function main() {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_order_benchmark_local');
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.ALLOW_ORDER_BENCHMARK, 'true');
  const runs = [];
  for (const concurrency of [1, 5, 10]) {
    const restaurant = await db.restaurant.create({ data: {
      name: 'Benchmark ' + randomUUID(), planExpiresAt: new Date(Date.now() + 86400_000),
    } });
    const menu = await db.menu.create({ data: { restaurantId: restaurant.id } });
    const category = await db.menuCategory.create({ data: { menuId: menu.id, name: 'Benchmark' } });
    const item = await db.menuItem.create({ data: { categoryId: category.id, name: 'Test dish', price: 100 } });
    const makeOrder = () => OrderRepository.createOrderTransaction({
      restaurantId: restaurant.id, type: 'TAKEAWAY', source: 'TAKEAWAY_COUNTER',
      status: 'RECEIVED', roundNumber: 1, clientIdempotencyKey: 'bench_' + randomUUID(),
      subtotal: 300, taxAmount: 15, cgstAmount: 7.5, sgstAmount: 7.5, totalAmount: 315,
    }, [{ menuItemId: item.id, name: item.name, quantity: 3, unitPrice: 100,
      totalPrice: 300, selectedModifiers: '[]' }], null, { method: 'CASH', confirmedBy: 'benchmark' });
    for (let i = 0; i < 10; i++) await makeOrder();
    const durationMs: number[] = [];
    const errors: string[] = [];
    let next = 0;
    const samples = 200;
    const beforeCpu = process.cpuUsage();
    const start = performance.now();
    await Promise.all(Array.from({ length: concurrency }, async () => {
      for (;;) {
        const n = next++;
        if (n >= samples) return;
        const begin = performance.now();
        try { await makeOrder(); } catch (e: any) { errors.push(String(e?.message || e)); }
        durationMs.push(performance.now() - begin);
      }
    }));
    const elapsedMs = performance.now() - start;
    const cpu = process.cpuUsage(beforeCpu);
    durationMs.sort((a, b) => a - b);
    const percentile = (p: number) => durationMs[Math.ceil(durationMs.length * p) - 1];
    const orders = await db.order.findMany({ where: { restaurantId: restaurant.id },
      select: { id: true, kotNumber: true, totalAmount: true, items: true, payment: true } });
    const ops = await db.inventoryOperation.findMany({ where: { restaurantId: restaurant.id },
      select: { orderId: true, operation: true } });
    assert.equal(errors.length, 0, JSON.stringify(errors.slice(0, 3)));
    assert.equal(orders.length, samples + 10);
    assert.equal(new Set(orders.map(o => o.kotNumber)).size, orders.length);
    assert.ok(orders.every(o => Number(o.totalAmount) === 315 && o.items.length === 1 &&
      o.items[0].quantity === 3 && o.payment?.status === 'CONFIRMED' && Number(o.payment.amount) === 315));
    assert.equal(ops.length, orders.length);
    assert.equal(new Set(ops.map(o => o.orderId)).size, orders.length);
    assert.ok(ops.every(o => o.operation === 'DEDUCT'));
    runs.push({ concurrency, warmup: 10, requests: samples, errors: errors.length,
      p50Ms: percentile(.50), p95Ms: percentile(.95), p99Ms: percentile(.99),
      throughputPerSec: samples / (elapsedMs / 1000), elapsedMs,
      nodeCpuUserMs: cpu.user / 1000, nodeCpuSystemMs: cpu.system / 1000,
      nodeRssMiB: process.memoryUsage().rss / 1024 / 1024 });
  }
  console.log(JSON.stringify({ workload: 'repository createOrderTransaction, paid cash takeaway; one restaurant, one menu item x3, no recipe', node: process.version, platform: process.platform, arch: process.arch, runs }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
