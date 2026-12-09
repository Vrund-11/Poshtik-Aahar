# GEMINI.md — Cross-Agent Context Entry for PostiKK Aaharr

This repository builds **PostiKK Aaharr** (Indian Restaurant POS, QR Ordering, Loyalty & Growth OS). Workspace folder is `foodmart/` and internal npm packages use `@foodmart/*`.

## Mandatory First Reads (Continuity With Antigravity)
Before planning or editing any file, read in order:
1. `docs/context-management/00-ACTIVE-HANDOFF.md` — Current status, active locks, latest verified builds/tests, next actions.
2. `docs/context-management/01-PRODUCT-ARCHITECTURE.md` — Full app/backend/package/infra map.
3. `docs/context-management/02-API-AND-SCHEMA-CONTRACTS.md` — Auth headers, RBAC matrix, loyalty & pricing invariants.
4. `docs/context-management/03-FAST-EXECUTION-PLAYBOOK.md` — Mandatory parallel subagent, workflow & plugin routing rules.
5. `docs/06-testing-and-deployment/05-PRODUCTION-HARDENING-MASTER-PLAN.md` (plus `docs/README.md`) — Active production hardening roadmap & audit specs.
6. `graphify-out/GRAPH_REPORT.md` — Knowledge graph god nodes and community layout.

## Non-Negotiable Rules
- **Parallel Execution First:** Consult `docs/context-management/03-FAST-EXECUTION-PLAYBOOK.md` upfront to route plugins/skills (`context7`, `ui-ux-pro-max`, `agy-fast`, `browser`) and split Backend / Frontend / Tests across parallel subagents instead of serial single-thread loops.
- **Prisma 5 Binary Rule:** NEVER run global `npx prisma` (resolves to Prisma 8). Always use:
  - `node_modules\.bin\prisma.cmd generate --schema=prisma/schema.prisma`
  - `node_modules\.bin\prisma.cmd db push --schema=prisma/schema.prisma`
- **Build & Test Gate After Edits:**
  1. `npm run build --workspace=packages/shared` (if `packages/shared` changed)
  2. `npx tsx --test backend/src/tests/v3-unit.ts`
  3. `npm run build --workspace=backend`
  4. `npm run build --workspace=apps/web`
  5. `graphify update .`
- **Handoff Hygiene:** Update `docs/context-management/00-ACTIVE-HANDOFF.md` and append a concise status entry to `chitchat-context.md` when finishing a session so Antigravity picks up seamlessly.
