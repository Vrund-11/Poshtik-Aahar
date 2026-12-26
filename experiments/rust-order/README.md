# Rust order transaction: characterization before prototype

This folder contains a guarded executable characterization of the **existing Node/Prisma QR order repository transaction**. It is a contract baseline, not a Rust implementation or a complete order API benchmark. No production path has been replaced.

The same-table HTTP/KDS experiment observed PostgreSQL table/session lock waits and duplicate round numbers, then fixed round allocation under that lock. Contention is a database serialization issue in that synthetic workload; it does not demonstrate that changing language would remove the wait. The lock protects settlement, table reset and concurrent order allocation and must not be removed just to improve benchmark numbers.

The test `contract.test.ts` creates synthetic fixtures and invokes `OrderRepository.createOrderTransaction`. It verifies eight concurrent orders on one session obtain unique consecutive rounds and KOT numbers; ordered item/totals survive; every order atomically enqueues a recipe-snapshot deduction; stock is unchanged before a worker applies it; a duplicate request key and invalid menu foreign key both roll back the KOT sequence and writes; cancelled rounds are not reused; and a closed session cannot accept another order.

It intentionally does **not** establish parity for guest authorization, tenant validation at the service layer, price and modifier validation, taxes, offers, request replay, concurrent settlement and reset, inventory worker recovery/reversal, counter/prepaid/takeaway variants, or SSE delivery. These remain necessary before a Rust candidate can be called equivalent. A single test cannot guarantee correctness.

## Safe local run

Use a new disposable database. From Windows CMD in the Foodmart root:

```bat
createdb -h 127.0.0.1 -U postgres foodmart_rust_order_contract_local
set "DATABASE_URL=postgresql://postgres@127.0.0.1:5432/foodmart_rust_order_contract_local"
node_modules\.bin\prisma.cmd migrate deploy --schema=prisma/schema.prisma
set "NODE_ENV=test"
set "ALLOW_RUST_ORDER_CONTRACT=true"
node_modules\.bin\tsx.cmd --test experiments/rust-order/contract.test.ts
dropdb -h 127.0.0.1 -U postgres foodmart_rust_order_contract_local
```

The test checks the host, exact database name, environment and explicit opt-in. Its fixtures are removed by dropping that disposable database, including after a test failure. It intentionally tests duplicate-key and foreign-key failures, which Prisma logs as errors even on a passing run. On 2026-12-22 it passed 1/1 after eight migrations on local PostgreSQL; the database was dropped.

## Next step

Before implementing a Rust transaction candidate, define equivalent HTTP/service boundaries and test all remaining behavior above with the same synthetic dataset. Measure same-table and separate-table workloads with query/lock wait, process and database resources. Only compare Rust and Node with the same semantics, database, hardware, warmup, concurrency and failure tests. Do not deploy an experimental adapter or infer a whole-product runtime decision from this characterization.
