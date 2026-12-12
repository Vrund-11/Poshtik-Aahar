import { z } from 'zod';
import { isValidSafeImageUrl } from '../utils/dishAvatar';

export const safeImageUrlSchema = z
  .string()
  .refine(isValidSafeImageUrl, 'Invalid image URL')
  .optional()
  .or(z.literal(''));

export const registerCustomerSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  phone: z.string().min(10, 'Phone must be at least 10 digits'),
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const loginCustomerSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const loginStaffSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const createRestaurantSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(2000).optional(),
  cuisineType: z.string().trim().max(120).optional(),
  plan: z.enum(['TRIAL', 'BASIC', 'GROWTH']).default('TRIAL'),
  planDurationDays: z.coerce.number().int().min(1).max(3660).default(30),
  ownerName: z.string().trim().min(2).max(120),
  ownerEmail: z.string().trim().toLowerCase().email('Invalid owner email address'),
  ownerPhone: z.string().trim().regex(/^(?:\+91[ -]?)?[6-9]\d{9}$/, 'Enter a valid Indian mobile number'),
  allowDineIn: z.boolean().default(true),
  allowTakeaway: z.boolean().default(true),
  allowReservations: z.boolean().default(true),
  initialOutlet: z.object({
    name: z.string().trim().min(2).max(100),
    address: z.string().trim().min(5).max(500),
    floorName: z.string().trim().min(1).max(80).default('Ground floor'),
    tableCount: z.coerce.number().int().min(0).max(100).default(0),
    tableCapacity: z.coerce.number().int().min(1).max(30).default(4),
  }).optional(),
}).superRefine((data, ctx) => {
  if (!data.allowDineIn && !data.allowTakeaway) ctx.addIssue({ code: 'custom', path: ['allowDineIn'], message: 'Enable at least one service' });
  if (data.allowReservations && !data.allowDineIn) ctx.addIssue({ code: 'custom', path: ['allowReservations'], message: 'Reservations require dine-in' });
  const count = data.initialOutlet?.tableCount ?? 0;
  if (!data.allowDineIn && count > 0) ctx.addIssue({ code: 'custom', path: ['initialOutlet', 'tableCount'], message: 'Takeaway-only outlets do not need dining tables' });
  if (data.plan === 'BASIC' && count > 5) ctx.addIssue({ code: 'custom', path: ['initialOutlet', 'tableCount'], message: 'Starter allows up to five active tables' });
});

export const updateRestaurantSchema = z.object({
  plan: z.enum(['TRIAL', 'BASIC', 'GROWTH', 'SUSPENDED']).optional(),
  planExpiresAt: z.string().datetime().optional(),
  status: z.enum(['ACTIVE', 'TRIAL', 'EXPIRED', 'SUSPENDED']).optional(),
  allowDineIn: z.boolean().optional(),
  allowTakeaway: z.boolean().optional(),
  allowReservations: z.boolean().optional(),
  securityMode: z.enum(['OPEN', 'VERIFY_CODE', 'PREPAID_FIRST']).optional(),
  qrOrderingPaused: z.boolean().optional(),
  enabledModules: z.array(z.string()).optional(),
  rolePermissions: z.record(z.string(), z.record(z.string(), z.boolean())).optional(),
  setupCompleted: z.boolean().optional(),
});

export const updateRestaurantProfileSchema = z.object({
  name: z.string().min(2).optional(),
  description: z.string().optional(),
  cuisineType: z.string().optional(),
  logoUrl: safeImageUrlSchema,
  securityMode: z.enum(['OPEN', 'VERIFY_CODE', 'PREPAID_FIRST']).optional(),
  allowDineIn: z.boolean().optional(),
  allowTakeaway: z.boolean().optional(),
  allowReservations: z.boolean().optional(),
  qrOrderingPaused: z.boolean().optional(),
  enabledModules: z.array(z.string()).optional(),
  rolePermissions: z.record(z.string(), z.record(z.string(), z.boolean())).optional(),
  setupCompleted: z.boolean().optional(),
  gstin: z.string().optional().or(z.literal('')),
  fssaiNumber: z.string().optional().or(z.literal('')),
  upiId: z.string().optional().or(z.literal('')),
  upiName: z.string().optional().or(z.literal('')),
  googleReviewUrl: z.string().optional().or(z.literal('')),
  instagramUrl: z.string().optional().or(z.literal('')),
  whatsappPhone: z.string().optional().or(z.literal('')),
});

export const branchSchema = z.object({
  name: z.string().min(2, 'Branch name must be at least 2 characters'),
  address: z.string().min(5, 'Address must be at least 5 characters'),
  phone: z.string().optional(),
  isActive: z.boolean().optional().default(true),
});

export const floorSchema = z.object({
  name: z.string().min(1, 'Floor name is required'),
  sortOrder: z.coerce.number().optional().default(0),
});

export const tableSchema = z.object({
  number: z.coerce.number().int().positive('Table number must be positive'),
  capacity: z.coerce.number().int().positive('Table capacity must be positive'),
  isActive: z.boolean().optional().default(true),
  status: z.enum(['AVAILABLE', 'SEATED', 'ORDER_PENDING', 'PREPARING', 'READY', 'SERVED', 'BILL_REQUESTED', 'PAYMENT_PENDING', 'COMPLETED']).optional(),
});

export const menuCategorySchema = z.object({
  name: z.string().min(1, 'Category name is required'),
  sortOrder: z.coerce.number().optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export const menuItemSchema = z.object({
  name: z.string().min(2, 'Item name must be at least 2 characters'),
  nameHi: z.string().optional(),
  description: z.string().optional(),
  price: z.coerce.number().positive('Price must be positive'),
  imageUrl: safeImageUrlSchema,
  isVeg: z.boolean().optional().default(true),
  dietaryType: z.enum(['VEG', 'NON_VEG', 'EGG']).optional(),
  isAvailable: z.boolean().optional().default(true),
  spiceLevel: z.coerce.number().int().min(0).max(3).optional().default(0),
  isChefSpecial: z.boolean().optional().default(false),
  isBestseller: z.boolean().optional().default(false),
  sortOrder: z.coerce.number().optional().default(0),
  modifiers: z.array(z.any()).optional().default([]),
});

export const createStaffSchema = z.object({
  name: z.string().min(2, 'Staff name must be at least 2 characters'),
  email: z.string().email('Invalid email address'),
  phone: z.string().optional(),
  role: z.enum(['MANAGER', 'CASHIER', 'CHEF', 'WAITER']),
  permissionsOverride: z.record(z.string(), z.boolean()).optional(),
});

export const updateStaffSchema = z.object({
  name: z.string().min(2).optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  role: z.enum(['MANAGER', 'CASHIER', 'CHEF', 'WAITER']).optional(),
  isActive: z.boolean().optional(),
  permissionsOverride: z.record(z.string(), z.boolean()).nullable().optional(),
});

export const taxConfigSchema = z.object({
  gstPercent: z.coerce.number().min(0).max(100),
  cgstPercent: z.coerce.number().min(0).max(50).optional(),
  sgstPercent: z.coerce.number().min(0).max(50).optional(),
  serviceChargePercent: z.coerce.number().min(0).max(30).optional(),
  isActive: z.boolean().optional().default(true),
});

export const loyaltyConfigSchema = z.object({
  pointsPerHundred: z.coerce.number().min(0),
  isActive: z.boolean().optional().default(true),
});

export const initiateSessionSchema = z.object({
  qrCode: z.string().min(1, 'QR code is required'),
  guestName: z.string().min(1).optional(),
  guestPhone: z.string().min(10).optional(),
});

export const attachGuestProfileSchema = z.object({
  guestName: z.string().min(2, 'Name must be at least 2 characters'),
  guestPhone: z.string().min(10, 'Phone must be at least 10 digits'),
});

export const verifySessionSchema = z.object({
  sessionId: z.string().min(1),
  verifyCode: z.string().length(2, 'Verification code must be 2 digits'),
});

export const serviceRequestSchema = z.object({
  type: z.enum(['CALL_WAITER', 'WATER', 'BRING_BILL', 'CLEAN_TABLE']),
  note: z.string().optional(),
});

export const transferTableSchema = z.object({
  targetTableId: z.string().min(1, 'Target table ID is required'),
});

export const mergeTablesSchema = z.object({
  targetSessionId: z.string().min(1, 'Target session ID is required'),
});

export const settleSessionBillSchema = z.object({
  discountAmount: z.coerce.number().min(0).optional().default(0),
  rewardCode: z.string().max(24).optional(),
  redeemPoints: z.coerce.number().min(0).optional().default(0),
  skipAuto: z.boolean().optional(),
  clientIdempotencyKey: z.string().optional(),
  payments: z.array(
    z.object({
      amount: z.coerce.number().positive('Payment amount must be positive'),
      method: z.enum(['CASH', 'UPI', 'CARD']),
      reference: z.string().optional(),
    })
  ).optional(),
});

export const orderItemSchema = z.object({
  menuItemId: z.string().min(1),
  quantity: z.coerce.number().int().positive(),
  notes: z.string().optional(),
  selectedModifiers: z.array(z.any()).optional().default([]),
});

export const placeOrderSchema = z.object({
  sessionId: z.string().min(1),
  items: z.array(orderItemSchema).min(1, 'Order must contain at least one item'),
  notes: z.string().optional(),
  guestName: z.string().min(1).optional(),
  guestPhone: z.string().min(10).optional(),
  orderedByName: z.string().max(60).optional(),
  clientIdempotencyKey: z.string().optional(),
});

export const posOrderSchema = z.object({
  restaurantId: z.string().min(1),
  orderType: z.enum(['DINE_IN', 'TAKEAWAY']),
  tableId: z.string().optional(),
  customerName: z.string().optional(),
  customerPhone: z.string().optional(),
  orderedByName: z.string().max(60).optional(),
  rewardCode: z.string().max(24).optional(),
  redeemPoints: z.coerce.number().min(0).optional().default(0),
  items: z.array(orderItemSchema).min(1, 'Order must contain at least one item'),
  notes: z.string().optional(),
  paymentMethod: z.enum(['CASH', 'UPI', 'CARD']).optional(),
  markPaid: z.boolean().optional().default(false),
  clientIdempotencyKey: z.string().optional(),
});

export const voidOrderSchema = z.object({
  reason: z.string().min(2, 'Void reason is required'),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(['RECEIVED', 'PREPARING', 'READY', 'SERVED', 'DELIVERED', 'CANCELLED']),
});

// ─── Phase 4: Queue ───
export const addToQueueSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  phone: z.string().min(10, 'Phone must be at least 10 digits'),
  partySize: z.coerce.number().int().positive('Party size must be positive'),
  notes: z.string().optional(),
});

// ─── Phase 4: Reservations ───
export const createReservationSchema = z.object({
  branchId: z.string().min(1, 'Branch ID is required'),
  partySize: z.coerce.number().int().positive('Party size must be positive'),
  date: z.string().min(1, 'Date is required'),
  timeSlot: z.string().min(1, 'Time slot is required'),
  guestName: z.string().min(2).optional(),
  guestPhone: z.string().min(10).optional(),
  notes: z.string().optional(),
});

export const updateReservationStatusSchema = z.object({
  status: z.enum(['CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW']),
});

// ─── Phase 4: Takeaway ───
export const placeTakeawayOrderSchema = z.object({
  restaurantId: z.string().min(1, 'Restaurant ID is required'),
  items: z.array(orderItemSchema).min(1, 'Order must contain at least one item'),
  guestName: z.string().min(2).optional(),
  guestPhone: z.string().min(10).optional(),
  rewardCode: z.string().max(24).optional(),
  redeemPoints: z.coerce.number().min(0).optional().default(0),
  skipAuto: z.boolean().optional(),
  notes: z.string().optional(),
  clientIdempotencyKey: z.string().max(80).optional(),
});

export const paymentMethodSchema = z.object({
  method: z.enum(['CASH', 'UPI', 'CARD']),
});

// ─── Phase 5: Complaints ───
export const submitComplaintSchema = z.object({
  restaurantId: z.string().min(1, 'Restaurant ID is required'),
  orderId: z.string().optional(),
  menuItemId: z.string().optional(),
  rawText: z.string().min(5, 'Complaint text must be at least 5 characters'),
  rating: z.coerce.number().int().min(1).max(5).optional(),
});

// ─── Phase 6: Upsell ───
export const upsellConfigSchema = z.object({
  triggerPhase: z.string().min(1, 'Trigger phase is required'),
  promptText: z.string().min(5, 'Prompt text must be at least 5 characters'),
  menuItemId: z.string().optional(),
  isActive: z.boolean().optional().default(true),
});

// ─── V4 Launch Upgrade Schemas ───
export const dishRatingSchema = z.object({
  restaurantId: z.string().min(1),
  menuItemId: z.string().min(1),
  orderId: z.string().min(1),
  sessionId: z.string().optional(),
  rating: z.coerce.number().int().min(1).max(5),
  tag: z.string().max(40).optional(),
  note: z.string().max(300).optional(),
});

export const onboardingSetupSchema = z.object({
  placeType: z.enum(['CAFE_SNACKS', 'CASUAL_DINEIN', 'TAKEAWAY_CLOUD', 'FINE_DINE']),
  teamTemplate: z.enum(['SOLO_CAFE', 'WAITER_KITCHEN', 'FULL_TEAM']),
  securityMode: z.enum(['OPEN', 'VERIFY_CODE', 'PREPAID_FIRST']),
  allowDineIn: z.boolean(),
  allowTakeaway: z.boolean(),
  allowReservations: z.boolean(),
  upiId: z.string().optional().or(z.literal('')),
  gstPercent: z.coerce.number().min(0).max(28),
}).refine(data => data.allowDineIn || data.allowTakeaway, { message: 'Enable at least one ordering service', path: ['allowDineIn'] }).refine(data => !data.allowReservations || data.allowDineIn, { message: 'Reservations require dine-in service', path: ['allowReservations'] });
