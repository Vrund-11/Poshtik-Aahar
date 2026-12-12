import { db } from '@foodmart/database';
import { buildSetupChecks } from '@foodmart/shared';
export { getOnboardingReadinessSingleQuery as getOnboardingReadiness } from './onboarding.read-model';

/** Read-only, tenant-scoped snapshot. A configured system still requires operational acceptance. */
export async function getOnboardingReadinessLegacy(restaurantId: string) {
  const [restaurant, activeBranches, availableMenuItems, activeTables, activeStaff, taxConfig] = await Promise.all([
    db.restaurant.findUnique({ where: { id: restaurantId }, select: {
      setupCompleted: true, allowDineIn: true, allowTakeaway: true, allowReservations: true,
      qrOrderingPaused: true, securityMode: true, onlinePayEnabled: true,
      razorpayKeyId: true, razorpaySecretEnc: true, razorpayWebhookSecretEnc: true,
    } }),
    db.branch.count({ where: { restaurantId, isActive: true } }),
    db.menuItem.count({ where: { isAvailable: true, category: { isActive: true, menu: { restaurantId, isActive: true, OR: [{ branchId: null }, { branch: { isActive: true, restaurantId } }] } } } }),
    db.table.count({ where: { isActive: true, floor: { branch: { restaurantId, isActive: true } } } }),
    db.staff.count({ where: { restaurantId, isActive: true } }),
    db.taxConfig.findUnique({ where: { restaurantId }, select: { id: true } }),
  ]);
  if (!restaurant) return null;
  const checks = buildSetupChecks({
    defaultsSaved: restaurant.setupCompleted, activeBranches, availableMenuItems, activeTables, activeStaff,
    taxConfigured: restaurant.setupCompleted && Boolean(taxConfig), allowDineIn: restaurant.allowDineIn, allowTakeaway: restaurant.allowTakeaway,
    allowReservations: restaurant.allowReservations, qrOrderingPaused: restaurant.qrOrderingPaused,
    prepaidRequired: restaurant.securityMode === 'PREPAID_FIRST',
    gatewayConfigured: Boolean(restaurant.onlinePayEnabled && restaurant.razorpayKeyId && restaurant.razorpaySecretEnc && restaurant.razorpayWebhookSecretEnc),
  });
  return {
    checks, remainingRequired: checks.filter(check => check.state === 'required').length,
    configured: checks.every(check => check.state !== 'required'),
  };
}
