# PostiKK Aaharr — Active Cross-Agent Handoff (`00-ACTIVE-HANDOFF.md`)

## Current improvement audit

- 2026-12-22: fixed offline sync ordering so unresolved related orders block settlement, with atomic IndexedDB order save, browser-profile Web Lock and clear blocked/error UI; other devices/profiles and online writes are not coordinated. Mocked browser suite 10/10 including cross-tab, storage failure, legacy state and absent Web Locks; backend/web builds and 37 units pass. Added isolated same/multi-table lock contention profile (`18-TABLE-CONTENTION-PROFILE.md`) and Node order transaction characterization (`experiments/rust-order`), without unsafe lock change or Rust order parity claim. See `18-OFFLINE-ORDERING.md` and release gates.

- 2026-12-22: order profiling found duplicate round numbers under concurrent same-session orders. QR/counter/prepaid allocate max existing round plus one under the existing session/table lock, including cancelled rounds; events use the stored value. Mixed-path isolated DB and HTTP/KDS 150-order tests pass, no speedup claim. Added mocked offline POS recovery test (retry preserves payload/key after failure and reload) and removed unsupported printed-ticket claim. Seven mocked browser tests, 37 units and backend/web builds pass. Legacy takeaway evidence runbook in `17-LEGACY-TAKEAWAY-RECONCILIATION.md`; no historic data changed.

- Guest takeaway correctness: new unpaid guest orders now explicitly start PENDING and atomically enqueue a recipe snapshot DEDUCT; rejection atomically enqueues REVERSE and refuses confirmed payments. Simulated shift and existing takeaway tests pass, including concurrent rejection and stock restoration. Historical guest orders with the old CONFIRMED default and no actual payment are blocked from rejection pending reconciliation; do not mass-update without evidence.

- 2026-12-22 optimization continuation: added isolated QR HTTP-to-authenticated-KDS SSE baseline (150 orders, 0 errors; one synthetic run, 50 per concurrency; see `16-HTTP-ORDER-KDS-BASELINE.md`), initial order/payment flow map, mock refund 409/failed-webhook cases, and CI prepaid shift slice including stale inventory recovery. Local isolated regressions passed; no full shift, production capacity, real provider or device claim. See `16-SIMULATED-SHIFT-REHEARSAL.md` and backlog.

- 2026-12-22 optimization plan resumed: added disposable local paid takeaway repository benchmark and narrow Prisma/Drizzle order guard comparison, with findings in `14-ORDER-TRANSACTION-BASELINE.md` and `14-ORM-COMPARISON.md`. These are exploratory single-host runs, not full API or production capacity. Rust onboarding readiness prototype compiled in GitHub Actions run 51057924875, matched six synthetic cases and completed short load rounds; results and limitations are in `15-RUST-READINESS-EXPERIMENT.md`. It is exploratory; no order bottleneck is yet identified. Keep production Node/Prisma until equivalent behavior and representative evidence justify a change. See `07-IMPROVEMENT-BACKLOG.md`.

- 2026-12-22: owner-only historical prepaid reconciliation restores original charge snapshots only from owner-supplied evidence after capture, tenant, session and arithmetic checks, with atomic audit and concurrency protection. Owner screen and table link added; isolated PostgreSQL regression passes, eight migrations and zero schema drift. Distinct late captures reopen review; duplicate observations stay deduplicated, verified on two isolated DBs. Takeaway guests with valid order access can see a minimal refund summary; privacy regression passes. Offers errors are visible. Backend/web builds, 37 units and six mocked browser tests pass. Whole-order review closure, customer notifications, sandbox and operational/pilot gates remain open.

- 2026-12-22: owner refund screen now offers a provider-checked balance estimate including local pending reservations; submission rechecks under lock. Payment review can record an observed capture as fully refunded after a fresh provider check, with concurrent idempotent event creation; the overall review remains open for later captures. Owner service toggles reload actual state and report failures. Updated write-excel-file to 4.1.21: production npm audit reports zero vulnerabilities; isolated workbook/refund/tenant regression passes. Refund and review isolated PostgreSQL regressions pass, mocked browser suite 5/5, units 37/37, backend and web builds pass. Provider sandbox, full review closure, historical reconciliation, customer notifications, off-host recovery, representative load and pilot remain open.

- Refund UI continuation: added an owner test refund screen with same-request retry, browser-tab coordination, ledger and dashboard link. Payment review has manual checking instructions; automatic closure remains unsafe without order-wide evidence and reopening on new capture. Takeaway tracking now distinguishes cancelled and online-pending payments; mocked browser payment UX and lost-response refund retry checks pass 4/4 and run in CI. Admin all-order value is labelled to include unpaid/cancelled and aggregated in the database. Shared/backend builds and 37/37 units pass; real Razorpay, cross-device workflows and release gates remain open.

- Z-report now displays exception refunds and its late-capture subset. Web production build and diff check pass; graphify refreshed. Restaurant owner will confirm credit-note policy; the specific accounting treatment remains to be recorded. Owner refund UX and release gates remain open.

- 2026-12-21 refund continuation: added test-gated owner-only refund request, durable refund/event ledger, provider lookup and exact idempotent retry, signed refund webhooks, single-flight lease and terminal conflict audit. Synthetic provider isolated PostgreSQL regression passes 1/1; Prisma schema diff zero. Owner analytics/Z-report and workbook now separate gross sales, processed refunds and net, with late-capture exceptions; isolated reporting regression passes. Backend/web production builds (63 routes), 37/37 units and CI YAML formatting pass. Real Razorpay test account, owner refund UI, accounting policy, off-host recovery, pilot and performance/security gates remain; keep `ENABLE_TEST_REFUNDS=false`. Draft PR #2 is the review vehicle.

- 2026-12-21 payment review and recovery continuation: introduced PaymentReviewEvent and migration for distinct late/conflicting captures and owner-only provider rechecks; GET review shows history without changing payment state. Synthetic-provider API regressions for tenant/role access, mismatch, failure and duplicate captures passed on three isolated PostgreSQL databases, all removed. Prisma migration diff zero, backend/web builds and 37/37 unit tests pass. Backup checksum is now portable and a Linux disposable restore drill is wired into CI with matching PostgreSQL 16 client/server; verify its latest run on draft PR #2. Refund execution, provider-verified resolution, real Razorpay test account, off-host recovery and pilot remain open. See release ledger.

- 2026-12-21 prepaid snapshot continuation: added nullable booked service charge and round-off fields to Order with additive migration, persisted them before payment provider order creation, and made captured table settlement validate booked arithmetic without reading current tax settings. A disposable PostgreSQL test passed for changed tax/service settings and missing legacy snapshot; five migrations applied with zero drift and the test database was removed. Backend/web builds and 37/37 units passed. Graphify was refreshed. Historical prepaid orders without snapshots remain blocked for explicit reconciliation. GitHub Actions run `50802901713` passed all three jobs on head `05aa353`. Draft PR #2 remains the review vehicle; see release ledger.

- 2026-12-21 Git/GitHub continuation: created `codex/v2-release-hardening` from the Foodmart checkout, committed the earlier staged V2 changes separately (`67c2d7e`) from the hardening candidate (`d24d8e3`), and merged current `origin/main` cleanly. Published the branch to the private `Vrund-11/Poshtik-Aahar` repository and opened mergeable draft PR #2. Its first GitHub Actions run passed `verify`, `postgres-regressions`, and `browser-ux`. Local unit 37/37 and backend/web builds (63 routes) also passed before push. The branch is a review candidate; payment/refund operations, Razorpay test-account verification, production recovery, and pilot remain open. See `13-RELEASE-READINESS.md`.

- 2026-12-21 focused acceptance continuation: added an isolated PostgreSQL API regression for payment review tenant/role/active-staff access (1/1), with the review queue linked from the manager navigation and extended the takeaway gate regression through counter accept, ready, paid pickup and completed listing (1/1). Both exact disposable databases were dropped. Added Playwright guest payment/tracking UX checks (3/3 locally) and `browser-ux` CI job; existing PostgreSQL CI job now includes payment-review regression. Backend TypeScript build, CI YAML parse and diff check pass. GitHub CI has not run remotely; full browser shift, live Razorpay test account, audited review resolution/refunds, off-host recovery, and pilot remain open. See `13-RELEASE-READINESS.md`.

- 2026-12-21 UX and payment operations pass: added an owner payment-review queue backed by tenant-scoped, active OWNER/MANAGER `GET /payments/review` (read-only; no refund action). Manager takeaway board now uses dedicated accept/reject/ready routes, records counter tender through `/takeaway/:id/paid` before pickup, and loads the 10 latest completed orders so the Picked Up count is real; gateway-paid pickup uses the status route. The guest bill hides a QR after payment notification, polls current bill status, handles load failure with Retry, and uses a full-amount QR with staff-assisted split guidance. Manager settlement resets UPI verification on table/payment changes, displays offline amount due, blocks offline queue fallback for prepaid/reward sessions, and reports offline save failures. The guest cart retains an idempotency key across retries of the same checkout; takeaway tracking now distinguishes amount due from paid, cancelled orders, and update errors with a polling fallback. Backend and web production builds passed (63 web routes), npm test 37/37 and `git diff --check` passed. Browser acceptance and real provider sandbox have not run; these changes are not release certification. Pre-existing staged work was preserved. Graphify update remains deferred because its generated files are staged already.

- 2026-12-16 second hardening pass: PostgreSQL checks pass for unpaid gateway order transitions, takeaway manager/anonymous retry boundaries, subscription captured-payment gating, and mixed/fully prepaid table settlement (each 1/1; exact disposable DBs dropped). The owner and guest bill UIs now show prepaid credit and amount due, with payment actions blocked while reconciliation is pending; loyalty session preview uses unpaid orders and the authoritative table balance. SaaS billing is restricted to test keys and local development mock, with provider capture required before plan activation. A clean Linux Docker `npm ci` now passes after removing the direct Windows SWC dependency and locking the Linux esbuild native package as optional. The new GitHub CI PostgreSQL job parses locally but has not run remotely. Local unit suite 37/37, package/database/shared and web builds pass; backend build passed after retaining the signed webhook internal path. Release remains blocked by real sandbox, refund operations/review workflow, browser acceptance, Linux off-host restore, and pilot validation.

- 2026-12-16 payment and CI continuation: a durable payment attempt and receipt now persist before provider order creation; uncertain responses recover via exact receipt lookup without a second POST, and late/conflicting captures are retained for manual review. Eight focused synthetic-provider PostgreSQL checks pass; npm test 37/37, backend/web builds (62 routes), and diff check pass. CI now provisions PostgreSQL and runs isolated inventory, analytics, payment and table race regressions, but the new GitHub workflow has not yet run remotely. Real Razorpay sandbox, refund execution, operator review UI, and full browser checkout remain unverified. Existing staged edits remain untouched; no deployment or real payment occurred.

- Latest inventory work: durable inventory operations, migration, worker and transaction enqueue edits exist unstaged. Worker claim generation and row locking fence stale retries. An isolated PostgreSQL test now verifies deduction, duplicate enqueue, reversal and transient failure retry (1/1); retry scheduling uses database time after the test exposed rapid repeated claims. Fresh migrations (3/3) and schema diff pass; the disposable database was dropped. npm test 34/34, shared/backend/web builds (62 routes), and git diff --check pass. Graphify update remains unrun because its generated files contain pre-existing staged edits. Three-worker inventory claiming and stale PROCESSING reclaim now pass on isolated PostgreSQL (1/1); production crash/restart behavior remains unverified. A populated V3 baseline with restaurant, menu, table, order and confirmed payment survived all four current migrations, with zero Prisma schema drift; custom-format backup and restore into a second disposable database preserved the data and migration history. Both databases and the archive were removed. See `12-DATABASE-RECOVERY-DRILL.md` for exact commands. The Linux scheduled backup scripts and off-host storage still need a host drill. Owner revenue HTTP regression passes on a separate disposable PostgreSQL database (1/1): pending payments yield zero revenue, confirmed dine-in/takeaway yield settled revenue, and order counts remain intact. That disposable database was also dropped. No live gateway or production deployment was exercised.

- See `06-IMPROVEMENT-ROADMAP.md`, `07-IMPROVEMENT-BACKLOG.md`, `08-TECHNOLOGY-DECISIONS.md`, `09-BASELINE-AUDIT.md`, `12-DATABASE-RECOVERY-DRILL.md`, and `13-RELEASE-READINESS.md` in this directory. Preserve product logic and existing staged changes.
- Previous rehearsal copies labelled V1 and V2 contained the same V2 source trees. Exact V1 and V2 candidate trees have since been reconstructed and verified; V1 48/48 and V2 50/50 units plus backend/web builds pass. See `10-VERIFIED-CANDIDATE-BASELINE.md`. Fresh integration/load is still pending because the temporary Linux runner filled its disk; there is no valid V1-versus-V2 latency comparison.
- Checked-out `refactor/v2` is not `codex/v2-hardening-draft`; do not overwrite staged changes or assume draft payment fixes are present. Oracle and real Razorpay are deferred. Investigate payment and loyalty audit risks in the baseline audit before launch.
- Table PATCH reset and DELETE deactivation guards plus QR order transaction recheck are unstaged in the current checkout. The simultaneous reset/order test passed on a disposable PostgreSQL database; counter/payment paths still need race review.
- Guest loyalty guard is unstaged: public token issuance and phone-only personal rewards are blocked. npm test 29/29, backend build and web build (62 routes) pass. Guest self-service loyalty needs a verified identity channel. Live API tests remain.
- Clean migrations now apply on a disposable PostgreSQL database after BOM removal and addition of the candidate schema alignment SQL. Prisma migrate diff against current schema reports no difference (exit 0); disposable database was dropped. Existing populated database upgrade remains unverified. See `09-BASELINE-AUDIT.md`.
- Counter seating/deactivation and payment intent/reset race tests pass on disposable PostgreSQL databases; fixtures and databases were removed. Payment retries now check restaurant/session context, and public takeaway retry does not reveal tracker keys. npm test 32/32 and backend build pass. Provider-order orphan/retry reconciliation remains open. Inventory tenant isolation fix is unstaged in the current checkout, not yet in either hardening draft. Four focused unit tests and one isolated PostgreSQL HTTP test passed; combined unit suite 28/28, backend build and git diff --check passed. Graphify was not updated because its output already contains staged user changes. See `09-BASELINE-AUDIT.md`.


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
