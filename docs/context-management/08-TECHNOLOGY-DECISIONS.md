# Foodmart technology decisions

## Decision policy

Choose the option most understandable and maintainable for the actual team and codebase, while preserving business rules and meeting measured performance requirements. Compare concrete code and tests; do not infer superiority from marketing or a microbenchmark. Record evidence, migration cost, risks, rollback and decision.

## Prisma versus Drizzle — open

Prisma commonly offers a declarative schema and high-level API that can be approachable; Drizzle stays closer to SQL and can be clearer for teams comfortable with SQL. Foodmart already uses Prisma, so existing familiarity, schema and migration history matter. Compare equivalent real menu, order and settlement reads/writes and transactions, their clarity, migrations, generated SQL, testability and error diagnosis. Include targeted SQL as an option. Choose after the comparison; no migration has been approved by this note.

## Node versus Rust — experiment agreed

Benchmark equivalent behavior for an identified bottleneck against the Node implementation, with the same data, database, hardware, concurrency and correctness checks. Record p50/p95/p99, throughput, CPU, memory, error rates and operational complexity. Preserve existing domain contracts, API behavior, security, transactions, error handling and edge cases. An improvement can justify a Rust component or a broader migration after careful parity evaluation.

## Infrastructure and payments — deferred

Keep local testing with PostgreSQL, Redis and a safely isolated payment simulator. Decide hosting and payment provider later. A simulator does not validate real gateway behavior; real sandbox verification remains necessary before accepting payments.

## Record template

Problem and evidence; options; equivalent tests and results; choice and rationale; migration and rollback; owner and review trigger.
