# Local HTTP order and KDS event baseline

On 2026-12-22, a single synthetic run used actual Foodmart QR `POST /orders` and one authenticated `GET /sse/restaurant/:id` client against a freshly migrated local disposable PostgreSQL database. Node v24.18.0 on Windows; database name exactly `foodmart_http_kds_benchmark_local`, eight migrations, removed after the run.

| Concurrent requests | Requests | HTTP p50 / p95 / p99 (ms) | Start to KDS event p50 / p95 / p99 (ms) | Requests/s |
| --- | ---: | --- | --- | ---: |
| 1 | 50 | 29.14 / 45.34 / 63.91 | 29.68 / 45.91 / 64.49 | 37.01 |
| 5 | 50 | 40.22 / 133.35 / 211.92 | 40.61 / 133.99 / 212.38 | 94.17 |
| 10 | 50 | 85.08 / 123.75 / 147.21 | 85.48 / 124.11 / 147.57 | 106.42 |

There were zero request errors; 150 distinct persisted orders, KOT numbers, inventory enqueues and matching KDS events were checked. The timing from request start to client receipt of SSE is not an independently isolated server event-publish delay.

This is a small single run without a dedicated warmup, using one restaurant, one table and one item without recipes; client, server and load generator shared one process on localhost. Redis and rate limiting were disabled in test mode. It excludes browser rendering, separate devices, network delays, realistic recipe workloads, production deployment, memory/CPU attribution and payment processing. Different sample sizes, rising database state, host contention and percentiles from 50 observations can materially change the results. This does not establish production capacity, an SLO, or a specific bottleneck.

## Repository stage timings

A second isolated run instrumented six repository calls in the same benchmark. At concurrency 1 / 5 / 10, the order transaction p50 was 7.19 / 33.33 / 65.47 ms and p95 was 15.27 / 83.35 / 94.37 ms. The session lookup p95 was 3.15 / 68.90 / 64.42 ms. HTTP p95 in that run was 32.48 / 129.73 / 142.28 ms, zero errors. This points to the transaction and session lookup as candidates for profiling under contention, but method wall time includes client scheduling, pool wait, SQL, row locks and runtime overhead. It does not isolate lock wait or prove the source. Sample percentiles are not additive. Instrumentation adds overhead; use PostgreSQL wait/query statistics and repeat controlled, warmed scenarios before changing locking or selecting Rust. No optimization is claimed.

## Lock observations and correctness fix

A further instrumented run sampled PostgreSQL client wait events approximately every 5 ms. At concurrency 5, the same-table `FOR UPDATE` query was observed waiting on transaction ID 78 times and tuple locks 145 times; at concurrency 10, 76 and 342 times respectively. Samples are observations, not durations, and the sampler itself adds load. This one-table stress case confirms lock contention in this workload. The existing lock protects settlement and table reset, so it was retained.

The run also found 32 duplicate round numbers among 150 simultaneous QR orders: the old implementation counted rounds before obtaining the session lock. The fix allocates the next round as max existing round plus one under that same lock, including cancelled rounds and prepaid drafts, and emits the persisted number in KDS events. A subsequent isolated run verified 150 distinct rounds and matching events, and a cancelled round followed by 151. A separate mixed QR/counter/prepaid concurrency regression verified rounds 1, 2, 3 and no reuse after cancellation. Both disposable databases were dropped. The fix removes an outside-transaction count query but adds a max query inside the lock; short, uncontrolled timing samples do not establish a performance improvement. Continue profiling separate-table versus same-table load before changing lock design.

To reproduce, create a fresh disposable database named `foodmart_http_kds_benchmark_local` on 127.0.0.1, set `DATABASE_URL` to it, deploy migrations using the repository Prisma executable, then set `NODE_ENV=test`, `ALLOW_HTTP_KDS_BENCHMARK=true` and `USE_MEMORY_CACHE=true`, and run `node_modules/.bin/tsx scripts/benchmark-http-kds.ts`. Drop that exact disposable database afterward. The script rejects different database names/hosts and requires explicit opt-in. If it fails, drop the disposable database manually.
