# Foodmart improvement roadmap

Status: planning. V2 is the primary audit target; assess V1 impact separately. Preserve all existing staged and unstaged changes. Oracle hosting and real Razorpay testing are deferred.

## Non-negotiable: preserve product logic

Before any rewrite, extract existing behavior and contracts from the actual source and tests. Preserve server-authoritative pricing, taxes, rounding, order and inventory state transitions, settlement, payment and refunds, idempotency, concurrency, loyalty, tenant isolation, authorization, API contracts and data compatibility. Use characterization tests, cross-implementation contract tests and end-to-end tests against identical fixtures, including retries, errors and edge cases. Record discrepancies, investigate existing bugs separately, and change behavior only deliberately. This applies to every migration, including Rust and Drizzle.

## Sequence

1. Source inventory and baseline: verify V1/V2 revisions, existing changes, components and scripts. Build repeatable isolated local setup and measure representative traffic, query time, errors, p50/p95/p99 and resources.
2. Correctness and recovery: audit critical business rules and tenancy, payment reconciliation, concurrency, jobs, migration and restore. Add meaningful tests and record unresolved risks.
3. Local payment simulator: build on existing mock guard and provider boundaries after inspection. Cover success, failures, timeout, duplicate/delayed events, refunds and reconciliation. Production must reject simulated payments. Real provider sandbox remains a release gate.
4. Optimization: use measured evidence to address slow queries, locks, transaction duration, cache, backend and frontend performance. Capture before/after and correctness results.
5. Technology decisions: compare Prisma and Drizzle for readability, maintainability, migrations and representative transactions. Benchmark Rust against Node on a real bottleneck using equivalent logic and identical workloads. Adopt changes only after parity and a reasoned decision.
6. Simulate a full restaurant shift, faults and recovery. Real staging, payment sandbox, devices and pilot remain required for launch.

Benchmark correction: the previous rehearsal labeled V1 and V2 used byte-identical V2 backend and frontend source trees, verified against Git tree hashes. Its p95 figures are not valid V1-versus-V2 results. Do not rely on earlier V1 rehearsal results as evidence of V1 behavior. Rebuild fresh copies from their exact candidate commits, verify tree hashes and rerun the relevant tests and benchmarks. Define targets after profiling and traffic assumptions.
