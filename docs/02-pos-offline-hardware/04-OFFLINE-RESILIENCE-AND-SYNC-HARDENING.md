# 04 — Offline Resilience & Zero-Data-Loss Sync Hardening

Target scope: fix silent data-loss bugs in existing Dexie offline queue, extend offline survival past 15-minute JWT expiry, complete `01-LOCAL-FIRST-OFFLINE-SYNC.md` Manager/Session cache gaps, and set clear offline KDS boundaries.

---

## 1. Fix Silent Order / Settlement Deletion on Sync Error

### Current Defect
- In [offlineQueue.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/apps/web/app/(pos)/lib/offlineQueue.ts#L132-L154), `syncAllOfflineWork()` deletes any `pendingOrders` or `pendingSettlements` row whenever an error does not match `isNetworkFailure(err)` (`!navigator.onLine`, `'fetch'`, `'network'`).
- After a >15-minute outage, `staff_token` is expired -> sync receives `401 Unauthorized` -> **every queued order and cash settlement is permanently deleted without reaching the server.** Validation errors (`400`) or server `500`s also wipe local money/order records silently.

### Required Fix
1. **Dead-Letter Table (`failedSyncItems` in Dexie v3):**
   - Never call `.delete(row.id)` on non-2xx responses without saving failure context.
   - Behavior by HTTP status:
     - **Network / `5xx` / `429`:** Keep row in `pendingOrders` / `pendingSettlements`, break loop, retry with backoff.
     - **`401` Unauthorized:** Pause queue, attempt silent session refresh (`POST /auth/staff/refresh`), retry once; if refresh also fails (`401`), keep rows intact and prompt `"Session expired — sign in to upload N offline orders"`.
     - **`400` / `404` / `409` (permanent business error):** Move row to `failedSyncItems` (`{ id, kind, payload, errorMessage, statusCode, createdAt }`) and surface red badge + `"Resolve Failed Syncs (N)"` modal on Counter POS & Manager so staff never lose a bill.
2. **Single-Flight Sync Mutex:**
   - Guard `syncAllOfflineWork()` with module-level `let activeSyncPromise: Promise<SyncResult> | null = null;` so `online` event ([layout.tsx](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/apps/web/app/(pos)/layout.tsx#L64-L86)), 10s interval, and manual `"Sync Offline"` button cannot run overlapping sync loops.

---

## 2. Offline Auth Survival Past 15 Minutes

### Current Defect
- [authStore.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/apps/web/app/(pos)/stores/authStore.ts#L91-L115) checks `decoded.exp * 1000 > Date.now()` on reload; if offline >15m and cashier refreshes page, `staff_token` is wiped and POS redirects to `/login` (which cannot work offline).

### Required Fix
1. Persist non-sensitive staff identity snapshot (`id, name, email, role, restaurantId, rolePermissions, permissionsOverride, cachedAt`) in `localStorage['foodmart_offline_staff']` on successful login / `/staff/me` (cleared explicitly on manual `logout()`).
2. During `hydrate()`, if `!navigator.onLine` (or `/auth/staff/me` fails with network error), allow read/queue POS mode using cached staff snapshot for up to `12 hours` (`shift window`), tagging UI banner `"Offline Shift Mode — login will refresh automatically on reconnect"`.
3. When connection returns, trigger `/auth/staff/refresh` **before** running `syncAllOfflineWork()`.

---

## 3. Complete `posOfflineDb` v3 for Manager & Walk-In Bills

### Current Gaps vs `01-LOCAL-FIRST-OFFLINE-SYNC.md`
- `posOfflineDb` v2 has `tablesCache` and `pendingSettlements`, but:
  - Only [pos/page.tsx](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/apps/web/app/(pos)/pos/page.tsx#L90-L114) populates `tablesCache`; [manager/page.tsx](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/apps/web/app/(pos)/manager/page.tsx) does not cache/read live floor tables & active session bills when offline.
  - `taxCache` is missing, so offline bill preview/settlement cannot calculate exact CGST/SGST.
  - Walk-in dine-in order placed offline on an `AVAILABLE` table has no `serverSessionId`, so offline settlement cannot map to it later.

### Required Fix
1. **Upgrade Dexie Schema to v3 (`offlineQueue.ts`):**
   - Add `taxCache: 'restaurantId'` and `localSessions: 'localSessionId, tableId, serverSessionId, status'` + `failedSyncItems: '++id, kind, createdAt'`.
2. **Manager Offline Fallback (`manager/page.tsx`):**
   - Cache floor/table status + active session totals + `taxConfig` on every successful online load.
   - Read from `tablesCache` + overlay `localSessions` / `pendingOrders` when offline so cashier can still view running table items and print temporary thermal GST receipt (`OFF-INV-XXXX`).
3. **Linked Offline Walk-In -> Settlement Sync:**
   - Stamp offline new-table `pendingOrders` with `localSessionId` and optional `pendingSettlements.localSessionId`.
   - In `syncAllOfflineWork()`, capture `res.data.sessionId` returned by `POST /orders/counter` into a `localSessionMap` before replaying `pendingSettlements`, resolving `sessionId` automatically.
   - Block offline settlement UI **only** for features requiring server truth (e.g. online Razorpay verification or loyalty `FM-XXXX` code redemption when offline).

---

## 4. Service Worker Precaching & Next.js RSC Normalization

### Current Defect
- [sw.js](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/apps/web/public/sw.js#L4-L81) caches routes only **after** user visits them online, and `pageKey()` ignores Next.js `?_rsc=...` query strings used during client-side navigation.

### Required Fix
1. Precache core POS app shells (`/pos`, `/manager`, `/kitchen`, `/offline`) during `install` (or warm cache immediately after staff login in `(pos)/layout.tsx`).
2. Normalize `pageKey()` in `sw.js` to handle `url.searchParams.has('_rsc')` consistently with `RSC: 1` header so Next.js `<Link>` transitions between `/pos` <-> `/manager` <-> `/kitchen` work seamlessly offline.
3. Bump cache version constants (`foodmart-pos-pages-v2`, `foodmart-pos-static-v2`) when deploying changes.

---

## 5. Explicit Offline Scope Boundary (What Stays Online-Only for Launch)

| Capability | Offline Support | Behavior When Internet Down |
| :--- | :--- | :--- |
| **Counter Walk-In / Parcel Order** | **Full** | Queued in `pendingOrders`, local thermal KOT printed, synced on reconnect. |
| **Counter / Manager Cash/UPI Settlement** | **Full (Existing + Linked Offline Tables)** | Computed via `taxCache`, local receipt printed, synced on reconnect. |
| **Kitchen Display Screen (KDS) across separate tablet** | **Online-Only (Launch Scope)** | Separate browser device cannot receive another device's IndexedDB over cloud. Kitchen relies on **thermal KOT printed from Counter POS** until optional Phase-2 LAN WebSocket relay / Print Bridge is added. |
| **QR Dine-In Guest Ordering & Razorpay Prepaid** | **Online-Only** | Diners require internet for UPI/Razorpay and cloud menu/orders. |

---

## 6. Verification Gate
- [ ] Simulated offline test (Playwright `context.setOffline(true)`): reload `/pos` and `/manager`, place 2 counter orders (1 new walk-in table, 1 existing table), settle cash bill, simulate `401` on first sync retry -> zero rows lost, refresh runs, all items sync in order without duplicate `kotNumber` or `invoiceNumber`.
- [ ] Simulated permanent `400` sync failure -> item moves to `failedSyncItems` and shows `"Resolve Failed Syncs"` alert instead of deleting silently.
