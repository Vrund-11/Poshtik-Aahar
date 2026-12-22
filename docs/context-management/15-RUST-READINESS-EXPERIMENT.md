# Exploratory Node and Rust readiness comparison

Run 51057924875 on commit 5ecaff115ca67fe2798a3d41ead97253df1c9488 passed Cargo tests, six response parity cases, and an isolated PostgreSQL 16 experiment. This evaluates only the onboarding readiness read model. Both services run on loopback with synthetic local fixtures; authentication and the rest of Foodmart are excluded. This is not a production endpoint or a comparison of order/payment behavior.

Four alternating rounds of 400 requests at concurrency 8 produced zero errors:

| Round | Node p50 / p95 / p99 (ms) | Rust p50 / p95 / p99 (ms) | Node / Rust requests per second |
| --- | --- | --- | --- |
| 0 | 9.72 / 25.66 / 71.33 | 10.48 / 18.89 / 75.88 | 643 / 662 |
| 1 | 5.80 / 11.48 / 14.89 | 9.35 / 18.49 / 22.32 | 1242 / 773 |
| 2 | 5.82 / 9.89 / 14.07 | 9.27 / 16.10 / 20.17 | 1301 / 835 |
| 3 | 6.23 / 14.37 / 18.30 | 8.72 / 16.11 / 18.65 | 1074 / 871 |

Measured process CPU was approximately 64–81% of one core for Node and 15–20% for Rust during these subsecond rounds. Process RSS was approximately 135–136 MiB for Node and 5.0–5.1 MiB for Rust. These measurements cover the small experiment processes, include different runtime and database driver/pool implementations, and exclude the database and load-generator resources. The Node server uses the tsx loader; the Rust server is a release build. Shared hosted-runner variation, short runs, process startup/JIT effects and database activity can materially affect results. Do not extrapolate the memory difference to the complete product.

The Rust prototype produced the same six checked JSON responses, not full authorization, transaction, concurrency, error or business-rule parity. The first round differs markedly from later ones. Repeat on controlled hardware with longer warmup, sustained runs and production-like Node packaging; profile a representative ordering bottleneck and compare equivalent end-to-end logic before choosing a runtime. No production migration is justified by this result.

Workflow: `.github/workflows/rust-readiness.yml`; source and reproduction: `experiments/rust-readiness/README.md`. GitHub Actions artifact `rust-readiness-benchmark` contains the raw report and Cargo lockfile.
