# Same-table and multi-table order contention

## Experiment

Two local runs on 2026-12-22 used Node v24.18.0, PostgreSQL 18.6 on Windows x86-64, an AMD Ryzen 7 5800HS, and the Foodmart QR order HTTP handler at commit `5c348a4e56fe6e912edbb43c36751d78bcff1d94` with freshly migrated disposable databases. Each run created one restaurant, ten tables and sessions, and one menu item without a recipe. It compared ten concurrent requests to one table with requests distributed over ten tables. Each scenario had 20 serial warmups then 120 timed requests; three rounds alternated scenario order. There was no SSE listener or inventory worker; HTTP client, server and load generator shared the Node process.

The script checks zero request failures, unique order and KOT IDs, distinct per-session round numbers within each timed round, item subtotals and one inventory enqueue per order. Both runs passed all checks and both disposable databases were dropped.

## Results

The second run added approximate PostgreSQL lock-wait classification. HTTP latency and throughput were:

| Round | Same table p50 / p95 / p99 (ms) | Same table req/s | Ten tables p50 / p95 / p99 (ms) | Ten tables req/s |
| --- | --- | ---: | --- | ---: |
| 0 | 79.16 / 131.79 / 182.65 | 117.47 | 50.94 / 111.23 / 147.47 | 168.84 |
| 1 | 66.93 / 79.16 / 81.34 | 144.33 | 39.43 / 112.44 / 150.87 | 175.86 |
| 2 | 66.50 / 95.33 / 121.37 | 139.29 | 49.46 / 102.16 / 153.22 | 175.54 |

Every roughly 5 ms the sampler counted active backend lock waits. Same-table rounds recorded 679–801 tuple waits and 132–154 transaction-ID waits while the active query contained `FOR UPDATE`. Ten-table rounds recorded 520–547 total tuple/transaction-ID wait observations while the active query contained an update of `Restaurant`, and 107–130 such observations for `FOR UPDATE` queries. Samples are counts, not wait durations; query classification is approximate. The shared restaurant row update increments the KOT sequence and must remain correct under concurrency.

The first run, without query classification, observed 120–158 requests/s for the same-table rounds and 179–184 requests/s for ten-table rounds; p95 varied and did not have a consistent same-versus-multi ordering. These two short experiments suggest session contention and a shared restaurant-sequence contention point, not their exact cost or an established capacity. The database grew throughout each run; the same-table session accrued more orders than each multi-table session. Host exclusivity was not established and the sampler itself adds overhead. Node CPU and RSS include the same-process load generator and exclude PostgreSQL. No physical network, production middleware, recipe work, authentication of staff or slow clients were measured.

## Decision and next check

Retain all existing locks and numbering guarantees. Moving the recipe lookup relative to the restaurant sequence update changes which concurrent recipe edit can be observed; no production change was made. Before altering transaction boundaries, add a concurrency contract for recipe edits and order snapshots, measure lock durations and database CPU under a realistic multi-table workload, then compare before and after with identical fixtures and correctness tests.

## Reproduce

Create a fresh local PostgreSQL database named exactly `foodmart_table_contention_bench` on `127.0.0.1`. Set `DATABASE_URL` to it and use the repository Prisma 5 executable to deploy migrations. Set `NODE_ENV=test`, `USE_MEMORY_CACHE=true`, and `ALLOW_TABLE_CONTENTION_BENCHMARK=true`; run `node_modules/.bin/tsx scripts/benchmark-table-contention.ts`. The script rejects other hosts/names and does not remove fixtures. Drop that exact disposable database after the run, including after failure. Never point it at shared or production data.
