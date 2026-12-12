# Foodmart V2 — execution and release contracts

Current ordered work and continuation rules: [05-V2-EXECUTION-QUEUE.md](05-V2-EXECUTION-QUEUE.md).

## Boundaries
- V1 release candidate `release/v1-candidate` at `bdde272` remains untouched. No duplicate checkout, no paid resources, no runtime AI, no production DB writes during development.
- V2 branch `refactor/v2`; one checkout. Reuse existing schema and contracts until migrations have compatibility/rollback tests. V1 still needs production acceptance, backup/restore, load testing and hosting.
- One maintained product for restaurants; unrelated industries use separate products with reusable building blocks.

## Work packages
1. Onboarding: deterministic business presets, tenant-scoped readiness checks, safe explicit configuration, guided practice workflow. Never infer applicable taxes or enable online payments automatically. Configured != production ready.
2. UI: shared tokens/primitives, mobile-first customer flow, fast cashier controls, accessible kitchen display, owner and admin workspaces. Verify desktop and mobile routes, keyboard/focus/error states and contrast. Keep data flows and API contracts stable.
3. Domain modules: move controller business logic into typed services and repository functions incrementally; centralize entitlement rules, pricing, inventory, settlement and event contracts. No global rewrite without measurements.
4. Performance: baseline client transfer/INP, order confirmation and kitchen delivery p95/p99, DB queries/locks, CPU/RAM and SSE fan-out; optimize hot paths and validate before/after. Targets p95 order confirmation 500 ms and kitchen event delivery 1 s under agreed representative load, not guarantees.
5. Engineering foundation: reusable UI primitives, identity/session abstractions, configuration validation, test fixtures, observability, backup and deployment templates; document boundaries before extracting standalone packages. React 19 migration only with builds/E2E. Keep Hono, PostgreSQL, Prisma and SSE until evidence warrants change.
6. Release: migrate a copy of V1 test data, compare transactions, permissions and reports, restore backup, verify rollback, confirm pilot acceptance. No V2 production deployment before this gate.

## Stack experiment gates (V2)
- `apps/operations`: Vite + TanStack Router preview, migrate routes incrementally after parity. Use existing API, cookie sessions and shared source-level API import; no database access in browser. Local preview only; deployment routing and SEO/static marketing separation need separate validation.
- Benchmark Prisma model reads vs optimized parameterized SQL vs Drizzle with the same result set. Keep Prisma as production adapter until verified TLS, transaction semantics, schema/migration ownership and regression parity for Drizzle. Do not disable TLS verification. Bun/Go not currently installed; runtime migration requires isolated performance and compatibility evidence.
- Keep a single physical checkout; V1 remains at bdde272. No duplicate data migration or payment simulation against production.

## First implementation slice
- Deterministic outlet presets (no tax or gateway activation assumptions).
- Owner-only read-only configuration checklist backed by actual tenant-scoped records. No schema changes.
- Setup navigation and accessible shared components. Configuration completeness is not hardware or operational acceptance.
- Track each completed slice in 00-ACTIVE-HANDOFF.md and chitchat-context.md. Do not mark planned work complete without tests.
