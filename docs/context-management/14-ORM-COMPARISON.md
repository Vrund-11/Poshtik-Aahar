# Prisma and Drizzle: isolated order guard comparison

## Scope and result

On 2026-12-22 we compared two implementations of the guarded status update in `OrderRepository.updateOrderStatusAndTable`, using the current Foodmart schema and a freshly migrated local PostgreSQL database. The Prisma version uses `updateMany` in an interactive transaction; the Drizzle version uses parameterized SQL inside a transaction. Both read the resulting status. The test verified allowed counter and captured orders, rejected pending gateway and cancelled orders, and rolled back an intentional failure. It did not test the full production method, returned order items, table status, inventory, tenant authorization, an HTTP request, or simultaneous operations.

For this single local run, with 10 warmups and 100 timed serial operations per implementation, alternating their order:

| Implementation | p50 | p95 | p99 |
|---|---:|---:|---:|
| Prisma | 2.001 ms | 2.496 ms | 3.142 ms |
| Drizzle with SQL | 1.351 ms | 1.678 ms | 1.761 ms |

The interval covered the transaction and status read. Fixture reset and setup were outside it. The database, machine, Node process and fixture shape were the same, but the two libraries used their own default connection pools and query implementations. No CPU, memory, throughput or parallel-load measurements were made, and exclusive use of the host and PostgreSQL was not established. Other work may have overlapped; repeat in isolation before using the figures for a decision. These timings are not production latency, a full ORM comparison, or a reason on their own to rewrite Foodmart.

## Maintainability in this codebase

- The existing Prisma schema, generated client and eight migration files already describe the production database. The guarded update is expressed using typed `updateMany`; its transaction and returned relations are integrated with the rest of the repository. Prisma also supports parameterized raw SQL for targeted difficult queries.
- The Drizzle comparison makes PostgreSQL's `UPDATE ... RETURNING`, enum casts and transaction explicit. For a team comfortable with SQL this is easy to trace, but the sample uses SQL text and does not model Foodmart's full schema in Drizzle or establish migration ownership, relation handling, error mapping or long-term type safety.
- A full change would require mapping the real schema and enums, preserving migration history, all order/settlement locking and authorization behavior, generated types, error handling and all regressions. Two ORMs add dependency and review cost until such a migration finishes.

## Working decision

Keep Prisma for the current production implementation; use targeted parameterized SQL where profiling identifies a query that needs it. This is a provisional maintainability decision grounded in the existing codebase and the limited test, not a claim that Prisma is inherently faster or easier for every team. Revisit after equivalent representative menu, order and settlement operations, migrations and concurrent transaction tests are compared.

## Reproduce safely

Use a fresh disposable PostgreSQL database named exactly `foodmart_orm_comparison_ci` on `127.0.0.1`. Set `DATABASE_URL` to that database and `NODE_ENV=test`, deploy all migrations with the repository's Prisma 5 binary, then run `node_modules/.bin/tsx scripts/compare-orm-order-guard.ts`. The script rejects other hosts and database names, creates test fixtures, and removes them. Drop the disposable database afterward. The recorded local database was removed.
