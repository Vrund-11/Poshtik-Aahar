# 05 — Production Hardening Master Plan (Claude Audit + V4 Gaps)

Master execution checklist unifying all findings from the **2026-12-09 Production Readiness Audit** and our codebase verification. Target: **4–6 weeks to paid launch** at minimal/zero compliant cost.

---

## Domain Spec Map

| Area | Hardening Spec | Key Files Covered |
| :--- | :--- | :--- |
| **Auth, SSE & Cluster** | [03-AUTH-SSE-AND-CLUSTER-HARDENING.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/01-architecture/03-AUTH-SSE-AND-CLUSTER-HARDENING.md) | `api.ts`, `auth.controller.ts`, `sse.controller.ts`, `useRestaurantStream.ts`, `useKitchenOrders.ts`, `ecosystem.config.cjs` |
| **Offline POS & Sync** | [04-OFFLINE-RESILIENCE-AND-SYNC-HARDENING.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/02-pos-offline-hardware/04-OFFLINE-RESILIENCE-AND-SYNC-HARDENING.md) | `offlineQueue.ts`, `authStore.ts`, `pos/page.tsx`, `manager/page.tsx`, `sw.js` |
| **Payments & Webhooks** | [03-PAYMENT-SECURITY-AND-WEBHOOK-HARDENING.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/03-payments-and-saas/03-PAYMENT-SECURITY-AND-WEBHOOK-HARDENING.md) | `payment.service.ts`, `payment.controller.ts`, `billing.service.ts`, `table.repository.ts`, `takeaway.controller.ts`, `prisma/schema.prisma` |
| **Security, Infra, CI & Pilot** | **This Document** | `env.ts`, `rateLimit.ts`, `index.ts`, `package.json`, `.github/workflows/ci.yml` |

---

## Week 1 — Repo Hygiene, CI, Secrets, Rate Limiting & Dependencies

1. **Git & OneDrive Rescue (Day 1 — Immediate):**
   - Move workspace out of `OneDrive` (e.g., `C:\dev\foodmart`) to avoid `node_modules` / `.next` sync corruption.
   - Review 220 pending git changes, commit cleanly to a **private GitHub repo**, verify `.env` and `.key` files stay gitignored.
2. **CI Pipeline (`.github/workflows/ci.yml`):**
   - Add `"test"` script in root [package.json](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/package.json) and [backend/package.json](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/package.json) running `tsx --test backend/src/tests/v3-unit.ts` (and split new unit/race tests).
   - CI runs on every push/PR: `npm ci` -> `prisma generate` -> `build @foodmart/shared` -> `tsc --noEmit` (backend + web) -> `npm run lint` -> `npm test` -> `next build`.
3. **Secret & Env Hardening ([env.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/config/env.ts)):**
   - Require `.min(32)` in production for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `AUTH_PEPPER`, `PASSWORD_RESET_SECRET`, `ENCRYPTION_KEY`.
   - Remove hardcoded dev `ENCRYPTION_KEY` fallback outside explicit `NODE_ENV !== 'production' && ALLOW_DEV_DEFAULTS === 'true'`, or generate ephemeral random test key in `test` only.
   - Add `TRUST_PROXY=true|false` and `ALLOW_MOCK_PAYMENTS=false` flags.
4. **Rate Limiter & Request Limits ([rateLimit.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/middleware/rateLimit.ts), [index.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/index.ts)):**
   - Only read `cf-connecting-ip` / `x-forwarded-for` when `env.TRUST_PROXY === 'true'`; otherwise derive socket remote address so clients cannot spoof headers to bypass limits.
   - For QR diner routes (`/sessions/verify`, `/orders`, `/payments/razorpay/create-order`), key by `(ip + sessionId/tableCode)` or raise IP ceiling (`120/min`) + keep strict per-session 5-attempt PIN lockout so busy shared restaurant Wi-Fi never blocks genuine tables.
   - Add Hono `bodyLimit` middleware (`maxSize: 1024 * 1024` for JSON API, `6 * 1024 * 1024` scoped only to `menu/import-from-image` upload).
   - Remove `if (!origin) return allowedOrigins[0]` in CORS or leave `Access-Control-Allow-Origin` unset for server-to-server calls without `Origin`.
5. **Replace `xlsx@0.18.5` ([backend/package.json](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/package.json), [export.service.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/owner/export.service.ts)):**
   - Migrate 6-sheet Excel export from `xlsx@0.18.5` (unpatched CVEs) to `exceljs` (or verified patched library) and run `npm audit --omit=dev` -> `0` high/critical issues.

---

## Week 2 — Auth, Payments & KDS Realtime + Offline Fixes

1. Implement **[03-AUTH-SSE-AND-CLUSTER-HARDENING.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/01-architecture/03-AUTH-SSE-AND-CLUSTER-HARDENING.md)** (`HttpOnly` cookies, `/staff/refresh` revocation fix, SSE ticket + reconnect/polling fallback, KDS disconnect banner, PM2 fork mode).
2. Implement **[03-PAYMENT-SECURITY-AND-WEBHOOK-HARDENING.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/03-payments-and-saas/03-PAYMENT-SECURITY-AND-WEBHOOK-HARDENING.md)** (atomic `confirmPrepaidOrder` & `closeSessionTransaction`, per-restaurant webhook secret, webhook amount check, no platform funds-holding, mock guard, idempotency keys, Z-Report method fix).
3. Implement **[04-OFFLINE-RESILIENCE-AND-SYNC-HARDENING.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/02-pos-offline-hardware/04-OFFLINE-RESILIENCE-AND-SYNC-HARDENING.md)** (stop deleting failed sync rows, dead-letter queue, sync mutex, >15m offline auth survival, `localSessions` + `taxCache`, SW precache + `_rsc` match).

---

## Week 3 — Free & Legal Hosting, Backups, Monitoring & Automated Tests

1. **Fix Free Hosting TOS & 7-Day Pause Violations (Legacy Vercel Hobby + Supabase Free Setup):**
   - **Drop Vercel Hobby** (strictly non-commercial) -> serve **Next.js (`apps/web`) + Hono (`backend`) + Postgres + Redis** behind **Caddy** on Oracle Always Free VM (`VM.Standard.A1.Flex`, Mumbai/Hyderabad) or Cloudflare Pages for static/hybrid. Serving same-origin on Oracle VM also eliminates cross-origin cookie/CORS complexity.
   - **Drop Supabase Free** (7-day inactivity pause, 500 MB cap, no backups) -> run **PostgreSQL 16 on the Oracle VM** with automated nightly `pg_dump` compressed + uploaded to **Cloudflare R2** (10 GB free).
   - **Mandatory Restore Drill:** Write `scripts/backup-db.sh` and `scripts/restore-db.sh`; verify full restore into a scratch DB **before** pilot.
   - **Media Persistence:** Configure Cloudflare R2 (`R2_*` env vars) in production so dish uploads do not rely solely on ephemeral VM disk `/uploads/media`.
   - **Scale Trigger:** Pre-plan upgrade to a paid Indian VPS (e.g. Hetzner/DO/Lightsail ₹500–₹1,200/mo) once **5 paying clients** onboard (mitigates Oracle single-VM reclamation risk).
2. **Observability & Readiness:**
   - Make `/api/v1/health` verify `SELECT 1` + Redis ping by default (return `503` if DB down).
   - Add structured JSON logging (requestId, userId/restaurantId, latency, status) and free-tier **Sentry** error tracking + **UptimeRobot** 5-min ping alerting to phone/WhatsApp/email.
3. **Automated Test Coverage:**
   - Add automated tests for: tenant isolation (Restaurant A staff blocked from B), payment verify+webhook race (`kotSeq` = +1), webhook amount tamper rejection, revoked refresh token rejection, `confirmPayment` double-click idempotency, and Playwright offline POS sync test.

---

## Week 4 — Real Restaurant Pilot (1–2 Outlets, Free)

1. **Onboarding Target (< 10 min live):**
   - Self-register -> import menu (Excel/CSV/Photo/JSON or copy sample Indian menu) -> print QR standees -> browser KDS + optional thermal printer.
   - Manually configure first 1–2 pilot menus for owners + provide 3-minute Hindi/Gujarati walkthrough video + WhatsApp support.
2. **Scope Freeze (Do NOT Add New V3/V4 Features Yet):**
   - **Launch Core:** QR Dine-In ordering, Counter POS, Kitchen KDS, GST billing + split payment + Direct UPI, Day-End Z-Report, Menu management, QR cards, Hindi/English/Gujarati labels.
   - **Post-Pilot / Hold Marketing Emphasis:** Inventory/BOM, Salary/HR, CRM win-back campaigns, Multi-branch push, Tally export, Print Bridge, Web Push.
3. **Shadow 2 Full Services:** Sit in-person during peak lunch/dinner service at 1–2 pilot outlets and log every friction point, printer hiccup, Wi-Fi drop, and kitchen delay.

---

## Weeks 5–6 — Pilot Fixes, Legal & First Paid Client

1. Fix all pilot friction bugs and verify restore script + UptimeRobot alerts.
2. **Legal & Compliance:**
   - Add public `/privacy`, `/terms`, and `/refund-policy` pages in `apps/web/(marketing)`.
   - Add DPDP Act readiness: explicit diner phone consent copy (`"For order updates, GST bill & loyalty rewards"`), customer data export/deletion endpoint (`DELETE /api/v1/loyalty/me` or admin anonymization preserving GST invoices as legally required), preparing ahead of `13 May 2027` enforcement.
   - Have a lawyer review merchant SaaS agreement (clarifying restaurant is merchant of record on Razorpay/UPI).
3. Activate first paid subscription client.
