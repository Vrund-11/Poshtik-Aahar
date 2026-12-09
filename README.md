# PostiKK Aaharr — Restaurant Operating System

Zero-cost Indian Restaurant QR Ordering, Offline Counter POS, Bilingual Kitchen Display (KDS), GST Invoicing, `FM-XXXX` Loyalty & Owner ERP.

> **Cross-Agent Context (Gemini <-> Antigravity):**
> Start with [GEMINI.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/GEMINI.md), [AGENTS.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/AGENTS.md), and [docs/context-management/00-ACTIVE-HANDOFF.md](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/docs/context-management/00-ACTIVE-HANDOFF.md).

## Directory Structure

- `apps/web` — Unified Next.js 14 App Router app (`(marketing)`, `(guest)`, `(pos)`, `(admin)/admin`, port `3000`)
- `backend` — Hono HTTP & SSE API server (`19` feature modules + `/sse/*`, port `5000`)
- `packages/shared` (`@foodmart/shared`) — Shared TypeScript types, Zod validators, RBAC helpers, Dish Avatars, API helper
- `packages/database` (`@foodmart/database`) — Prisma 5 Client wrapper (`db`, `Prisma`)
- `packages/print-bridge` (`@foodmart/print-bridge`) — Optional silent ESC/POS thermal print daemon (`9100`/USB/LAN)
- `prisma` — Consolidated schema (`schema.prisma`) & seed (`seed.ts`)
- `docs` — Architecture blueprints (`01`–`07`), deployment guides & cross-agent context (`docs/context-management/`)
- `tests` — Playwright E2E suite (`tests/e2e/`)

## Quick Start

1. **Install dependencies & generate Prisma 5 client:**
   ```powershell
   npm install
   node_modules\.bin\prisma.cmd generate --schema=prisma/schema.prisma
   ```
2. **Build shared contracts & start dev servers:**
   ```powershell
   npm run build --workspace=packages/shared
   npm run dev
   ```
3. **Run verification gates:**
   ```powershell
   npx tsx --test backend/src/tests/v3-unit.ts
   npm run build
   ```
