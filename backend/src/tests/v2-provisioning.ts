import 'dotenv/config';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { db } from '@foodmart/database';
import { signAccessToken } from '../lib/jwt';
import { OUTLET_PRESETS } from '@foodmart/shared';

const base = 'http://127.0.0.1:5000/api/v1';
async function req(path: string, token?: string, body?: unknown) {
  const response = await fetch(base+path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer '+token } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json(), headers: response.headers };
}
async function run() {
  if (process.env.ALLOW_SEEDED_DB_TESTS !== 'true' || process.env.NODE_ENV === 'production') throw new Error('Seed-only opt-in required');
  const admin = await db.admin.findFirst({select:{id:true,email:true}});
  assert.ok(admin, 'Seed admin missing');
  const adminToken = signAccessToken({ userId: admin.id, email: admin.email, role: 'ADMIN' });
  const key = crypto.randomUUID();
  const email = 'v2-fixture-'+key+'@example.invalid';
  const body = {name:'V2 fixture '+key,ownerName:'Fixture Owner',ownerEmail:email,ownerPhone:'9876543210',plan:'BASIC',planDurationDays:30,allowDineIn:true,allowTakeaway:true,allowReservations:true,initialOutlet:{name:'Test outlet',address:'Fixture address only',floorName:'Ground floor',tableCount:3,tableCapacity:4}};
  try {
    assert.equal((await req('/admin/restaurants', undefined, body)).status,401);
    assert.equal((await req('/admin/restaurants',adminToken,{...body,initialOutlet:{...body.initialOutlet,tableCount:6}})).status,400);
    const created = await req('/admin/restaurants',adminToken,body);
    assert.equal(created.status,200);
    const id = created.data.data.restaurant.id as string;
    const owner = created.data.data.owner;
    assert.equal(created.data.data.provisioning.tables,3);
    assert.equal(created.data.data.provisioning.credentialDelivery,'MANUAL');
    assert.equal(created.headers.get('cache-control'),'no-store');
    assert.equal(JSON.stringify(created.data).includes('passwordHash'),false);
    const duplicates = await Promise.all([req('/admin/restaurants',adminToken,body),req('/admin/restaurants',adminToken,{...body,ownerEmail:email.toUpperCase()})]);
    assert.ok(duplicates.every(r=>r.status===409));
    const stored = await db.restaurant.findUniqueOrThrow({where:{id},include:{branches:{include:{floors:{include:{tables:true}}}},staff:true,menus:true}});
    assert.equal(stored.branches.length,1);
    assert.equal(stored.branches[0].floors[0].tables.length,3);
    assert.equal(new Set(stored.branches[0].floors[0].tables.map(t=>t.shortCode)).size,3);
    assert.equal(stored.staff.length,1);
    assert.equal(stored.menus.length,1);
    assert.equal(stored.setupCompleted,false);
    assert.equal(stored.qrOrderingPaused,true);
    assert.equal(stored.onlinePayEnabled,false);
    const tax = await db.taxConfig.findUniqueOrThrow({where:{restaurantId:id}});
    assert.equal(Number(tax.gstPercent),0);
    assert.equal(tax.isActive,false);
    const adminReadiness = await req('/admin/restaurants/'+id+'/readiness',adminToken);
    assert.equal(adminReadiness.status,200);
    assert.equal(adminReadiness.data.data.checks.find((c:any)=>c.id==='tax').state,'required');
    const login = await req('/auth/staff/login',undefined,{email,password:owner.temporaryPassword});
    assert.equal(login.status,200);
    assert.equal(login.data.user.mustChangePassword,true);
    const ownerToken = login.data.accessToken;
    const config={...OUTLET_PRESETS.CASUAL_DINEIN,placeType:'CASUAL_DINEIN',gstPercent:5};
    assert.equal((await req('/owner/onboarding',ownerToken,config)).status,403);
    assert.equal((await req('/admin/restaurants/'+id+'/readiness',ownerToken)).status,403);
    const change = await req('/auth/staff/change-first-password',ownerToken,{newPassword:crypto.randomBytes(18).toString('base64url')});
    assert.equal(change.status,200);
    assert.equal((await req('/auth/staff/change-first-password',ownerToken,{newPassword:crypto.randomBytes(18).toString('base64url')})).status,403);
    assert.equal((await req('/owner/onboarding',ownerToken,config)).status,200);
    const ownerReadiness = await req('/owner/onboarding/readiness',ownerToken);
    assert.equal(ownerReadiness.status,200);
    assert.equal(ownerReadiness.data.data.checks.find((c:any)=>c.id==='tax').state,'complete');
    assert.equal(ownerReadiness.data.data.checks.find((c:any)=>c.id==='menu').state,'required');
    assert.equal(ownerReadiness.data.data.checks.find((c:any)=>c.id==='qr').state,'required');
    assert.deepEqual((await req('/admin/restaurants/'+id+'/readiness',adminToken)).data.data,ownerReadiness.data.data);
    console.log('V2_PROVISIONING_HANDOFF_PASSED');
  } finally {
    // Delete only this invocation's synthetic fixture, never other tenants.
    const fixture = await db.staff.findUnique({where:{email},select:{restaurantId:true,restaurant:{select:{name:true}}}});
    if (fixture?.restaurant.name===body.name) {
      await db.$transaction([db.taxConfig.deleteMany({where:{restaurantId:fixture.restaurantId}}),db.restaurant.delete({where:{id:fixture.restaurantId}})]);
    }
    await db.$disconnect();
  }
}
run().catch(async error=>{console.error('Provisioning regression failed:',error instanceof Error ? error.message : 'unknown');await db.$disconnect();process.exitCode=1;});
