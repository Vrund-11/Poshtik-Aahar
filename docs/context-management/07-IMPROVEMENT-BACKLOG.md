# Foodmart improvement backlog

Status values: TODO, IN PROGRESS, DONE, BLOCKED. Record revision, commands and evidence with each result. Existing rehearsal results do not automatically close these tasks.

- [x] P0: Verify authoritative branches, staged changes and V1/V2 relationship. Evidence: `09-BASELINE-AUDIT.md`; source revisions and rehearsal mismatch recorded.
- [x] P0: Fix cross-restaurant inventory recipe mutation in current checkout. Evidence: isolated two-tenant PostgreSQL HTTP test, 28/28 unit tests, backend build. Draft branches still need the fix.
- [ ] P0: Inventory product flows, contracts, schema and operational dependencies from source.
- [ ] P0: Establish repeatable local environment and representative latency, throughput, resource and error baseline. Partial: local paid takeaway repository transaction benchmark at concurrency 1/5/10, with correctness assertions; excludes HTTP, pricing, SSE and DB CPU. See `14-ORDER-TRANSACTION-BASELINE.md`.
- [ ] P0: Characterize critical business rules and build parity tests for pricing, taxes, inventory, orders, payments, settlement, loyalty, authorization and tenancy. Partial: inventory tenant and table reset race tests, guest loyalty guard tests pass on current checkout. Other flows and draft parity remain open.
- [x] P0: Complete table reset and order concurrency review for QR, counter and payment-intent paths. Three isolated PostgreSQL race tests passed; see `09-BASELINE-AUDIT.md`. Continue checking any new order entry path as it is added.
- [ ] P0: Audit migrations, backups, restore, retries, idempotency and failure recovery. Fresh migration plus schema diff pass on disposable PostgreSQL; inventory outbox deduction, reversal and retry passed a local integration test. Populated V3 upgrade and a local custom-format backup/restore drill now pass; three-process inventory claim and stale-claim recovery pass. Durable payment attempts and bounded synthetic-provider reconciliation pass focused tests. Production Linux backup/restore and off-host storage, real Razorpay sandbox, operator review UI, and production crash recovery remain.
- [ ] P1: Implement or extend safe local payment simulation after reviewing existing mock behavior.
- [ ] P1: Profile and optimize the largest measured bottlenecks, with before/after and regression checks.
- [ ] P1: Review frontend performance, real workflows, logs, security and operations.
- [ ] P2: Compare Prisma and Drizzle on actual project code for clarity, transaction correctness, schema migrations and maintenance; record decision. Partial: isolated order guard and rollback comparison, provisional decision to retain Prisma; full order/settlement and concurrent parity remain. See `14-ORM-COMPARISON.md`.
- [ ] P2: Implement and benchmark a Rust prototype of a measured bottleneck against Node with equivalent business logic; record decision. Partial: exploratory onboarding read model compiled and matched six synthetic cases; short-run results are in `15-RUST-READINESS-EXPERIMENT.md`. This is not a measured order bottleneck or full parity.
- [ ] P2: Rehearse a full simulated restaurant shift and recovery.
- [ ] Release gate, deferred: real payment sandbox, staging, real devices, pilot and operational readiness.
