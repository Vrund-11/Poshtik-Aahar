# 03 — Auth Refresh, Kitchen SSE & Cluster Hardening

Target scope: close silent 15-minute POS/KDS disconnect, broken token refresh loop, refresh revocation bypass, XSS-readable cookies, and PM2 cluster cache split-brain.

---

## 1. Fix Broken 15-Min Staff Token Refresh Loop

### Current Defect
- [api.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/packages/shared/src/utils/api.ts#L126-L156) catches `401`, calls `POST /api/v1/auth/staff/refresh` (or `/customer/refresh`), gets `200 OK` with `{ accessToken }` in JSON, and immediately retries `request()`.
- Backend `/staff/refresh` ([auth.controller.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/auth/auth.controller.ts#L506-L595)) only rotates `httpOnly` `staffRefreshToken` cookie and **never updates `staff_token`**.
- Retry reads the same expired `staff_token` cookie -> hits `401` again -> redirects active POS/KDS/Manager user to `/login`.

### Required Fix
1. **Option A (Recommended — Full `HttpOnly` Access Cookie):**
   - Set `staff_token`, `admin_token`, `foodmood_token` as **`HttpOnly; Secure; SameSite=Lax`** cookies directly from backend `/login`, `/register`, `/impersonate`, and `/refresh` ([cookie.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/lib/cookie.ts)).
   - Backend [authMiddleware](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/middleware/auth.ts) accepts `Authorization: Bearer ...` OR `getCookie(c, 'staff_token')` / `admin_token` / `foodmood_token`.
   - Frontend stops reading/writing JWTs via `document.cookie` ([cookies.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/packages/shared/src/utils/cookies.ts)), preventing XSS token theft.
   - `authStore` hydrates user profile via `GET /api/v1/auth/staff/me` (cached in `localStorage` non-secret profile for offline UI).
2. **Short-Lived Single-Use SSE Ticket (No JWT in URL):**
   - Add `POST /api/v1/auth/sse-ticket` (authenticated via `HttpOnly` cookie or Bearer) returning a 60-second single-use opaque ticket stored in Redis (`sse_ticket:<uuid>` -> `{ userId, restaurantId, role }`, `EX 60`).
   - [sse.controller.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/sse/sse.controller.ts#L88-L105) validates and deletes (`DEL`) ticket on connect — keeps 15-minute JWTs out of URLs, Caddy access logs, and browser history.
3. **Deduplicated Concurrent Refresh Mutex in `api.ts`:**
   - Share one module-level `refreshPromise` so 5 parallel queries hitting `401` at once trigger only **one** `POST /auth/staff/refresh` call instead of racing token rotation.

---

## 2. Close Revoked Staff Refresh Bypass

### Current Defect
- [auth.controller.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/auth/auth.controller.ts#L596-L611) falls back to minting a new `accessToken` whenever `verifyRefreshToken()` succeeds, **even when `staffSession` / `adminSession` was deleted from DB** (logout/revocation) and **without checking `staff.isActive` or `restaurant.status`**.

### Required Fix
1. **Delete the JWT-only fallback block** in `/staff/refresh` (and check `/customer/refresh` for identical pattern).
2. Require valid non-expired `staffSession` or `adminSession` row in DB.
3. For concurrent SPA refreshes during rotation, allow a narrow grace window (e.g. `prevRefreshToken` valid for `10s` or Redis lock) instead of bypassing DB revocation permanently.
4. Re-verify `staff.isActive === true` and `restaurant.status !== 'SUSPENDED'` on every refresh before issuing new access token.

---

## 3. Prevent Silent Kitchen Display (KDS) & Manager Freeze

### Current Defects
- [useKitchenOrders.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/apps/web/app/(pos)/hooks/useKitchenOrders.ts#L17) (plus `useTables.ts`, `useTakeawayOrders.ts`, `useQueue.ts`) sets `staleTime: Infinity` with **no `refetchInterval`** and **no refetch after SSE reconnect**.
- [useRestaurantStream.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/apps/web/app/(pos)/hooks/useRestaurantStream.ts#L22-L24) captures `token` once on mount; after 15m token expiry + any network blip, `EventSource` reconnects with expired `?token=...`, receives HTTP `401`, and permanently stops without alerting staff.

### Required Fix
1. **Explicit Stream Health State (`realtimeStore`):**
   - Track `streamStatus: 'connecting' | 'connected' | 'degraded' | 'offline'` and `lastEventAt`.
   - Set `connected` on `es.onopen` / `CONNECTED` event; set `degraded` on `es.onerror`.
2. **Controlled Reconnect with Fresh SSE Ticket:**
   - On `es.onerror`, close dead `EventSource`, fetch a fresh `/api/v1/auth/sse-ticket` (triggers cookie refresh automatically if 15m expired), and open new `EventSource` with exponential backoff (`1s -> 2s -> 5s -> 15s cap`).
   - On successful reconnect (`CONNECTED` after prior error), immediately invalidate `kitchenOrders`, `tables`, `takeawayOrders`, `queue` so missed orders during drop are fetched at once.
3. **Safety-Net Fallback Polling:**
   - `useKitchenOrders`: `staleTime: 15_000`, `refetchInterval: streamConnected ? 30_000 : 5_000`, `refetchOnWindowFocus: true`, `refetchOnReconnect: true`.
   - `useTables`, `useTakeawayOrders`, `useQueue`: `staleTime: 15_000`, `refetchInterval: streamConnected ? 45_000 : 10_000`.
4. **Visible Kitchen Banner:**
   - Render loud amber/red top bar in [kitchen/page.tsx](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/apps/web/app/(pos)/kitchen/page.tsx) and [manager/page.tsx](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/apps/web/app/(pos)/manager/page.tsx) whenever `streamStatus !== 'connected'` (`"Live updates paused — polling every 5s"`).

---

## 4. PM2 Cluster & Redis Split-Brain Guard

### Current Defect
- [ecosystem.config.cjs](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/ecosystem.config.cjs#L5-L6) configures `instances: 'max', exec_mode: 'cluster'`.
- If Redis goes down, [redis.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/config/redis.ts#L49-L96) falls back to per-process `InMemoryTTLStore`, breaking multi-worker SSE Pub/Sub ([sse.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/lib/sse.ts)) and rate limits.

### Required Fix
- In [ecosystem.config.cjs](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/ecosystem.config.cjs), run `instances: 1, exec_mode: 'fork'` on single free-tier Oracle VM (removes cluster split-brain completely and fits 1 GB / 1–2 OCPU RAM cleanly), **OR** fail startup in `production` cluster mode (`NODE_APP_INSTANCE` set) if Redis ping fails.
- Expose `redisReady` status inside `/api/v1/health` readiness output.

---

## 5. Verification Gate
- [ ] Unit/integration test: revoke `StaffSession` in DB -> `POST /auth/staff/refresh` returns `401`.
- [ ] Integration test: expired `staff_token` + valid `staffRefreshToken` -> single `api.get('/auth/staff/me')` silently refreshes cookie and returns `200`.
- [ ] Browser/Playwright test: drop backend / kill SSE -> KDS shows degraded banner, switches to 5s polling, reconnects with fresh ticket when backend returns, and pulls missed order.
