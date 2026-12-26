import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { once } from 'node:events';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { Pool } from 'pg';
import { db } from '@foodmart/database';
import { orderRouter } from '../backend/src/modules/order/order.controller';
import { OrderRepository } from '../backend/src/modules/order/order.repository';

// Uses synthetic fixtures and mutates only this explicitly named local database.
async function main() {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_table_contention_bench');
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.ALLOW_TABLE_CONTENTION_BENCHMARK, 'true');
  assert.equal(process.env.USE_MEMORY_CACHE, 'true');

  const restaurant = await db.restaurant.create({data:{
    name:'Table contention benchmark', qrOrderingPaused:false,
    planExpiresAt:new Date(Date.now()+86400000),
    branches:{create:{name:'Main', address:'Test', floors:{create:{name:'Floor',
      tables:{create:Array.from({length:10},(_,i)=>({number:i+1,capacity:4,status:'SEATED' as const}))}}}}},
    menus:{create:{categories:{create:{name:'Menu',items:{create:{name:'Meal',price:100}}}}}}
  },include:{branches:{include:{floors:{include:{tables:true}}}}, menus:{include:{categories:{include:{items:true}}}}}});
  const tables=restaurant.branches[0].floors[0].tables;
  const item=restaurant.menus[0].categories[0].items[0];
  const sessions=await Promise.all(tables.map(async table=>{
    const guestToken=randomUUID();
    const session=await db.tableSession.create({data:{tableId:table.id,guestToken,verifyCode:'00',status:'ACTIVE'}});
    return {id:session.id,guestToken};
  }));
  const app=new Hono().route('/orders',orderRouter);
  const server=serve({fetch:app.fetch,hostname:'127.0.0.1',port:0});
  await once(server,'listening');
  const address=server.address(); assert.ok(address && typeof address!=='string');
  const base='http://127.0.0.1:'+address.port;
  const sampler=new Pool({connectionString:process.env.DATABASE_URL,max:1});
  const original=OrderRepository.createOrderTransaction;
  let stage:number[]=[];
  (OrderRepository as any).createOrderTransaction=async (...args:any[])=>{
    const started=performance.now();
    try { return await (original as any).apply(OrderRepository,args); }
    finally { stage.push(performance.now()-started); }
  };
  async function request(index:number) {
    const s=sessions[index];
    const response=await fetch(base+'/orders',{method:'POST',headers:{
      'Content-Type':'application/json','X-Guest-Token':s.guestToken
    },body:JSON.stringify({sessionId:s.id,clientIdempotencyKey:randomUUID(),
      items:[{menuItemId:item.id,quantity:3}]})});
    const body:any=await response.json();
    if(!response.ok || !body.success) throw new Error('Order request failed: '+response.status);
    assert.equal(Number(body.data.subtotal),300);
    return body.data.id as string;
  }
  // Alternate both scenarios to reduce systematic ordering effects. Only one scenario runs at a time.
  const results:any[]=[];
  for(let round=0;round<3;round++){
    for(const mode of (round%2?['multi','same']:['same','multi'])){
      for(let i=0;i<20;i++) await request(mode==='same'?0:i%10);
      stage=[];
      const latencies:number[]=[], ids:string[]=[], waits:Record<string,number>={};
      let next=0, errors=0, sampling=true;
      const waitPromise=(async()=>{
        while(sampling){
          const q=await sampler.query(`SELECT wait_event_type, wait_event,
            CASE WHEN query ILIKE '%FOR UPDATE%' THEN 'row-lock'
                 WHEN query ILIKE '%UPDATE%Restaurant%' THEN 'restaurant-update'
                 ELSE 'other-query' END AS query_class FROM pg_stat_activity
            WHERE datname=current_database() AND pid<>pg_backend_pid()
            AND backend_type='client backend' AND state <> 'idle' AND wait_event_type='Lock'`);
          for(const row of q.rows) { const k=row.query_class+':'+(row.wait_event||'unknown'); waits[k]=(waits[k]||0)+1; }
          await new Promise(r=>setTimeout(r,5));
        }
      })();
      const beforeCpu=process.cpuUsage(); const start=performance.now();
      await Promise.all(Array.from({length:10},async()=>{
        for(;;){
          const i=next++; if(i>=120)return;
          const begin=performance.now();
          try { ids.push(await request(mode==='same'?0:i%10)); } catch { errors++; }
          latencies.push(performance.now()-begin);
        }
      }));
      const elapsed=performance.now()-start;
      sampling=false; await waitPromise;
      assert.equal(errors,0); assert.equal(ids.length,120); assert.equal(new Set(ids).size,120);
      const rows=await db.order.findMany({where:{id:{in:ids}},select:{id:true,roundNumber:true,sessionId:true,kotNumber:true}});
      assert.equal(rows.length,120); assert.equal(new Set(rows.map(x=>x.kotNumber)).size,120);
      assert.equal(new Set(rows.map(x=>x.sessionId+':'+x.roundNumber)).size,120);
      assert.equal(await db.inventoryOperation.count({where:{orderId:{in:ids},operation:'DEDUCT'}}),120);
      const stats=(data:number[])=>{
        const xs=[...data].sort((a,b)=>a-b); const at=(p:number)=>+xs[Math.ceil(xs.length*p)-1].toFixed(2);
        return {p50Ms:at(.5),p95Ms:at(.95),p99Ms:at(.99)};
      };
      const cpu=process.cpuUsage(beforeCpu);
      results.push({round,mode,concurrency:10,warmup:20,requests:120,errors,
        elapsedMs:+elapsed.toFixed(2),requestsPerSecond:+(120000/elapsed).toFixed(2),
        http:stats(latencies),transaction:stats(stage),lockWaitObservations:waits,
        nodeCpuUserMs:cpu.user/1000,nodeCpuSystemMs:cpu.system/1000,nodeRssMiB:process.memoryUsage().rss/1048576});
    }
  }
  console.log(JSON.stringify({scope:'QR HTTP order, one restaurant, same table vs ten tables; same-process load; no SSE, worker, recipe, or production network',node:process.version,results},null,2));
  (OrderRepository as any).createOrderTransaction=original;
  await sampler.end(); server.close(); await db.$disconnect();
}
main().catch(async error=>{console.error(error);await db.$disconnect();process.exit(1);});
