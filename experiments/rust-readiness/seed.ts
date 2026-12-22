import { db } from '@foodmart/database';
const url = new URL(process.env.DATABASE_URL || '');
if (process.env.ALLOW_RUST_BENCH !== 'true' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
    !/^\/foodmart_rust_bench_[a-z0-9_]+$/.test(url.pathname) || url.search) {
  throw new Error('A local disposable benchmark database is required');
}
async function main() {
  const cases = [
    { id: 'bench_empty', setupCompleted: false, allowDineIn: true, allowTakeaway: true, allowReservations: true, qrOrderingPaused: true, securityMode: 'VERIFY_CODE' as const },
    { id: 'bench_takeaway', setupCompleted: true, allowDineIn: false, allowTakeaway: true, allowReservations: false, qrOrderingPaused: true, securityMode: 'VERIFY_CODE' as const },
    { id: 'bench_dine', setupCompleted: true, allowDineIn: true, allowTakeaway: false, allowReservations: true, qrOrderingPaused: false, securityMode: 'VERIFY_CODE' as const },
    { id: 'bench_prepaid', setupCompleted: true, allowDineIn: true, allowTakeaway: true, allowReservations: true, qrOrderingPaused: false, securityMode: 'PREPAID_FIRST' as const, onlinePayEnabled: true, razorpayKeyId: 'fixture', razorpaySecretEnc: 'fixture', razorpayWebhookSecretEnc: 'fixture' },
    { id: 'bench_invalid_services', setupCompleted: true, allowDineIn: false, allowTakeaway: false, allowReservations: true, qrOrderingPaused: false, securityMode: 'PREPAID_FIRST' as const },
  ];
  for (const item of cases) {
    await db.restaurant.create({ data: { ...item, name: 'Synthetic fixture', planExpiresAt: new Date('2099-01-01') } });
    if (item.id !== 'bench_empty') {
      await db.branch.create({ data: { restaurantId: item.id, name: 'Test branch', address: 'Fixture',
        floors: { create: { name: 'Test floor', tables: { create: { number: 1, capacity: 2, isActive: item.allowDineIn } } } } } });
      await db.staff.create({ data: { restaurantId: item.id, name: 'Test', email: item.id + '@example.invalid', passwordHash: 'disabled', role: 'OWNER' } });
      await db.menu.create({ data: { restaurantId: item.id, categories: { create: { name: 'Test',
        items: { create: [{ name: 'Available', price: 50 }, { name: 'Unavailable', price: 100, isAvailable: false }] } } } } });
      await db.taxConfig.create({ data: { restaurantId: item.id } });
    }
  }
}
main().finally(() => db.$disconnect()).catch(() => { console.error('Fixture creation failed'); process.exitCode = 1; });
