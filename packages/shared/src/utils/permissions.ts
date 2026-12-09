export const STAFF_PERMISSION_KEYS = [
  'POS',
  'FLOOR',
  'SETTLE',
  'VOID_KOT',
  'KDS',
  'TAKEAWAY',
  'QUEUE_RES',
  'MENU_TOGGLE',
  'REPORTS',
] as const;

export type StaffPermissionKey = (typeof STAFF_PERMISSION_KEYS)[number];
export type StaffRoleKey = 'OWNER' | 'MANAGER' | 'CASHIER' | 'CHEF' | 'WAITER';

export const STAFF_PERMISSION_LABELS: Record<
  StaffPermissionKey,
  { label: string; description: string }
> = {
  POS: { label: 'Take Counter Orders (POS)', description: 'Punch Dine-In rounds & walk-in takeaway bills' },
  FLOOR: { label: 'Live Tables & Waiter Calls', description: 'Verify tables, answer waiter calls, move tables' },
  SETTLE: { label: 'Take Cash / UPI & Settle Bills', description: 'Apply rewards/discounts and close table bills' },
  VOID_KOT: { label: 'Cancel / Void Kitchen KOT', description: 'Cancel sent kitchen items with reason' },
  KDS: { label: 'Kitchen Display (KDS)', description: 'Start cooking, mark Ready & Served' },
  TAKEAWAY: { label: 'Takeaway Desk & Prepaid Links', description: 'Accept/ready takeaways & send online payment links' },
  QUEUE_RES: { label: 'Queue & Reservations', description: 'Add walk-ins, seat queue onto tables, confirm bookings' },
  MENU_TOGGLE: { label: 'Toggle Dish In-Stock / Category', description: 'Turn categories or items ON/OFF in rush hour' },
  REPORTS: { label: 'Day Reports & Analytics', description: 'View Z-Report cash tally & owner insights' },
};

export const ALL_RESTAURANT_MODULES = [
  'DINE_IN',
  'TAKEAWAY',
  'QUEUE',
  'RESERVATIONS',
  'LOYALTY',
  'RATINGS',
] as const;

export type RestaurantModuleKey = (typeof ALL_RESTAURANT_MODULES)[number];
export type RolePermissionMatrix = Record<string, Partial<Record<StaffPermissionKey, boolean>>>;

export const DEFAULT_ROLE_PERMISSIONS: RolePermissionMatrix = {
  OWNER: Object.fromEntries(STAFF_PERMISSION_KEYS.map((k) => [k, true])),
  MANAGER: {
    POS: true,
    FLOOR: true,
    SETTLE: true,
    VOID_KOT: true,
    KDS: true,
    TAKEAWAY: true,
    QUEUE_RES: true,
    MENU_TOGGLE: true,
    REPORTS: true,
  },
  CASHIER: {
    POS: true,
    FLOOR: true,
    SETTLE: true,
    VOID_KOT: false,
    KDS: false,
    TAKEAWAY: true,
    QUEUE_RES: true,
    MENU_TOGGLE: false,
    REPORTS: true,
  },
  CHEF: {
    POS: false,
    FLOOR: false,
    SETTLE: false,
    VOID_KOT: false,
    KDS: true,
    TAKEAWAY: false,
    QUEUE_RES: false,
    MENU_TOGGLE: true,
    REPORTS: false,
  },
  WAITER: {
    POS: true,
    FLOOR: true,
    SETTLE: false,
    VOID_KOT: false,
    KDS: false,
    TAKEAWAY: false,
    QUEUE_RES: true,
    MENU_TOGGLE: false,
    REPORTS: false,
  },
};

export const ROLE_PERMISSION_TEMPLATES: Record<
  'SOLO_CAFE' | 'WAITER_KITCHEN' | 'FULL_TEAM',
  { label: string; subtitle: string; matrix: RolePermissionMatrix }
> = {
  SOLO_CAFE: {
    label: 'Solo Owner / Small Cafe',
    subtitle: 'Everyone helping counter can take orders, toggle menu & handle takeaway',
    matrix: {
      ...DEFAULT_ROLE_PERMISSIONS,
      CASHIER: { POS: true, FLOOR: true, SETTLE: true, VOID_KOT: true, KDS: true, TAKEAWAY: true, QUEUE_RES: true, MENU_TOGGLE: true, REPORTS: false },
      WAITER: { POS: true, FLOOR: true, SETTLE: true, VOID_KOT: false, KDS: false, TAKEAWAY: true, QUEUE_RES: true, MENU_TOGGLE: true, REPORTS: false },
    },
  },
  WAITER_KITCHEN: {
    label: 'Waiter + Kitchen Team',
    subtitle: 'Waiters handle floor/rounds/queue, chefs focus strictly on KDS & sold-out',
    matrix: DEFAULT_ROLE_PERMISSIONS,
  },
  FULL_TEAM: {
    label: 'Full Team (Strict Cash Controls)',
    subtitle: 'Only Owner/Manager can void KOTs or view Z-Reports; Cashier settles bills',
    matrix: {
      ...DEFAULT_ROLE_PERMISSIONS,
      CASHIER: { ...DEFAULT_ROLE_PERMISSIONS.CASHIER, REPORTS: false },
      WAITER: { POS: true, FLOOR: true, SETTLE: false, VOID_KOT: false, KDS: false, TAKEAWAY: false, QUEUE_RES: true, MENU_TOGGLE: false, REPORTS: false },
    },
  },
};

/** Resolve whether a staff member holds a specific permission (OWNER always true). */
export function hasStaffPermission(
  role: string | undefined,
  permission: StaffPermissionKey,
  rolePermissions?: unknown,
  staffOverride?: unknown
): boolean {
  if (!role) return false;
  if (role === 'OWNER' || role === 'ADMIN') return true;

  if (staffOverride && typeof staffOverride === 'object') {
    const val = (staffOverride as Record<string, unknown>)[permission];
    if (typeof val === 'boolean') return val;
  }

  if (rolePermissions && typeof rolePermissions === 'object') {
    const roleMap = (rolePermissions as Record<string, unknown>)[role];
    if (roleMap && typeof roleMap === 'object') {
      const val = (roleMap as Record<string, unknown>)[permission];
      if (typeof val === 'boolean') return val;
    }
  }

  return Boolean(DEFAULT_ROLE_PERMISSIONS[role]?.[permission]);
}
