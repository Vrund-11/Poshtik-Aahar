# PostiKK Aaharr — Active Cross-Agent Handoff (`00-ACTIVE-HANDOFF.md`)

> **Shared Live State Between Gemini & Antigravity**
> Whether continuing in **Gemini (CLI / LocalBridge)** or **Antigravity (IDE Agent)**, read this file + [GRAPH_REPORT.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/graphify-out/GRAPH_REPORT.md) first, check active locks before editing, and update this file before finishing your turn.

---

## 1. Current Product & Sprint State

- **Product Name:** **PostiKK Aaharr** (repository workspace folder remains `foodmart/`, npm scope `@foodmart/*`)
- **Latest Milestone:** **V2 foundation / guided onboarding — isolated development branch (2026-12-12)**
- **Active Ownership Locks:** None. Do not deploy until remaining security, production configuration, recovery and acceptance gates pass.

| Subsystem | Status | Key Verified Artifacts |
|---|---|---|
| **Database (`prisma/schema.prisma`)** | Synced (`Prisma 5.22.0`) | Supabase Postgres (`ap-south-1`): V3 + V4 + `Restaurant.razorpayWebhookSecretEnc`; `packages/database/src/index.ts` enforces default `connection_limit=8` & `pool_timeout=20` |
| **Shared (`packages/shared`)** | Built & Verified | Single-flight `refreshAuthSession` mutex + `HttpOnly` cookie retry in `api.ts`, `clientIdempotencyKey` on takeaway/payment schemas, `STAFF_PERMISSION_KEYS`, `buildNamedDishAvatarUri`, V4 Zod validators |
| **Backend (`backend/`)** | Built & Verified | `HttpOnly` access/refresh cookies, DB-enforced `/staff/refresh` revocation + 10s grace window, single-use 60s `POST /auth/sse-ticket`, atomic `confirmPrepaidOrder` & `closeSessionTransaction`, per-restaurant `POST /payments/razorpay/webhook/:restaurantId` + INR/paise verification, zero platform funds-holding, `ALLOW_MOCK_PAYMENTS` guard, micro-batched SQL rollup + 20s TTL cache on `GET /owner/analytics`, `exceljs` workbook export, DPDP `GET/DELETE /loyalty/me`, `TRUST_PROXY` IP extraction, `bodyLimit`, `/health` DB/Redis readiness |
| **Unified Web (`apps/web/`)** | Built (`62/62` routes) | Ticket-based SSE reconnect + 5s/10s fallback polling + KDS/Manager degraded banners, Dexie v3 (`taxCache`, `localSessions`, `failedSyncItems` dead-letter modal + sync mutex), 12h offline shift cache, SW v2 precache + `_rsc`, `/offline`, `/privacy`, `/terms`, `/refund-policy` |
| **Ops, CI & Graphify** | Complete | `.github/workflows/ci.yml`, `scripts/backup-db.sh`, `scripts/restore-db.sh`, `ecosystem.config.cjs` (fork mode), `Caddyfile.oracle.example`, `graphify-out/` (`198` files, `967` nodes, `1574` edges) |

---

## 2. Mandatory Startup & Verification Protocol (Both Agents)

1. **Startup Read Order:**
   - Read this file (`docs/context-management/00-ACTIVE-HANDOFF.md`), [01-PRODUCT-ARCHITECTURE.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/context-management/01-PRODUCT-ARCHITECTURE.md), [02-API-AND-SCHEMA-CONTRACTS.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/context-management/02-API-AND-SCHEMA-CONTRACTS.md), [03-FAST-EXECUTION-PLAYBOOK.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/context-management/03-FAST-EXECUTION-PLAYBOOK.md), and `graphify-out/GRAPH_REPORT.md`.
   - Always follow [03-FAST-EXECUTION-PLAYBOOK.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/context-management/03-FAST-EXECUTION-PLAYBOOK.md) to pick skills/MCPs upfront and spawn parallel subagents (`invoke_subagent` / `cavecrew` / `run_workflow`) on multi-layer implementation tasks.
   - Use `graphify query` / `graphify explain` for architecture tracing before grepping blindly.
2. **Database Rule (Windows):** Never run global `npx prisma` (resolves to Prisma 8). Always use local Prisma 5:
   ```powershell
   node_modules\.bin\prisma.cmd generate --schema=prisma/schema.prisma
   node_modules\.bin\prisma.cmd db push --schema=prisma/schema.prisma
   ```
3. **Mandatory Verification Gate After Edits:**
   ```powershell
   npm run build --workspace=packages/shared
   npx tsx --test backend/src/tests/v3-unit.ts
   npm run build --workspace=backend
   npm run build --workspace=apps/web
   graphify update .
   ```
4. **Handoff Rule:** Before ending any work session, log your changes + active locks + test results in this file and append one dated bullet to [chitchat-context.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/chitchat-context.md).

---

## 3. Last Verified Gate (2026-12-09 21:55 IST — Post-Hardening + Concurrency & Offline Recovery)

- `node_modules\.bin\prisma.cmd generate` & `db push` (`Prisma 5.22.0`): **PASS**
- `npm run build --workspace=packages/database` & `packages/shared`: **PASS**
- `npx tsx --test backend/src/tests/v3-unit.ts`: **19/19 PASS**
- `npm run build --workspace=backend` (`tsc`): **PASS**
- `npm run build --workspace=apps/web` (`next build`): **PASS** (`62/62` Next.js routes)
- `npx tsx backend/src/tests/v3-api.ts` (live `:5000`, zero 500s): **`ALL_V3_API_INTEGRATION_CHECKS_PASSED`** (includes Razorpay `/verify-client` + `/webhook/:restaurantId` concurrency race, tampered webhook amount rejection, cashier double-settle race, revoked refresh rejection, and cross-tenant Z-report 403)
- `npx playwright test tests/e2e/v3-parity.spec.ts` (live `:3000` + `:5000`): **2/2 PASS** (`7.3s`, zero backend 500s)
- `npx playwright test tests/e2e/offline-sync.spec.ts` (live `:3000` + `:5000`): **2/2 PASS** (`9.9s` — legal/offline routes + Dexie v3 offline queueing, HTTP 400 dead-letter preservation, and `Retry Sync` recovery)
- `graphify update .`: **PASS** (`198` files, `967` nodes, `1574` edges, `110` communities)

## 2026-12-11 — Independent launch audit

- Fixed expired in-memory cache entries accumulating in `backend/src/config/redis.ts` using an unref'ed 60-second cleanup timer.
- Fresh verification: unit tests 19/19, backend build PASS, graphify update PASS. Full web build, live API/E2E, restore drill and restaurant pilot not reverified in this session.
- Redis unavailable during unit test run; fallback exercised. Dedicated cleanup regression test and production Redis verification remain pending.
- No deployment or database changes made.

## 2026-12-11 — Two-day launch security gate

- Fresh initial `npm audit --omit=dev`: 14 flagged packages (1 critical, 5 high, 7 moderate, 1 low). Upgraded Next.js 14.2.35 to pinned 15.5.29 and migrated two admin dynamic client pages to useParams. Post-upgrade audit: 0 critical, 5 high, 8 moderate, 1 low. Further Next/PostCSS, Zod/validator and export dependency remediation required before public release.
- Fresh unit tests 19/19 and backend build passed; final Next 15 production build passed 62/62 routes. Stopped stale old dev server. Live integration tests mutate seeded data; require isolated test database and matching local backend before execution. No live payments or DB mutations performed.
- Delivery target Dec 13; public marketing and operational deployment separate. Vercel Hobby non-commercial only; Oracle provisioning and Razorpay sandbox/live verification pending.

## 2026-12-11 — V1 local release candidate

- User confirmed the configured development database contains seeded test data only. API integration suite passed three times, including after security changes; these tests created/modified seed records. Future runs require explicit ALLOW_SEEDED_DB_TESTS=true and must not target production.
- Removed runtime Gemini calls. Direct media extraction returns 410; JSON/CSV paste, preview and dish-photo workflows remain. Complaint triage is local and rating-based; unrated complaints remain for human review.
- Fixed feedback access: raw order/session IDs alone no longer authorize complaint/rating actions. Ratings reads require proof and return only item ID/rating/tag. Public bill passes bill token. Takeaway submits order key; feedback forms no longer show false success on failure.
- Production startup refuses DISABLE_RATE_LIMIT=true. Existing mock-payment production guard preserved.
- Final gates: npm test 21/21; backend build PASS; frontend production build PASS; API integration PASS (new forged feedback tests included); Playwright parity + offline-sync suites 4/4 PASS; Graphify 969 nodes/1579 edges. Full simultaneous showcase and dedicated new feedback UI tests not run.
- Local read-only latency sample (40 requests each, concurrency 10, 0 errors): health DB check p50 311 ms/p95 472 ms; plans p50 6 ms/p95 21 ms. Not production capacity or order latency benchmarks.
- npm audit --omit=dev: 0 critical, 5 high, 8 moderate, 1 low flagged packages. Targeted Next PostCSS override did not actually resolve nested vulnerable version; reverted. Need controlled remediation of Next/PostCSS, Zod/validator, Excel export chain and server adapter/cookie.
- V1 remains a candidate, NOT production-certified. Redis unavailable (memory fallback). Oracle provisioning, real gateway activation, production DB, backup/restore, full load and restaurant acceptance tests pending. No cloud deployment or paid resources.
- Storage decision: one local checkout and Git history; no duplicate node_modules. V2 follows verified V1, with measured refactor targets; no speculative rewrite.
- Recheck active source when docs conflict. No autonomous overnight workers running.

## 2026-12-11 — V1 dependency hardening

- Upgraded Next 15.5.29 → 16.5.1 (webpack build), Zod 3 → 4.6.7, Hono Node adapter → 2.1.11, validator → 0.9.1, cookie → 0.7.2, form resolver for Zod 4. Migrated record schemas and Next-generated TS configuration. Next 16 warns React 18 is deprecated; schedule React 19 migration with regression tests.
- Replaced ExcelJS with write-excel-file 4.1.13. All six existing sheet names and ZIP structure verified via actual seeded owner export; styles/column sizing differ from old workbook and full accounting accuracy still needs audit. No export schema or frontend download endpoint changes.
- npm audit --omit=dev: 0 critical, 0 high, 4 moderate, 0 low; remaining write-excel-file/archiver-node/readdir-glob/minimatch chain. Added CI production high/critical audit gate. Old ExcelJS may remain extraneous locally, not in declared production tree.
- Final shared, backend and Next builds passed; unit 21/21; API integration PASS, browser parity/offline 4/4. Seed DB used explicitly; no real payment or production database access. Local test processes stopped after checks.
- Intermediate Next 15/Zod 4 build grew initial JS (e.g. homepage ~134 to 220 kB); Next 16 output no longer reports these figures. Benchmark browser transfer/interaction latency and optimize shared imports before claiming improvement.
- Razorpay real sandbox credentials/KYC and Oracle card/VM provisioning pending; continue local tests. V1 still not released; V2, full UI overhaul, full load benchmark, backup/restore and pilot gates outstanding. No paid resources, duplicate checkout or remote push.

## 2026-12-12 — V1 reporting and settlement correctness

- Day-end report and XLSX export now use IST calendar boundaries and confirmed settlements; takeaway revenue is grouped by payment confirmation time, not creation time. Unpaid takeaway and unconfirmed closed table sessions excluded. Existing confirmed takeaway timestamp preserved on pickup. Takeaway discounts now included in Z-report totals; bill exports include recorded dine-in service charge, and GST label no longer asserts a fixed tax rate. Legacy records without confirmed payment evidence are excluded and require reconciliation if present.
- Date helper rejects malformed/nonexistent dates, export rejects reversed intervals, and fiscal-year prefix uses IST rather than server timezone. Default export covers 30 IST calendar days; a to-only request selects that day. Order activity counts remain based on creation date; they are not settlement counts.
- Verified: 22/22 unit tests including IST fiscal boundary, backend and frontend production builds, seeded API suite including invalid export date and correct Z-report date, Playwright parity/offline 4/4. Dedicated financial reconciliation fixtures, concurrent takeaway pickup and full accounting/production validation still outstanding; no live payments, deployment or real data access.
- V1 remains release candidate. Continue transaction concurrency, performance, frontend UX, and deployment gates; V2 not started.

## 2026-12-12 — V2 foundation and guided onboarding

- Created `refactor/v2` from V1 checkpoint `bdde272` using one checkout; `release/v1-candidate` unchanged. No schema changes or deployment.
- Added shared deterministic business presets and setup-check rules, owner-only tenant-scoped GET `/owner/onboarding/readiness`, responsive setup checklist, revised onboarding with explicit tax/settings confirmation and preset switching. Dashboard links to checklist. Onboarding response now returns only ID and setup flag, not full restaurant secrets. Invalid no-service / reservations-without-dine-in combinations rejected. No automatic payment activation; payment configuration is not proof of gateway verification.
- Added focus-visible baseline and V2 execution contract `04-V2-EXECUTION-PLAN.md`. Verified shared/backend/frontend builds, 24/24 unit tests, seeded API suite, 5/5 Playwright tests (including mobile preset preview and confirmation). Browser test does not save configuration. Existing API test suite mutates only the previously authorized seeded environment. Full UI redesign, automatic bulk provisioning, production acceptance, capacity testing, V1-to-V2 migration validation still pending.
- V1 remains a candidate, not released. Keep both release gates distinct. No paid resources or GitHub push. Next slice: React migration and more measured module/UX work.

## 2026-12-12 — V2 React runtime migration

- V2-only upgrade: React and React DOM pinned to 19.3.1, matching React 19 types. Intermediate duplicate runtime detected via npm ls; deduped, aligned exact versions and rechecked a single React/React DOM runtime throughout the web dependency tree. No Next.js framework change. Final Next build succeeds without React 18 deprecation warning.
- Verified 24/24 unit tests, backend and frontend builds, 5/5 browser tests and seeded API regression suite after the final runtime alignment. Production dependency audit remains 0 critical/0 high/4 moderate. No new schema migration or hosting changes. V1 branch stays at bdde272. Full UX redesign, bulk onboarding, latency benchmarks and migration/pilot verification are not complete.

## 2026-12-12 — V2 stack prototype and measured read-model optimization

- Added `apps/operations`, an isolated Vite 8.4.2 + TanStack Router 1.171.0 + React 19 static owner workspace preview. Real cookie-backed authentication and live readiness API, mobile UI, deep-link/reload and sign-out verified. Existing screens remain in Next.js; local fallback links point to localhost:3000. Static preview on 127.0.0.1:4173, not production deployment. No duplicate checkout. Selective shared API import reduced preview JS from 436.45 kB to 336.94 kB raw, from 133.07 kB to 107.06 kB gzip; not a comparison with the full Next app.
- Optimized owner setup read model from six Prisma statements to one tenant-parameterized SQL statement using existing Prisma connection pool; only a boolean gateway flag returned. Result parity verified across two seeded tenants and missing tenant. Interleaved sequential benchmark 20 samples/variant: six reads p50 285.2ms/p95 308ms; single query p50 138.8ms/p95 159.8ms. Switched V2 endpoint to single query. No schema changes. Benchmark is not production or order load testing.
- Drizzle 0.45.4 + pg 8.23.1 installed as development-only benchmark dependencies; `scripts/benchmark-v2-readiness.ts` guarded by seeded DB opt-in. Drizzle connection blocked by SELF_SIGNED_CERT_IN_CHAIN. Preserve certificate validation; configure trusted database CA before retry. No Drizzle production migration, no Bun/Go installed, no runtime benchmark. Vite build emits harmless client-directive bundler warnings; CI build step added for V2 (remote CI not run).
- Verified 24/24 unit tests, both existing app builds, Vite typecheck/build, seeded API suite, 6/6 Playwright regression tests; repeated new Vite test after selective imports and legacy-link adjustment. Production audit remains zero critical/high, four moderate. V1 untouched at bdde272, no remote push or paid infrastructure. Full UI/route migration, driver/runtime selection, concurrent order and settlement tests, deployment/restore and V1-to-V2 migration gates pending.

## 2026-12-12 — V2 guided restaurant provisioning

- Admin Add Restaurant routes now lead to a common wizard: identity, preset, real outlet address, floor/table count and capacity, subscription, review, private credential handoff and direct restaurant console link. Service atomically provisions restaurant, owner, menu, branch/floor/tables, tax placeholder and loyalty config; generated unique codes, validated service combinations and BASIC cap, duplicate email conflicts, no automatic email/payment. New QR ordering paused; no tax assumption; explicit owner tax review needed. Legacy API callers may omit initialOutlet; obsolete hidden modal code still needs removal.
- Admin console shares owner readiness model. First-login owner workspace blocked until first-password replacement; first-password endpoint rejects repeat use. Full staff-wide password enforcement and production go-live gates still pending. New owner wizard retains provisioned service settings and requires explicit GST entry. No schema change.
- Fresh shared/backend/frontend builds passed; 24/24 existing unit tests and 6/6 browser regression tests passed. New disposable fixture API test `backend/src/tests/v2-provisioning.ts` passed: unauthorized access, plan cap, atomic create, duplicate email case variants, unique tables, no email/gateway, tax review, password change, admin-owner parity and fixture-only cleanup. New admin wizard browser flow still needs dedicated verification. Existing Vite preview remains unchanged.
- Ordered continuing work and stop rules in `05-V2-EXECUTION-QUEUE.md`. V1 release branch unchanged. No paid infrastructure, remote push, real payments or deployment. Next: remove duplicate admin modal code, dedicated admin UI test, further provisioning safety, then transactional performance and route migration.

## 2026-12-12 — V2 admin browser verification and order retry security

- Removed two unreachable legacy restaurant creation forms and duplicate handlers from admin overview and restaurant list. Both use the unified provisioning wizard. Added seeded-only `tests/e2e/v2-admin-provisioning.spec.ts` with unique synthetic fixture cleanup, mobile preset and plan cap validation, real account creation, private credential handoff, admin console navigation and reopen without old credentials. First run timed out on the implicit Plan label locator; corrected locator and reran successfully (7.8s). Duplicate email API checks passed in prior provisioning test; browser test does not resubmit duplicate email.
- Fixed QR order idempotency replay before authorization: validate session credentials first, then scope retry to tenant/session/source. Counter retries require matching tenant, source, order type and table for dine-in. Preserved authorized retry even after session closure; no change to schema. Added API assertions for unauthorized replay and cross-source reuse; full seeded API suite passed. Inventory still deducted asynchronously outside order transaction; concurrent idempotency/stock/round/settlement fixes remain queued.
- Verified Next and backend builds, 24/24 unit tests, new admin browser test, seeded API suite, production audit gate (0 critical/high, 4 moderate). V1 remains unchanged; no paid resources, deployment or remote push. Remaining full Vite migration, UI, Drizzle CA/Bun benchmarks, standalone marketing, operational acceptance and restore verification are not complete.

## 4. Next Recommended Actions

1. Move repo out of OneDrive (e.g. `C:\dev\foodmart`) and push to private GitHub repo (`.github/workflows/ci.yml` ready).
2. Provision Oracle Always Free ARM VM (`ap-south-1` Mumbai/Hyderabad), deploy all-in-one (`ecosystem.config.cjs` + `Caddyfile.oracle.example` + Postgres 16 + Redis), and schedule nightly `scripts/backup-db.sh` -> Cloudflare R2 + test `scripts/restore-db.sh`.
3. Run 1–2 restaurant free pilot (2 full services) + manual thermal print / Razorpay own-keys smoke test before first paid onboarding.
