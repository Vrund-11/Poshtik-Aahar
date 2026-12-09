// Type-safe SSE event names across customer, partner, and admin apps.

// ─── Table Session Stream (Customer / Guest Side) ─────
// Endpoint: GET /sse/table/:sessionId
export const TABLE_EVENTS = {
  CONNECTED:            'CONNECTED',
  SESSION_ACTIVE:       'SESSION_ACTIVE',
  ORDER_RECEIVED:       'ORDER_RECEIVED',
  ORDER_PREPARING:      'ORDER_PREPARING',
  ORDER_READY:          'ORDER_READY',
  ORDER_SERVED:         'ORDER_SERVED',
  ORDER_DELIVERED:      'ORDER_DELIVERED',
  ORDER_STATUS_UPDATED: 'ORDER_STATUS_UPDATED',
  ORDER_STATUS_CHANGED: 'ORDER_STATUS_CHANGED',
  ORDER_VOIDED:         'ORDER_VOIDED',
  SERVICE_REQUEST_ACK:  'SERVICE_REQUEST_ACK',
  BILL_GENERATED:       'BILL_GENERATED',
  BILL_REQUESTED_ACK:   'BILL_REQUESTED_ACK',
  PAYMENT_SUBMITTED:    'PAYMENT_SUBMITTED',
  PAYMENT_CONFIRMED:    'PAYMENT_CONFIRMED',
  SESSION_CLOSED:       'SESSION_CLOSED',
  TABLE_TRANSFERRED:    'TABLE_TRANSFERRED',
  MENU_UPDATED:         'MENU_UPDATED',
} as const;

// ─── Restaurant Stream (Staff Side) ───────────
// Endpoint: GET /sse/restaurant/:restaurantId
export const RESTAURANT_EVENTS = {
  CONNECTED:                    'CONNECTED',
  TABLE_VERIFY_PENDING:         'TABLE_VERIFY_PENDING',
  TABLE_VERIFIED:               'TABLE_VERIFIED',
  TABLE_SEATED:                 'TABLE_SEATED',
  TABLE_TRANSFERRED:            'TABLE_TRANSFERRED',
  TABLE_STATE_CHANGED:          'TABLE_STATE_CHANGED',
  NEW_ORDER:                    'NEW_ORDER',
  NEW_TAKEAWAY:                 'NEW_TAKEAWAY',
  ORDER_STATUS_UPDATED:         'ORDER_STATUS_UPDATED',
  ORDER_VOIDED:                 'ORDER_VOIDED',
  SERVICE_REQUEST:              'SERVICE_REQUEST',
  SERVICE_REQUEST_RESOLVED:     'SERVICE_REQUEST_RESOLVED',
  BILL_REQUESTED:               'BILL_REQUESTED',
  PAYMENT_PENDING_CONFIRMATION: 'PAYMENT_PENDING_CONFIRMATION',
  PAYMENT_RECEIVED:             'PAYMENT_RECEIVED',
  TABLE_COMPLETED:              'TABLE_COMPLETED',
  TABLE_CLOSED:                 'TABLE_CLOSED',
  NEW_RESERVATION:              'NEW_RESERVATION',
  RESERVATION_STATUS_CHANGED:   'RESERVATION_STATUS_CHANGED',
  QUEUE_UPDATED:                'QUEUE_UPDATED',
  QUEUE_UPDATE:                 'QUEUE_UPDATE',
  MENU_UPDATED:                 'MENU_UPDATED',
} as const;

// ─── Takeaway Stream (Customer Side) ──────────
// Endpoint: GET /sse/takeaway/:orderId
export const TAKEAWAY_EVENTS = {
  CONNECTED:            'CONNECTED',
  ORDER_STATUS_UPDATED: 'ORDER_STATUS_UPDATED',
  ORDER_CONFIRMED:      'ORDER_CONFIRMED',
  ORDER_CANCELLED:      'ORDER_CANCELLED',
  ORDER_COMPLETE:       'ORDER_COMPLETE',
} as const;

export type TableEvent      = typeof TABLE_EVENTS[keyof typeof TABLE_EVENTS];
export type RestaurantEvent = typeof RESTAURANT_EVENTS[keyof typeof RESTAURANT_EVENTS];
export type TakeawayEvent   = typeof TAKEAWAY_EVENTS[keyof typeof TAKEAWAY_EVENTS];
