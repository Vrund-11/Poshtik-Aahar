# PostiKK Aaharr

**A restaurant workspace for the journey from order to kitchen to bill.**

PostiKK Aaharr brings guest ordering, counter operations, kitchen coordination and owner reporting into one application. Diners can browse a restaurant’s menu and place an order; staff can follow it through preparation and settlement; owners can manage the menu and review service activity.

![Conceptual diagram: guest or counter order, kitchen preparation, settlement and owner review](docs/assets/restaurant-flow.svg)

<sub>Illustration of the intended service flow, not a screenshot. Available features depend on setup and permissions.</sub>

## A closer look

![Screenshot of the PostiKK Aaharr marketing homepage](docs/assets/homepage.png)

<sub>Marketing homepage from the current build; its service overview uses illustrative example data.</sub>

| For | What they can do |
| --- | --- |
| **Guests** | Browse a QR menu, place dine-in or takeaway orders, follow order status and view a bill. |
| **Counter & floor staff** | Manage tables, enter orders, review the bill and record payment. |
| **Kitchen** | Follow incoming orders and update preparation status. |
| **Owners** | Set up menus, staff and restaurant settings; review orders, reports, inventory and payment exceptions. |
| **Platform administrators** | Provision and manage restaurants from an admin workspace. |

A typical dine-in visit starts when a guest scans a table QR or staff enter an order at the counter. The kitchen receives the order, staff settle the table, and the owner can review the day’s activity. Takeaway follows a separate order and pickup flow.

## Current status

See [Optimization and release status](OPTIMIZATION-STATUS.md) for what has been measured, what remains unverified, and which branch contains the current work.

**This repository is an active release candidate, not a production-ready deployment.** Features have different levels of testing and some flows still have known release blockers. In particular, prepaid reward redemption is temporarily unavailable until reservation and reconciliation are complete; legacy captures and stale counter-takeaway rewards can require manual review. Guest identity, payment-provider testing, recovery, representative load and restaurant pilot acceptance also remain open. Do not use real customer data or accept real payments until the [release readiness ledger](docs/context-management/13-RELEASE-READINESS.md) is complete.

Razorpay is deferred for now; local mock payments require explicit development-only configuration and are not evidence of real gateway behavior. Oracle or another production host has not been selected for this release. See the [loyalty reservation blocker](docs/context-management/20-LOYALTY-RESERVATION-BLOCKER.md) for the original reproduction and the remaining design work.

## Explore the code

| Directory | Purpose |
| --- | --- |
| [`apps/web`](apps/web) | Next.js guest, staff, owner, admin and marketing interfaces. |
| [`backend`](backend) | Hono API and server-sent events for restaurant operations. |
| [`packages/shared`](packages/shared) | Shared validation, types and utilities. |
| [`packages/database`](packages/database) and [`prisma`](prisma) | Prisma client, PostgreSQL schema and migrations. |
| [`apps/operations`](apps/operations) | Separate V2 owner workspace preview; it does not replace the full web application. |
| [`packages/print-bridge`](packages/print-bridge) | Optional local print bridge. |
| [`docs`](docs) | Architecture, handoff and release evidence. |

## Run locally

Use Node.js 22 and npm, a **disposable PostgreSQL database**, and optionally Redis. Commands below run from the repository root. The project uses the repository’s Prisma 5 installation; do not use a globally installed Prisma.

1. Install the locked dependencies and create local configuration:

   ```sh
   npm ci
   ```

   Copy [`.env.example`](.env.example) to `.env`, point `DATABASE_URL` at your disposable local database and replace the example auth and encryption secrets with local values. Copy [`apps/web/.env.example`](apps/web/.env.example) to `apps/web/.env.local`. Keep secrets out of Git.

   For a single-process local development setup without Redis, set `USE_MEMORY_CACHE=true`. This is not a production or multi-worker substitute for Redis.

2. Generate the client, apply migrations to the disposable database and build shared packages:

   ```sh
   npx --no-install prisma generate --schema=prisma/schema.prisma
   npx --no-install prisma migrate deploy --schema=prisma/schema.prisma
   npm run build --workspace=packages/database
   npm run build --workspace=packages/shared
   ```

   Migrations change the database configured in `DATABASE_URL`. Confirm the target before running them. Seeding is optional and can create or change data; inspect [`prisma/seed.ts`](prisma/seed.ts) and its configuration before using `npm run db:seed`.

3. Start the development servers:

   ```sh
   npm run dev
   ```

   Open the web app at [localhost:3000](http://localhost:3000). The API defaults to port 5000.

## Verification

```sh
npm test
npm run build --workspace=backend
npm run build --workspace=apps/web
```

The root unit suite is only one part of verification. The [CI workflow](.github/workflows/ci.yml) also runs isolated PostgreSQL regressions, browser UX checks and a backup/restore drill. Database tests may create or modify fixtures: run them only against their explicitly named disposable databases. The counter takeaway/table wallet regression runs in CI; prepaid reward concurrency remains a separate release gate.

## Working on the project

Start with the [active handoff](docs/context-management/00-ACTIVE-HANDOFF.md), [improvement backlog](docs/context-management/07-IMPROVEMENT-BACKLOG.md) and [release ledger](docs/context-management/13-RELEASE-READINESS.md). Keep business rules and existing data in mind, add focused regression coverage for behavioral changes, and record any unverified assumptions or remaining release gates. Keep changes in version control and review their tests and release gates; never commit credentials or local environment files.
