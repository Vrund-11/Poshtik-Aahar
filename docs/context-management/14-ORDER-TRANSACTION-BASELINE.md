# Local order transaction baseline

Recorded 2026-12-22 against commit `8abffcc101bdd3d2778c50582713a2210ed4589b` on Windows x64, AMD Ryzen 7 5800HS, Node.js 24.18.0 and PostgreSQL 18.6 on localhost. This is an exploratory local measurement, not a production SLO or Node/Rust comparison.

## Workload and result

The script calls the existing `OrderRepository.createOrderTransaction` with one restaurant, one menu item at quantity three, a recorded cash payment, and an empty recipe. Each concurrency level uses a different freshly created restaurant, ten sequential warm-up orders, and 200 measured orders at constant closed-loop concurrency. The transaction persists the order, item, payment, invoice/KOT sequence and durable inventory operation. Percentiles include client-side waiting and transaction execution. Each level is a single run.

| Concurrent requests | p50 ms | p95 ms | p99 ms | Completed/sec | Errors |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 5.66 | 6.92 | 7.53 | 172.10 | 0 |
| 5 | 21.24 | 71.44 | 130.00 | 172.07 | 0 |
| 10 | 55.99 | 131.15 | 190.83 | 154.66 | 0 |

For the measured interval at concurrency 1/5/10 respectively, Node-reported user CPU was 750/875/859 ms, system CPU 156/141/234 ms, and end-of-interval RSS 105.64/122.39/128.69 MiB. These figures exclude PostgreSQL's process resources. Verify the resulting order count, distinct KOTs, item quantity, captured cash amount, and one inventory operation per order; the script fails if these checks or any request fails.

The higher latency at concurrency is a signal for profiling, not proof of a specific bottleneck. The transaction updates the restaurant sequence and does other database work; isolate and measure lock waiting, query timings and application costs before attributing it. This bypasses HTTP, auth, menu pricing, provider calls, real inventory recipes, KDS/SSE, remote-network latency, and cross-restaurant traffic. It uses a small fixture and 200 observations per level; repeat with larger representative data, multiple independent runs and a production-like system before drawing capacity or stack conclusions.

## Reproduce on Windows

Use an empty local PostgreSQL instance and a newly created disposable database. The script refuses any database host or name other than `127.0.0.1/foodmart_order_benchmark_local`, requires `NODE_ENV=test` and `ALLOW_ORDER_BENCHMARK=true`, and creates fixture records. Never point it at shared or production data.

```cmd
createdb -h 127.0.0.1 -U postgres foodmart_order_benchmark_local
set "DATABASE_URL=postgresql://postgres@127.0.0.1:5432/foodmart_order_benchmark_local"
node_modules\.bin\prisma.cmd migrate deploy --schema=prisma/schema.prisma
set "NODE_ENV=test"
set "ALLOW_ORDER_BENCHMARK=true"
node_modules\.bin\tsx.cmd scripts/benchmark-order-transaction.ts
dropdb -h 127.0.0.1 -U postgres foodmart_order_benchmark_local
```

The eight migrations applied before this run; the disposable database was dropped afterwards. The script itself does not drop the database. Use the actual local connection credentials if your disposable instance requires them; do not paste secrets into logs or chat.
