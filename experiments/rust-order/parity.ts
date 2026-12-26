import { strict as assert } from 'node:assert';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { writeFile } from 'node:fs/promises';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { db } from '@foodmart/database';
import { OrderRepository } from '../../backend/src/modules/order/order.repository';

async function main() {
  const url = new URL(process.env.DATABASE_URL || '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/foodmart_rust_order_candidate_ci');
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.ALLOW_RUST_ORDER_CANDIDATE, 'true');

  const fixture = async () => {
    const rest = await db.restaurant.create({ data: {
      name:'Synthetic comparison', planExpiresAt:new Date(Date.now()+86400000),
      branches:{create:{name:'Main',address:'Test',floors:{create:{name:'Main',tables:{create:{number:1,capacity:4,status:'SEATED'}}}}}},
      menus:{create:{categories:{create:{name:'Food',items:{create:{name:'Synthetic dish',price:100}}}}}},
    }, include:{branches:{include:{floors:{include:{tables:true}}}},menus:{include:{categories:{include:{items:true}}}}} });
    const table = rest.branches[0].floors[0].tables[0], item = rest.menus[0].categories[0].items[0];
    const session = await db.tableSession.create({data:{tableId:table.id,status:'ACTIVE',verifyCode:'00'}});
    const material = await db.rawMaterial.create({data:{restaurantId:rest.id,name:'ingredient',unit:'kg',currentStock:20}});
    await db.menuItemRecipe.create({data:{menuItemId:item.id,rawMaterialId:material.id,qtyPerServing:1}});
    return {restaurantId:rest.id,tableId:table.id,sessionId:session.id,menuItemId:item.id,materialId:material.id};
  };
  const a=await fixture(), b=await fixture();
  const app=new Hono();
  app.post('/order',async c => {
    const x=await c.req.json();
    try {
      const o=await OrderRepository.createOrderTransaction({
        sessionId:x.sessionId,restaurantId:x.restaurantId,type:'DINE_IN',source:'QR_GUEST',status:'RECEIVED',
        roundNumber:1,clientIdempotencyKey:x.key,subtotal:200,taxAmount:10,cgstAmount:5,sgstAmount:5,
        totalAmount:210,orderedByName:'Guest',
      },[{menuItemId:x.menuItemId,name:'Synthetic dish',quantity:2,unitPrice:100,totalPrice:200,selectedModifiers:'[]'}],x.tableId);
      return c.json({id:o.id,roundNumber:o.roundNumber,kotNumber:o.kotNumber});
    } catch(e:any) {
      return c.json({error:e?.code==='P2002'?'duplicate':e?.code==='P2003'?'foreign_key':'rejected'},409);
    }
  });
  const server=serve({fetch:app.fetch,hostname:'127.0.0.1',port:3103});
  await once(server,'listening');
  const post=async (port:number,body:object) => {
    const response=await fetch('http://127.0.0.1:'+port+'/order',{method:'POST',
      headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    return {status:response.status,data:await response.json() as any};
  };
  const ready=async () => {
    for(let i=0;i<100;i++) {
      try { await fetch('http://127.0.0.1:3102/'); return; } catch { await new Promise(r=>setTimeout(r,100)); }
    }
    throw new Error('Rust candidate not listening');
  };
  try {
    await ready();
    const submit=async (port:number, f:typeof a, key:string, menuItemId=f.menuItemId) =>
      post(port,{...f,menuItemId,key});
    const nodeKeys=Array.from({length:8},()=>randomUUID());
    const rustKeys=Array.from({length:8},()=>randomUUID());
    const [node,rust]=await Promise.all([
      Promise.all(nodeKeys.map(key=>submit(3103,a,key))),
      Promise.all(rustKeys.map(key=>submit(3102,b,key))),
    ]);
    for(const rows of [node,rust]) {
      assert.ok(rows.every(x=>x.status===200));
      assert.deepEqual(rows.map(x=>x.data.roundNumber).sort((x,y)=>x-y),[1,2,3,4,5,6,7,8]);
      assert.equal(new Set(rows.map(x=>x.data.kotNumber)).size,8);
    }
    for(const [port,f,first] of [[3103,a,nodeKeys[0]],[3102,b,rustKeys[0]]] as const) {
      const before=await db.restaurant.findUniqueOrThrow({where:{id:f.restaurantId},select:{kotSeq:true}});
      assert.equal((await submit(port,f,first)).data.error,'duplicate');
      assert.equal((await submit(port,f,randomUUID(),'missing-item')).data.error,'foreign_key');
      assert.equal((await db.restaurant.findUniqueOrThrow({where:{id:f.restaurantId}})).kotSeq,before.kotSeq);
      assert.equal(await db.order.count({where:{sessionId:f.sessionId}}),8);
      const ops=await db.inventoryOperation.findMany({where:{restaurantId:f.restaurantId}});
      assert.equal(ops.length,8);
      for (const op of ops) {
        assert.equal(op.operation, 'DEDUCT');
        assert.deepEqual(op.payload, [{rawMaterialId:f.materialId,deltaQty:-2}]);
      }
      assert.equal(Number((await db.rawMaterial.findUniqueOrThrow({where:{id:f.materialId}})).currentStock),20);
      assert.equal((await db.table.findUniqueOrThrow({where:{id:f.tableId}})).status,'ORDER_PENDING');
      const order=await db.order.findFirstOrThrow({where:{sessionId:f.sessionId},include:{items:true}});
      assert.equal(Number(order.totalAmount),210); assert.equal(order.items.length,1); assert.equal(order.items[0].quantity,2);
      await db.order.update({where:{id:order.id},data:{status:'CANCELLED'}});
      assert.equal((await submit(port,f,randomUUID())).data.roundNumber,9);
      await db.tableSession.update({where:{id:f.sessionId},data:{status:'CLOSED'}});
      assert.equal((await submit(port,f,randomUUID())).data.error,'rejected');
      assert.equal(await db.order.count({where:{sessionId:f.sessionId}}),9);
    }
    const nodeBench=await fixture(), rustBench=await fixture();
    const submitBench=async (port:number, fixture:typeof a) => post(port,{...fixture,key:randomUUID()});
    for(let i=0;i<10;i++) {
      assert.equal((await submitBench(3103,nodeBench)).status,200);
      assert.equal((await submitBench(3102,rustBench)).status,200);
    }
    const sample=async (name:string,port:number,f:typeof a) => {
      const durations:number[]=[]; let next=0, errors=0;
      const start=performance.now();
      await Promise.all(Array.from({length:8},async()=>{while(true) {
        if(next++>=80) return;
        const begin=performance.now();
        try {if((await submitBench(port,f)).status!==200) errors++;} catch {errors++;}
        durations.push(performance.now()-begin);
      }}));
      const elapsed=performance.now()-start; durations.sort((x,y)=>x-y);
      const at=(p:number)=>Number(durations[Math.ceil(durations.length*p)-1].toFixed(2));
      assert.equal(errors,0);
      return {name,requests:80,concurrency:8,errors,p50Ms:at(.5),p95Ms:at(.95),p99Ms:at(.99),
        throughputPerSecond:Number((80000/elapsed).toFixed(2))};
    };
    const measurements=[];
    for(let round=0;round<4;round++) {
      const order = round%2 ? [['rust',3102,rustBench],['node',3103,nodeBench]] as const :
        [['node',3103,nodeBench],['rust',3102,rustBench]] as const;
      for(const [name,port,f] of order) measurements.push({round,...await sample(name,port,f)});
    }
    for(const f of [nodeBench,rustBench]) {
      const orders=await db.order.findMany({where:{sessionId:f.sessionId},select:{id:true,roundNumber:true,kotNumber:true}});
      assert.equal(orders.length,330);
      assert.equal(new Set(orders.map(o=>o.roundNumber)).size,330);
      assert.equal(new Set(orders.map(o=>o.kotNumber)).size,330);
      assert.equal(await db.inventoryOperation.count({where:{restaurantId:f.restaurantId,operation:'DEDUCT'}}),330);
    }
    const report={parity:'passed',scope:'fixed one-item QR repository transaction only',
      cases:['8 simultaneous orders','unique rounds and KOT','inventory snapshot','duplicate key rollback',
        'foreign key rollback','cancelled round not reused','closed session'],
      limitations:'synthetic local Postgres; excludes auth, full API, pricing, loyalty, payment, SSE, CPU/memory and full model parity; Node shares process with load generator',measurements};
    const json=JSON.stringify(report,null,2);
    await writeFile('order-comparison.json',json+'\n');
    console.log(json);
  } finally {
    server.close();
    await db.$disconnect();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
