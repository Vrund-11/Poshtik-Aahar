import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { once } from 'node:events';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { db } from '@foodmart/database';
import { Pool } from 'pg';
import { signAccessToken } from '../backend/src/lib/jwt';
import { orderRouter } from '../backend/src/modules/order/order.controller';
import { OrderRepository } from '../backend/src/modules/order/order.repository';
import { sseRouter } from '../backend/src/modules/sse/sse.controller';

async function main() {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_http_kds_benchmark_local');
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.ALLOW_HTTP_KDS_BENCHMARK, 'true');
  assert.equal(process.env.USE_MEMORY_CACHE, 'true');
  const uid = randomUUID();
  const restaurant = await db.restaurant.create({ data: {
    name: 'HTTP benchmark', qrOrderingPaused: false, planExpiresAt: new Date(Date.now() + 86400000),
    staff: { create: { name: 'Owner', role: 'OWNER', email: uid + '@example.invalid', passwordHash: 'disabled' } },
    branches: { create: { name: 'Main', address: 'Test', floors: { create: { name: 'Main', tables: { create: { number: 1, capacity: 4, status: 'SEATED' } } } } } },
    menus: { create: { categories: { create: { name: 'Main', items: { create: { name: 'Meal', price: 100 } } } } } },
  }, include: { staff: true, branches: { include: { floors: { include: { tables: true } } } }, menus: { include: { categories: { include: { items: true } } } } } });
  const table = restaurant.branches[0].floors[0].tables[0];
  const item = restaurant.menus[0].categories[0].items[0];
  const guestToken = randomUUID();
  const session = await db.tableSession.create({ data: { tableId: table.id, guestToken, verifyCode: '00', status: 'ACTIVE' } });
  const staff = restaurant.staff[0];
  const token = signAccessToken({ userId: staff.id, restaurantId: restaurant.id, role: 'OWNER', email: staff.email }, '2h');
  const app = new Hono().route('/orders', orderRouter).route('/sse', sseRouter);
  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  const stop = new AbortController();
  const stream = await fetch(base + '/sse/restaurant/' + restaurant.id, { headers: { Authorization: 'Bearer ' + token }, signal: stop.signal });
  assert.equal(stream.status, 200); assert.ok(stream.body);
  const events = new Map<string, number>();
  const eventRounds = new Map<string, number>();
  let connected!: () => void;
  const onConnected = new Promise<void>(resolve => { connected = resolve; });
  const consume = (async () => {
    let pending = '';
    try {
      for await (const chunk of stream.body as any) {
        pending += new TextDecoder().decode(chunk, { stream: true });
        const frames = pending.split(/\r?\n\r?\n/); pending = frames.pop() || '';
        for (const frame of frames) {
          if (/event:\s*CONNECTED/.test(frame)) connected();
          if (/event:\s*NEW_ORDER/.test(frame)) {
            const raw = /^data:\s*(.*)$/m.exec(frame)?.[1];
            if (raw) { const data = JSON.parse(raw); events.set(data.orderId, performance.now()); eventRounds.set(data.orderId, data.roundNumber); }
          }
        }
      }
    } catch (error: any) { if (error?.name !== 'AbortError') throw error; }
  })();
  await Promise.race([onConnected, new Promise((_, reject) => setTimeout(() => reject(new Error('SSE connect timed out')), 5000))]);
  const methods = ['findSessionWithTable', 'findOrderByIdempotencyKey', 'findMenuItemsForRestaurant', 'findTaxConfig', 'countSessionOrders', 'createOrderTransaction'] as const;
  const timings: Record<string, number[]> = Object.fromEntries(methods.map(name => [name, []]));
  for (const name of methods) {
    const original = OrderRepository[name] as (...args: any[]) => Promise<any>;
    (OrderRepository as any)[name] = async (...args: any[]) => {
      const start = performance.now();
      try { return await original.apply(OrderRepository, args); }
      finally { timings[name].push(performance.now() - start); }
    };
  }
  const sampler = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  const results = [];
  for (const concurrency of [1, 5, 10]) {
    for (const name of methods) timings[name] = [];
    const count = 50, samples: Array<{id: string; start: number; http: number}> = [], errors: string[] = [];
    let next = 0;
    const waitCounts: Record<string, number> = {};
    let sampling = true;
    const sampleWaits = (async () => {
      while (sampling) {
        const result = await sampler.query("SELECT state, wait_event_type, wait_event, CASE WHEN query ILIKE '%FOR UPDATE%' THEN 'row-lock' WHEN query ILIKE '%UPDATE%Restaurant%' THEN 'restaurant-update' ELSE 'other-query' END AS query_class FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend' AND state <> 'idle'");
        for (const row of result.rows) {
          const key = row.query_class + ':' + (row.wait_event_type || 'CPU/other') + ':' + (row.wait_event || 'none');
          waitCounts[key] = (waitCounts[key] || 0) + 1;
        }
        await new Promise(resolve => setTimeout(resolve, 5));
      }
    })();
    const startAll = performance.now();
    await Promise.all(Array.from({length: concurrency}, async () => {
      while (true) {
        if (next++ >= count) return;
        const start = performance.now();
        try {
          const response = await fetch(base + '/orders', { method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Guest-Token': guestToken },
            body: JSON.stringify({ sessionId: session.id, clientIdempotencyKey: randomUUID(), items: [{ menuItemId: item.id, quantity: 3 }] }) });
          const body: any = await response.json();
          if (!response.ok || !body.success) throw new Error(body.message || 'HTTP ' + response.status);
          assert.equal(Number(body.data.subtotal), 300);
          samples.push({id: body.data.id, start, http: performance.now() - start});
        } catch (e: any) { errors.push(e.message || String(e)); }
      }
    }));
    const elapsed = performance.now() - startAll;
    sampling = false;
    await sampleWaits;
    const deadline = Date.now() + 5000;
    while (samples.some(s => !events.has(s.id)) && Date.now() < deadline) await new Promise(r => setTimeout(r, 20));
    assert.equal(errors.length, 0, JSON.stringify(errors.slice(0, 3)));
    assert.equal(samples.length, count);
    assert.equal(new Set(samples.map(s => s.id)).size, count);
    assert.ok(samples.every(s => events.has(s.id)), 'Missing KDS event');
    const stats = (v: number[]) => { v.sort((a,b) => a-b); const at = (x: number) => +v[Math.ceil(x*v.length)-1].toFixed(2); return {p50Ms:at(.5),p95Ms:at(.95),p99Ms:at(.99)}; };
    results.push({concurrency, requests:count, errors:errors.length, requestsPerSecond: +(count/(elapsed/1000)).toFixed(2),
      http:stats(samples.map(s => s.http)), requestToKdsEvent:stats(samples.map(s => events.get(s.id)! - s.start)),
      repositoryStages: Object.fromEntries(methods.map(name => [name, timings[name].length ? {count: timings[name].length, ...stats(timings[name])} : {count: 0}])), waitSamples: waitCounts});
  }
  const orders = await db.order.findMany({where:{sessionId:session.id}, select:{id:true,kotNumber:true,roundNumber:true,subtotal:true,items:true}});
  assert.equal(orders.length, 150); assert.equal(new Set(orders.map(o => o.kotNumber)).size, 150);
  assert.equal(new Set(orders.map(o => o.roundNumber)).size, 150);
  assert.ok(orders.every(o => eventRounds.get(o.id) === o.roundNumber));
  assert.ok(orders.every(o => Number(o.subtotal) === 300 && o.items.length === 1 && o.items[0].quantity === 3));
  const ops = await db.inventoryOperation.count({where:{restaurantId:restaurant.id, operation:'DEDUCT'}}); assert.equal(ops, 150);
  await db.order.update({where:{id:orders[0].id},data:{status:'CANCELLED'}});
  const afterCancel = await fetch(base + '/orders', {method:'POST', headers:{'Content-Type':'application/json','X-Guest-Token':guestToken},
    body:JSON.stringify({sessionId:session.id,clientIdempotencyKey:randomUUID(),items:[{menuItemId:item.id,quantity:3}]})});
  const afterBody: any = await afterCancel.json();
  assert.equal(afterCancel.status, 200);
  assert.equal(afterBody.data.roundNumber, 151, 'Cancelled order round must not be reused');
  console.log(JSON.stringify({scope:'same-process QR order HTTP to one authenticated local KDS SSE client; one table, no recipes, Redis disabled; no browser or network latency', node:process.version, duplicateRoundNumbers: orders.length - new Set(orders.map(o => o.roundNumber)).size, results},null,2));
  stop.abort(); await consume; server.close(); await sampler.end(); await db.$disconnect();
}
main().catch(async e => { console.error(e); await db.$disconnect(); process.exit(1); });
