import Dexie, { type Table } from 'dexie';
import { api, refreshAuthSession } from '@foodmart/shared';

export interface CachedMenuEntry {
  restaurantId: string;
  categories: any[];
  updatedAt: number;
}

export interface CachedTablesEntry {
  restaurantId: string;
  tables: any[];
  updatedAt: number;
}

export interface CachedTaxEntry {
  restaurantId: string;
  gstPercent: number;
  cgstPercent: number;
  sgstPercent: number;
  serviceChargePercent: number;
  isActive: boolean;
  updatedAt: number;
}

export interface LocalOfflineSession {
  localSessionId: string;
  tableId: string;
  tableNumber?: number;
  serverSessionId?: string | null;
  guestName?: string;
  guestPhone?: string;
  status: 'ACTIVE' | 'CLOSED';
  orders: Array<{
    clientIdempotencyKey: string;
    syncState?: 'PENDING' | 'SYNCED';
    items: Array<{
      menuItemId: string;
      name: string;
      quantity: number;
      unitPrice: number;
      totalPrice: number;
      notes?: string;
    }>;
    subtotal: number;
    createdAt: number;
  }>;
  updatedAt: number;
}

export interface PendingCounterOrder {
  id?: number;
  clientIdempotencyKey: string;
  localSessionId?: string;
  payload: any;
  createdAt: number;
}

export interface PendingSettlement {
  id?: number;
  sessionId?: string;
  localSessionId?: string;
  tableId?: string;
  clientIdempotencyKey: string;
  payload: {
    discountAmount?: number;
    rewardCode?: string;
    payments?: Array<{ method: 'CASH' | 'UPI' | 'CARD'; amount: number }>;
    clientIdempotencyKey: string;
  };
  createdAt: number;
}

export interface FailedSyncItem {
  id?: number;
  kind: 'COUNTER_ORDER' | 'SETTLEMENT';
  sessionId?: string;
  localSessionId?: string;
  tableId?: string;
  clientIdempotencyKey: string;
  payload: any;
  errorMessage: string;
  statusCode: number;
  createdAt: number;
}

export interface SyncResult {
  synced: number;
  remaining: number;
  failedCount: number;
  authExpired: boolean;
  blockedSettlements?: number;
  settlementBlockReason?: 'BROWSER_LOCK_UNAVAILABLE' | 'UNRESOLVED_ORDERS';
}

export function settlementBlockMessage(result: SyncResult): string | null {
  if (!result.blockedSettlements) return null;
  if (result.settlementBlockReason === 'BROWSER_LOCK_UNAVAILABLE') {
    return 'Offline bills remain in this browser profile because it cannot safely coordinate sync between tabs. Keep this profile and contact support before settling.';
  }
  return 'Offline bills remain queued until their table orders are confirmed. Retry failed orders or reconcile them with staff before settling.';
}

class PosOfflineDB extends Dexie {
  menuCache!: Table<CachedMenuEntry, string>;
  tablesCache!: Table<CachedTablesEntry, string>;
  taxCache!: Table<CachedTaxEntry, string>;
  localSessions!: Table<LocalOfflineSession, string>;
  pendingOrders!: Table<PendingCounterOrder, number>;
  pendingSettlements!: Table<PendingSettlement, number>;
  failedSyncItems!: Table<FailedSyncItem, number>;

  constructor() {
    super('foodmart_pos_offline');
    this.version(1).stores({
      menuCache: 'restaurantId',
      pendingOrders: '++id, clientIdempotencyKey, createdAt',
    });
    this.version(2).stores({
      menuCache: 'restaurantId',
      tablesCache: 'restaurantId',
      pendingOrders: '++id, clientIdempotencyKey, createdAt',
      pendingSettlements: '++id, clientIdempotencyKey, sessionId, createdAt',
    });
    this.version(3).stores({
      menuCache: 'restaurantId',
      tablesCache: 'restaurantId',
      taxCache: 'restaurantId',
      localSessions: 'localSessionId, tableId, serverSessionId, status',
      pendingOrders: '++id, clientIdempotencyKey, localSessionId, createdAt',
      pendingSettlements: '++id, clientIdempotencyKey, sessionId, localSessionId, createdAt',
      failedSyncItems: '++id, kind, clientIdempotencyKey, createdAt',
    });
  }
}

export const posOfflineDb = typeof window !== 'undefined' ? new PosOfflineDB() : null;

export async function cacheMenuOffline(restaurantId: string, categories: any[]) {
  if (!posOfflineDb) return;
  await posOfflineDb.menuCache.put({
    restaurantId,
    categories,
    updatedAt: Date.now(),
  });
}

export async function getCachedMenuOffline(restaurantId: string): Promise<any[] | null> {
  if (!posOfflineDb) return null;
  const entry = await posOfflineDb.menuCache.get(restaurantId);
  return entry?.categories || null;
}

export async function cacheTablesOffline(restaurantId: string, tables: any[]) {
  if (!posOfflineDb) return;
  await posOfflineDb.tablesCache.put({
    restaurantId,
    tables,
    updatedAt: Date.now(),
  });
}

export async function getCachedTablesOffline(restaurantId: string): Promise<any[] | null> {
  if (!posOfflineDb) return null;
  const entry = await posOfflineDb.tablesCache.get(restaurantId);
  return entry?.tables || null;
}

export async function cacheTaxOffline(
  restaurantId: string,
  tax: {
    gstPercent: number;
    cgstPercent: number;
    sgstPercent: number;
    serviceChargePercent?: number;
    isActive: boolean;
  }
) {
  if (!posOfflineDb) return;
  await posOfflineDb.taxCache.put({
    restaurantId,
    gstPercent: Number(tax.gstPercent ?? 5),
    cgstPercent: Number(tax.cgstPercent ?? 2.5),
    sgstPercent: Number(tax.sgstPercent ?? 2.5),
    serviceChargePercent: Number(tax.serviceChargePercent ?? 0),
    isActive: Boolean(tax.isActive),
    updatedAt: Date.now(),
  });
}

export async function getCachedTaxOffline(restaurantId: string): Promise<CachedTaxEntry | null> {
  if (!posOfflineDb) return null;
  const entry = await posOfflineDb.taxCache.get(restaurantId);
  return entry || null;
}

export function computeOfflineGstTotals(
  subtotal: number,
  tax: CachedTaxEntry | null,
  discount = 0
) {
  const safeDiscount = Math.min(Math.max(0, discount), subtotal);
  const taxable = Math.max(0, subtotal - safeDiscount);
  const scPct = tax?.serviceChargePercent ? Number(tax.serviceChargePercent) : 0;
  const serviceCharge = Number(((taxable * scPct) / 100).toFixed(2));
  const gstActive = tax ? tax.isActive : true;
  const cgstPct = gstActive ? Number(tax?.cgstPercent ?? 2.5) : 0;
  const sgstPct = gstActive ? Number(tax?.sgstPercent ?? 2.5) : 0;
  const cgstAmount = Number((((taxable + serviceCharge) * cgstPct) / 100).toFixed(2));
  const sgstAmount = Number((((taxable + serviceCharge) * sgstPct) / 100).toFixed(2));
  const exactTotal = taxable + serviceCharge + cgstAmount + sgstAmount;
  const grandTotal = Math.round(exactTotal);
  const roundOff = Number((grandTotal - exactTotal).toFixed(2));
  return { discountAmount: safeDiscount, serviceCharge, cgstAmount, sgstAmount, roundOff, grandTotal };
}

async function recordLocalSessionOrderUnlocked(params: {
  tableId: string;
  tableNumber?: number;
  serverSessionId?: string | null;
  guestName?: string;
  guestPhone?: string;
  clientIdempotencyKey: string;
  items: Array<{
    menuItemId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    notes?: string;
  }>;
}): Promise<string> {
  if (!posOfflineDb) throw new Error('Offline storage is unavailable; the order was not saved');
  const existing = await posOfflineDb.localSessions
    .where('tableId')
    .equals(params.tableId)
    .filter((s) => s.status === 'ACTIVE')
    .first();

  const mappedItems = params.items.map((it) => ({
    ...it,
    totalPrice: Number((it.unitPrice * it.quantity).toFixed(2)),
  }));
  const subtotal = mappedItems.reduce((s, it) => s + it.totalPrice, 0);

  if (existing) {
    const nextOrders = [
      ...existing.orders,
      {
        clientIdempotencyKey: params.clientIdempotencyKey,
        syncState: 'PENDING' as const,
        items: mappedItems,
        subtotal,
        createdAt: Date.now(),
      },
    ];
    await posOfflineDb.localSessions.update(existing.localSessionId, {
      orders: nextOrders,
      serverSessionId: params.serverSessionId ?? existing.serverSessionId,
      guestName: params.guestName || existing.guestName,
      guestPhone: params.guestPhone || existing.guestPhone,
      updatedAt: Date.now(),
    });
    return existing.localSessionId;
  }

  const localSessionId = `local_sess_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  await posOfflineDb.localSessions.put({
    localSessionId,
    tableId: params.tableId,
    tableNumber: params.tableNumber,
    serverSessionId: params.serverSessionId ?? null,
    guestName: params.guestName,
    guestPhone: params.guestPhone,
    status: 'ACTIVE',
    orders: [
      {
        clientIdempotencyKey: params.clientIdempotencyKey,
        syncState: 'PENDING' as const,
        items: mappedItems,
        subtotal,
        createdAt: Date.now(),
      },
    ],
    updatedAt: Date.now(),
  });
  return localSessionId;
}

export async function getActiveLocalSessions(): Promise<LocalOfflineSession[]> {
  if (!posOfflineDb) return [];
  return posOfflineDb.localSessions.where('status').equals('ACTIVE').toArray();
}

export async function getLocalSessionForTable(tableId: string): Promise<LocalOfflineSession | null> {
  if (!posOfflineDb) return null;
  const found = await posOfflineDb.localSessions
    .where('tableId')
    .equals(tableId)
    .filter((s) => s.status === 'ACTIVE')
    .first();
  return found || null;
}

async function queueCounterOrderOfflineUnlocked(
  payload: any,
  localSessionId?: string
): Promise<void> {
  if (!posOfflineDb) throw new Error('Offline storage is unavailable; the order was not saved');
  await posOfflineDb.pendingOrders.add({
    clientIdempotencyKey: payload.clientIdempotencyKey,
    localSessionId,
    payload,
    createdAt: Date.now(),
  });
}

// Web Locks coordinate replay and queue writes across tabs. Browsers without the API
// may save offline work, but automatic settlement replay remains disabled.
async function withOfflineQueueLock<T>(work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request('foodmart-pos-offline-queue', work);
  }
  return work();
}

export async function queueCounterOrderOffline(payload: any, localSessionId?: string): Promise<void> {
  await withOfflineQueueLock(() => queueCounterOrderOfflineUnlocked(payload, localSessionId));
}

export async function queueDineInCounterOrderOffline(
  payload: any, params: Parameters<typeof recordLocalSessionOrderUnlocked>[0]
): Promise<string> {
  if (!posOfflineDb) throw new Error('Offline storage is unavailable; the order was not saved');
  return withOfflineQueueLock(() => posOfflineDb!.transaction('rw', posOfflineDb!.localSessions, posOfflineDb!.pendingOrders, async () => {
    const localSessionId = await recordLocalSessionOrderUnlocked(params);
    await queueCounterOrderOfflineUnlocked(payload, localSessionId);
    return localSessionId;
  }));
}

export async function queueSettlementOffline(
  sessionId: string | undefined,
  payload: PendingSettlement['payload'],
  localSessionId?: string,
  tableId?: string
): Promise<void> {
  if (!posOfflineDb) throw new Error('Offline storage is unavailable; the settlement was not saved');
  await withOfflineQueueLock(() => posOfflineDb!.transaction('rw', posOfflineDb!.pendingSettlements, posOfflineDb!.localSessions, async () => {
    await posOfflineDb!.pendingSettlements.add({
      sessionId, localSessionId, tableId, clientIdempotencyKey: payload.clientIdempotencyKey,
      payload, createdAt: Date.now(),
    });
    if (localSessionId) await posOfflineDb!.localSessions.update(localSessionId, {
      status: 'CLOSED', updatedAt: Date.now(),
    });
  }));
}

export async function getPendingOfflineCount(): Promise<number> {
  if (!posOfflineDb) return 0;
  const [orders, settlements] = await Promise.all([
    posOfflineDb.pendingOrders.count(),
    posOfflineDb.pendingSettlements.count(),
  ]);
  return orders + settlements;
}

export async function getFailedSyncItems(): Promise<FailedSyncItem[]> {
  if (!posOfflineDb) return [];
  return posOfflineDb.failedSyncItems.orderBy('createdAt').reverse().toArray();
}

export async function getFailedSyncCount(): Promise<number> {
  if (!posOfflineDb) return 0;
  return posOfflineDb.failedSyncItems.count();
}

export async function dismissFailedSyncItem(id: number): Promise<void> {
  if (!posOfflineDb) return;
  await withOfflineQueueLock(async () => {
    const item = await posOfflineDb!.failedSyncItems.get(id);
    if (item?.kind === 'COUNTER_ORDER' && item.payload?.orderType !== 'TAKEAWAY') {
      throw new Error('A failed table order must be reconciled or retried before settlement');
    }
    await posOfflineDb!.failedSyncItems.delete(id);
  });
}

export async function retryFailedSyncItem(id: number): Promise<SyncResult> {
  if (!posOfflineDb) return { synced: 0, remaining: 0, failedCount: 0, authExpired: false };
  const item = await posOfflineDb.failedSyncItems.get(id);
  if (!item) {
    return {
      synced: 0,
      remaining: await getPendingOfflineCount(),
      failedCount: await getFailedSyncCount(),
      authExpired: false,
    };
  }

  await withOfflineQueueLock(() => posOfflineDb!.transaction('rw', posOfflineDb!.pendingOrders, posOfflineDb!.pendingSettlements, posOfflineDb!.failedSyncItems, async () => {
    const current = await posOfflineDb!.failedSyncItems.get(id);
    if (!current) return;
    if (current.kind === 'COUNTER_ORDER') {
      await posOfflineDb!.pendingOrders.add({ clientIdempotencyKey: current.clientIdempotencyKey,
        localSessionId: current.localSessionId, payload: current.payload, createdAt: current.createdAt });
    } else {
      await posOfflineDb!.pendingSettlements.add({ sessionId: current.sessionId,
        localSessionId: current.localSessionId, tableId: current.tableId,
        clientIdempotencyKey: current.clientIdempotencyKey, payload: current.payload, createdAt: current.createdAt });
    }
    await posOfflineDb!.failedSyncItems.delete(id);
  }));
  return syncAllOfflineWork();
}

function getErrorStatus(err: any): number {
  return typeof err?.status === 'number' ? err.status : 0;
}

function isRetryableTransientError(err: any): boolean {
  const status = getErrorStatus(err);
  if (status === 429 || status >= 500) return true;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (status === 0) {
    const msg = (err?.message || '').toLowerCase();
    return msg.includes('fetch') || msg.includes('network') || msg.includes('failed');
  }
  return false;
}

function isPermanentBusinessError(err: any): boolean {
  const status = getErrorStatus(err);
  return status === 400 || status === 403 || status === 404 || status === 409 || status === 422;
}

// Single-flight sync mutex prevents overlapping online/interval/manual sync loops
let activeSyncPromise: Promise<SyncResult> | null = null;

async function runSyncInternal(): Promise<SyncResult> {
  if (!posOfflineDb || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    const [remaining, failedCount] = await Promise.all([
      getPendingOfflineCount(),
      getFailedSyncCount(),
    ]);
    return { synced: 0, remaining, failedCount, authExpired: false };
  }

  let synced = 0;
  let authExpired = false;
  let blockedSettlements = 0;
  let settlementBlockReason: SyncResult['settlementBlockReason'];
  const localSessionMap = new Map<string, string>();

  // Preload any already-resolved local sessions from IndexedDB
  const storedLocalSessions = await posOfflineDb.localSessions.toArray();
  for (const ls of storedLocalSessions) {
    if (ls.serverSessionId) {
      localSessionMap.set(ls.localSessionId, ls.serverSessionId);
    }
  }

  const sendWithAuthRetry = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err: any) {
      if (getErrorStatus(err) === 401) {
        const refreshed = await refreshAuthSession('staff');
        if (refreshed) {
          return await fn();
        }
      }
      throw err;
    }
  };

  // 1. Replay queued counter orders first so walk-in tables receive server sessionIds
  const orders = await posOfflineDb.pendingOrders.orderBy('createdAt').toArray();
  for (const row of orders) {
    try {
      const res: any = await sendWithAuthRetry(() =>
        api.post('/orders/counter', row.payload, { skipAuthRedirect: true })
      );
      if (!res?.success || !res.data?.id) throw new Error('Order response could not be verified');
      const createdSessionId = res.data.sessionId;
      await posOfflineDb.transaction('rw', posOfflineDb.localSessions, posOfflineDb.pendingOrders, async () => {
        if (row.localSessionId) {
          const local = await posOfflineDb!.localSessions.get(row.localSessionId);
          if (!local || !createdSessionId || (local.serverSessionId && local.serverSessionId !== createdSessionId) ||
              !local.orders.some(order => order.clientIdempotencyKey === row.clientIdempotencyKey)) {
            throw new Error('Order session could not be verified');
          }
          await posOfflineDb!.localSessions.update(row.localSessionId, {
            serverSessionId: createdSessionId, updatedAt: Date.now(),
            orders: local.orders.map(order => order.clientIdempotencyKey === row.clientIdempotencyKey
              ? { ...order, syncState: 'SYNCED' as const } : order),
          });
        }
        if (row.id !== undefined) await posOfflineDb!.pendingOrders.delete(row.id);
      });
      if (row.localSessionId && createdSessionId) localSessionMap.set(row.localSessionId, createdSessionId);
      synced++;
    } catch (err: any) {
      const status = getErrorStatus(err);
      if (status === 401) {
        authExpired = true;
        break; // NEVER delete rows on 401 — pause until staff signs back in
      }
      if (isRetryableTransientError(err)) {
        break; // Network/5xx/429 — keep intact for next retry
      }
      if (isPermanentBusinessError(err)) {
        // Move to dead-letter table instead of silently deleting
        await posOfflineDb.transaction('rw', posOfflineDb.failedSyncItems, posOfflineDb.pendingOrders, async () => {
          await posOfflineDb!.failedSyncItems.add({
            kind: 'COUNTER_ORDER', localSessionId: row.localSessionId,
            clientIdempotencyKey: row.clientIdempotencyKey, payload: row.payload,
            errorMessage: err?.message || `Server rejected request (${status})`,
            statusCode: status, createdAt: row.createdAt,
          });
          if (row.id !== undefined) await posOfflineDb!.pendingOrders.delete(row.id);
        });
        continue;
      }
      break;
    }
  }

  // 2. Settlement requires a browser-wide lock and confirmed replay of every
  // potentially related table order. Unknown linkage blocks rather than guessing.
  if (!authExpired && (typeof navigator === 'undefined' || !navigator.locks)) {
    blockedSettlements = await posOfflineDb.pendingSettlements.count();
    if (blockedSettlements) settlementBlockReason = 'BROWSER_LOCK_UNAVAILABLE';
  }
  if (!authExpired && typeof navigator !== 'undefined' && navigator.locks) {
    const settlements = await posOfflineDb.pendingSettlements.orderBy('createdAt').toArray();
    for (const row of settlements) {
      let targetSessionId = row.sessionId;
      if (!targetSessionId && row.localSessionId) {
        targetSessionId = localSessionMap.get(row.localSessionId);
      }

      if (!targetSessionId) {
        blockedSettlements++;
        settlementBlockReason = 'UNRESOLVED_ORDERS';
        continue;
      }

      const [unresolvedOrders, failedItems, sessions] = await Promise.all([
        posOfflineDb.pendingOrders.toArray(), posOfflineDb.failedSyncItems.toArray(),
        posOfflineDb.localSessions.toArray(),
      ]);
      const target = sessions.find(s => s.localSessionId === row.localSessionId) ||
        sessions.find(s => s.serverSessionId === targetSessionId);
      const targetTable = row.tableId || target?.tableId;
      const couldBelong = (localId: string | undefined, orderTable: string | undefined) => {
        if (localId && row.localSessionId && localId === row.localSessionId) return true;
        const local = sessions.find(s => s.localSessionId === localId);
        const table = orderTable || local?.tableId;
        if (table && targetTable) return table === targetTable;
        if (local?.serverSessionId && targetSessionId) return local.serverSessionId === targetSessionId;
        return true;
      };
      const pendingBlocks = unresolvedOrders.some(order => order.payload?.orderType !== 'TAKEAWAY' &&
        couldBelong(order.localSessionId, order.payload?.tableId));
      const failedBlocks = failedItems.some(item => item.kind === 'COUNTER_ORDER' &&
        item.payload?.orderType !== 'TAKEAWAY' && couldBelong(item.localSessionId, item.payload?.tableId));
      // Older sessions without per-order confirmation are intentionally unresolved.
      const localBlocks = sessions.some(session => session.orders.some(order => order.syncState !== 'SYNCED') &&
        couldBelong(session.localSessionId, session.tableId));
      if (pendingBlocks || failedBlocks || localBlocks) {
        blockedSettlements++;
        settlementBlockReason = 'UNRESOLVED_ORDERS';
        continue;
      }

      try {
        const result: any = await sendWithAuthRetry(() =>
          api.post(`/sessions/${targetSessionId}/confirm-payment`, row.payload, {
            skipAuthRedirect: true,
          })
        );
        if (!result?.success) throw new Error('Settlement response could not be verified');
        if (row.id !== undefined) await posOfflineDb.pendingSettlements.delete(row.id);
        if (row.localSessionId) {
          await posOfflineDb.localSessions.delete(row.localSessionId).catch(() => {});
        }
        synced++;
      } catch (err: any) {
        const status = getErrorStatus(err);
        if (status === 401) {
          authExpired = true;
          break;
        }
        if (isRetryableTransientError(err)) {
          break;
        }
        if (isPermanentBusinessError(err)) {
          await posOfflineDb.failedSyncItems.add({
            kind: 'SETTLEMENT',
            sessionId: targetSessionId,
            localSessionId: row.localSessionId,
            tableId: row.tableId,
            clientIdempotencyKey: row.clientIdempotencyKey,
            payload: row.payload,
            errorMessage: err?.message || `Server rejected settlement (${status})`,
            statusCode: status,
            createdAt: row.createdAt,
          });
          if (row.id !== undefined) await posOfflineDb.pendingSettlements.delete(row.id);
          continue;
        }
        break;
      }
    }
  }

  const [remaining, failedCount] = await Promise.all([
    getPendingOfflineCount(),
    getFailedSyncCount(),
  ]);
  return { synced, remaining, failedCount, authExpired, blockedSettlements, settlementBlockReason };
}

export async function syncAllOfflineWork(): Promise<SyncResult> {
  if (activeSyncPromise) return activeSyncPromise;
  activeSyncPromise = withOfflineQueueLock(runSyncInternal).finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

export const syncPendingOrders = syncAllOfflineWork;
