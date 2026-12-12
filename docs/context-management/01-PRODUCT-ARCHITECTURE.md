# PostiKK Aaharr — Product Architecture Reference (`01-PRODUCT-ARCHITECTURE.md`)

Complete high-level map of **PostiKK Aaharr** (Zero-Cost ₹0/Month Indian Restaurant POS, QR Ordering, Loyalty & Growth OS).

---

## 1. Repository Layout

- `apps/web/` — Single Next.js 16 App Router app with same-origin `/api/v1/*` proxy:
  - `(marketing)/`: Public homepage `/`, `/pricing`, `/features`, SEO pages (`/cafe-billing-software`, `/kot-software`, `/qr-menu-ordering`, `/restaurant-billing-software`), self-serve `/register`.
  - `(guest)/`: Zero-login QR `/t/[code]`, `/scan`, `/scan/confirm`, `/restaurant/[id]` table picker, `/dine-in/[sessionId]/{menu,cart,tracking,bill,success}`, `/takeaway/[restaurantId]/{menu,cart,success}`, `/takeaway/tracking/[orderId]`, `/reserve/[branchId]`, `/bill/[billToken]` public GST receipt + 1-tap dish ratings + `FM-XXXX` reward codes.
  - `(pos)/`: Staff portal (`/login`, `/manager`, `/manager/takeaway`, `/manager/queue`, `/manager/reservations`, `/manager/orders`, `/pos`, `/kitchen`, `/owner`, `/owner/onboarding`, `/owner/menu`, `/owner/offers`, `/owner/staff`, `/owner/analytics`, `/owner/z-report`, `/owner/inventory`, `/owner/hr`, `/owner/billing`, `/owner/settings`, `/owner/qr-cards`), plus Dexie IndexedDB `offlineQueue.ts` + ESC/POS `thermalPrinter.ts` + `HelpTour.tsx`.
  - `(admin)/admin/`: Platform Admin console (`/admin`, `/admin/restaurants/[id]` 4-tab master console + impersonation + AI menu importer, `/admin/restaurants/setup`, `/admin/settings`, `/admin/analytics`, `/admin/complaints`).
- `apps/operations/` (V2 preview only) — Vite + TanStack Router static workspace; owner sign-in and live setup checklist. Unported operational routes remain in Next.js. Local preview :4173, same-origin API proxy to :5000. No independent production deployment yet.
- `backend/src/` — Hono REST + SSE server (`:5000` local):
  - Modular routes under `backend/src/modules/`: `admin`, `auth`, `billing`, `complaint`, `crm`, `hr`, `inventory`, `loyalty`, `menu`, `offer`, `order`, `owner`, `payment`, `queue`, `rating`, `reservation`, `restaurant`, `sse`, `table`, `takeaway`.
  - Core libs under `backend/src/lib/`: `crypto.ts`, `dateIst.ts`, `invoice.ts`, `jwt.ts`, `loyaltyEngine.ts`, `offerEngine.ts`, `orderAccess.ts`, `pricing.ts`, `push.ts`, `r2.ts` (with local `uploads/media` fallback), `sse.ts`, `tableCodes.ts`.
- `packages/`:
  - `@foodmart/shared` (`packages/shared/`): Shared TypeScript types, Zod validators, `STAFF_PERMISSION_KEYS` + templates, `dishAvatar.ts`, SSE constants, fetch helper (`api.ts`). *Always run `npm run build --workspace=packages/shared` after editing.*
  - `@foodmart/database` (`packages/database/`): Generated Prisma Client v5 re-export (`db`, `Prisma`).
  - `@foodmart/print-bridge` (`packages/print-bridge/`): Optional local Windows/Linux ESC/POS silent printer daemon (`9100` / USB / LAN).
- `prisma/` — `schema.prisma` + `seed.ts` targeting Supabase PostgreSQL (`ap-south-1`).
- `docs/` — Active hardening & architecture specs under `01-architecture/`, `02-pos-offline-hardware/`, `03-payments-and-saas/`, `06-testing-and-deployment/` + `context-management/`.
- `tests/` — Playwright E2E tests (`v3-parity.spec.ts`, `full-showcase.spec.ts`), paired with `backend/src/tests/{v3-unit.ts,v3-api.ts}`.

---

## 2. Production Target Stack (Zero/Minimal-Cost & Commercially Compliant)

> Legacy Vercel Hobby + Supabase Free setup was dropped due to Vercel commercial TOS restrictions and Supabase 7-day pause / 500 MB limits. See [05-PRODUCTION-HARDENING-MASTER-PLAN.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/06-testing-and-deployment/05-PRODUCTION-HARDENING-MASTER-PLAN.md).

| Layer | Service | Notes |
|---|---|---|
| Frontend + API + SSE | Oracle Cloud Always Free VM (`ap-south-1` + Caddy + PM2) | Same-origin reverse proxy + DuckDNS/domain auto-TLS + unbuffered SSE |
| Database | PostgreSQL 16 on Oracle VM (with nightly `pg_dump` -> Cloudflare R2) | Current dev `.env` uses Supabase; migrate before paid launch |
| Cache & Pub/Sub | Local Redis on Oracle VM | `InMemoryTTLStore` dev fallback only (single-process `fork` mode) |
| Menu Images | Wikimedia Commons search + inline SVG `avatar:named` + Cloudflare R2 | `r2.ts` local `uploads/media` fallback only for dev; R2 required in prod |
| Thermal Print | Web Bluetooth ESC/POS + `@media print` 58/80mm + optional Print Bridge | Printer optional at pilot |
