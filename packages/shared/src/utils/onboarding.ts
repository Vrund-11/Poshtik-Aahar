/** Recommended starting points, not subscription entitlements or tax advice. */
export type PlaceType = 'CAFE_SNACKS' | 'CASUAL_DINEIN' | 'TAKEAWAY_CLOUD' | 'FINE_DINE';
export type OutletDefaults = {
  teamTemplate: 'SOLO_CAFE' | 'WAITER_KITCHEN' | 'FULL_TEAM';
  securityMode: 'OPEN' | 'VERIFY_CODE' | 'PREPAID_FIRST';
  allowDineIn: boolean;
  allowTakeaway: boolean;
  allowReservations: boolean;
};
export const OUTLET_PRESETS: Record<PlaceType, OutletDefaults & { label: string; description: string }> = {
  CAFE_SNACKS: { label: 'Café / snacks', description: 'A small team serving quick counter and table orders.', teamTemplate: 'SOLO_CAFE', securityMode: 'VERIFY_CODE', allowDineIn: true, allowTakeaway: true, allowReservations: false },
  CASUAL_DINEIN: { label: 'Casual restaurant', description: 'Table ordering, waiters, kitchen and takeaway.', teamTemplate: 'WAITER_KITCHEN', securityMode: 'VERIFY_CODE', allowDineIn: true, allowTakeaway: true, allowReservations: true },
  TAKEAWAY_CLOUD: { label: 'Takeaway / cloud kitchen', description: 'Counter collection without a table service workflow.', teamTemplate: 'SOLO_CAFE', securityMode: 'VERIFY_CODE', allowDineIn: false, allowTakeaway: true, allowReservations: false },
  FINE_DINE: { label: 'Full-service restaurant', description: 'Separate staff responsibilities and reservations.', teamTemplate: 'FULL_TEAM', securityMode: 'VERIFY_CODE', allowDineIn: true, allowTakeaway: false, allowReservations: true },
};
export interface SetupFacts {
  defaultsSaved: boolean; activeBranches: number; availableMenuItems: number; activeTables: number;
  activeStaff: number; taxConfigured: boolean; allowDineIn: boolean; allowTakeaway: boolean;
  allowReservations: boolean; qrOrderingPaused: boolean; prepaidRequired: boolean;
  gatewayConfigured: boolean;
}
export type SetupCheck = { id: string; label: string; description: string; href: string; state: 'complete' | 'required' | 'optional' };
export function buildSetupChecks(facts: SetupFacts): SetupCheck[] {
  const check = (id: string, label: string, description: string, href: string, ready: boolean, required = true): SetupCheck =>
    ({ id, label, description, href, state: ready ? 'complete' : required ? 'required' : 'optional' });
  return [
    check('defaults', 'Business defaults', 'Choose a business type, team permissions and ordering services.', '/owner/onboarding', facts.defaultsSaved && (facts.allowDineIn || facts.allowTakeaway) && (!facts.allowReservations || facts.allowDineIn)),
    check('branches', 'Outlet details', facts.activeBranches + ' active outlet(s).', '/owner/setup', facts.activeBranches > 0),
    check('menu', 'Menu and prices', facts.availableMenuItems + ' available item(s) in an active menu.', '/owner/menu', facts.availableMenuItems > 0),
    check('tables', 'Tables and QR cards', facts.allowDineIn ? facts.activeTables + ' active table(s).' : 'Not required for takeaway-only service.', '/owner/setup', facts.activeTables > 0, facts.allowDineIn),
    check('staff', 'Staff access', facts.activeStaff + ' active staff account(s), including the owner.', '/owner/staff', facts.activeStaff > 0),
    check('tax', 'Billing and tax', 'Review applicable taxes and invoice settings with your accountant.', '/owner/settings', facts.taxConfigured),
    check('gateway', 'Online payment configuration', 'Cash and manually confirmed payments do not require an online gateway. Prepaid ordering does.', '/owner/settings', facts.gatewayConfigured, facts.prepaidRequired),
    check('qr', 'QR ordering availability', facts.qrOrderingPaused ? 'QR ordering is paused. Review before live service.' : 'QR ordering is not paused.', '/owner', !facts.qrOrderingPaused, facts.allowDineIn),
  ];
}
