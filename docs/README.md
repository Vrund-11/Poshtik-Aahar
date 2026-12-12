# PostiKK Aaharr Documentation Index (`docs/`)

Active documentation for **PostiKK Aaharr** (Indian Restaurant POS, QR Ordering, Loyalty & Growth OS). Completed V3/V4 build specs and superseded Vercel/Supabase setup guides were removed to keep only live contracts and active production-hardening plans.

---

## Active Docs (10 Specs + Index)

V2 branch: [04-V2-EXECUTION-PLAN.md](context-management/04-V2-EXECUTION-PLAN.md) — architecture, onboarding, UI, performance and migration gates.

### `context-management/` (Cross-Agent Continuity Hub)
1. [00-ACTIVE-HANDOFF.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/context-management/00-ACTIVE-HANDOFF.md) — Live Gemini <-> Antigravity handoff state, locks, verified gate & next actions
2. [01-PRODUCT-ARCHITECTURE.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/context-management/01-PRODUCT-ARCHITECTURE.md) — Full `apps/web`, `backend`, `packages/*`, and infra map
3. [02-API-AND-SCHEMA-CONTRACTS.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/context-management/02-API-AND-SCHEMA-CONTRACTS.md) — Auth headers, RBAC matrix, loyalty anti-stacking & pricing invariants
4. [03-FAST-EXECUTION-PLAYBOOK.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/context-management/03-FAST-EXECUTION-PLAYBOOK.md) — Parallel subagent, workflow & plugin routing playbook

### `01-architecture/`
5. [03-AUTH-SSE-AND-CLUSTER-HARDENING.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/01-architecture/03-AUTH-SSE-AND-CLUSTER-HARDENING.md) — `HttpOnly` auth refresh fix, `/staff/refresh` DB session check, KDS SSE reconnect + polling fallback, PM2 single-node guard

### `02-pos-offline-hardware/`
6. [04-OFFLINE-RESILIENCE-AND-SYNC-HARDENING.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/02-pos-offline-hardware/04-OFFLINE-RESILIENCE-AND-SYNC-HARDENING.md) — Dead-letter sync protection, >15m offline auth survival, Manager floor/tax cache, SW precache & KDS offline scope

### `03-payments-and-saas/`
7. [03-PAYMENT-SECURITY-AND-WEBHOOK-HARDENING.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/03-payments-and-saas/03-PAYMENT-SECURITY-AND-WEBHOOK-HARDENING.md) — Atomic `confirmPrepaidOrder` & `closeSessionTransaction`, per-restaurant webhook secret, amount check, zero platform funds-holding, idempotency

### `06-testing-and-deployment/`
8. [03-SECURITY-AUDIT-AND-HARDENING-CHECKLIST.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/06-testing-and-deployment/03-SECURITY-AUDIT-AND-HARDENING-CHECKLIST.md) — Tenant isolation, rate limits, UPI/GST compliance & release checklist
9. [05-PRODUCTION-HARDENING-MASTER-PLAN.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/06-testing-and-deployment/05-PRODUCTION-HARDENING-MASTER-PLAN.md) — Week 1–6 launch hardening plan (Git/OneDrive/CI, secrets, `exceljs`, compliant Oracle all-in-one + R2 backups, pilot & DPDP)
