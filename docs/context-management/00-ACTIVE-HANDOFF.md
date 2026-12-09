# PostiKK Aaharr — Active Cross-Agent Handoff (`00-ACTIVE-HANDOFF.md`)

> **Shared Live State Between Gemini & Antigravity**
> Whether continuing in **Gemini (CLI / LocalBridge)** or **Antigravity (IDE Agent)**, read this file + [GRAPH_REPORT.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/graphify-out/GRAPH_REPORT.md) first, check active locks before editing, and update this file before finishing your turn.

---

## 1. Current Product & Sprint State

- **Product Name:** **PostiKK Aaharr** (repository workspace folder remains `foodmart/`, npm scope `@foodmart/*`)
- **Latest Milestone:** **Production Hardening Complete & Verified (2026-12-09)**
- **Active Ownership Locks:** None — clean handoff ready for Oracle VM deploy and live pilot.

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

## 4. Next Recommended Actions

1. Move repo out of OneDrive (e.g. `C:\dev\foodmart`) and push to private GitHub repo (`.github/workflows/ci.yml` ready).
2. Provision Oracle Always Free ARM VM (`ap-south-1` Mumbai/Hyderabad), deploy all-in-one (`ecosystem.config.cjs` + `Caddyfile.oracle.example` + Postgres 16 + Redis), and schedule nightly `scripts/backup-db.sh` -> Cloudflare R2 + test `scripts/restore-db.sh`.
3. Run 1–2 restaurant free pilot (2 full services) + manual thermal print / Razorpay own-keys smoke test before first paid onboarding.
