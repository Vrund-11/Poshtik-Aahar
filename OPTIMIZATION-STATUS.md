# Foodmart optimization and release status

Snapshot: reviewed candidate commit `a39a5e0` on `codex/v2-release-hardening`; GitHub `main` was `93eec72` when checked. The candidate was 42 commits ahead and not behind main. This page is a dated evidence map, not a guarantee of zero bugs or permanent performance. Recheck the current commit and CI after further changes.

## Where the code is

| Location | Meaning |
| --- | --- |
| `main` | GitHub default branch. It does **not** include the current candidate work. |
| `codex/v2-release-hardening` | Active candidate with current changes and this status map. |

The repository is public. Old local branches include work not reachable from the candidate; do not delete them without reviewing their contents. A clean Git working tree means there are no uncommitted changes; it does not mean the application is release-ready.

## Evidence by area

| Area | Current evidence | What it means |
| --- | --- | --- |
| Onboarding readiness | A historical local comparison reduced six database statements to one; the recorded 20-sample p50 was 285.2 → 138.8 ms and p95 308 → 159.8 ms. | Promising for that local read model. Repeat on a controlled, representative environment; this does not establish production latency. See [handoff](docs/context-management/00-ACTIVE-HANDOFF.md). |
| Concurrent orders | Round allocation was corrected under the existing lock and targeted concurrency checks passed. [Contention profiling](docs/context-management/18-TABLE-CONTENTION-PROFILE.md) observed waits on session and restaurant sequence locks. | Correctness improved for the tested cases. It is not a demonstrated speedup or production capacity limit. |
| Prisma / Drizzle | A narrow local order-guard comparison passed its limited checks; details and constraints are in [ORM comparison](docs/context-management/14-ORM-COMPARISON.md). | Keep Prisma provisionally for the existing schema and transactions. The sample does not justify a migration or prove an ORM winner. |
| Rust / Node | The [Rust order prototype](docs/context-management/19-RUST-ORDER-EXPERIMENT.md) passed limited fixed-fixture checks and ran faster in short tests. | Node shared a process with the load generator; the Rust candidate omits important business logic. This is not equivalent full-product performance evidence. |
| CI and UX | On `a39a5e0`, [product CI](https://github.com/Vrund-11/Poshtik-Aahar/actions/runs/52228059774) passed build/unit, PostgreSQL regressions, backup/restore and browser checks; the two Rust experiment workflows also passed. | These are useful regression checks, not proof of release readiness. The counter-takeaway/table wallet regression now runs in CI; prepaid and broader reservation races remain open. |
| Marketing | The candidate has a refreshed homepage and README screenshot, with desktop/mobile homepage browser checks. | Marketing and legal terms still need review before publication; no deployment is implied. |

No area is certified “perfectly optimized.” No representative sustained end-to-end order/payment performance baseline with database and application CPU, memory, tail latency, throughput and errors has been established.

## Not ready for release

1. **Rewards and payments:** the [counter takeaway/table wallet test](backend/src/tests/loyalty-cross-path-wallet-api.ts) now passes with a pickup-time check; new prepaid reward redemption is temporarily disabled; legacy discounted captures enter review. Reservation infrastructure is experimental and unwired. Consumption, release, legacy orders and uncertain or late captures require safe reconciliation. See [reservation blocker](docs/context-management/20-LOYALTY-RESERVATION-BLOCKER.md).
2. **Customer identity:** QR/table guest contact is partially hardened; takeaway, prepaid, reservations, POS and historical linked sessions need review before treating phone as account identity.
3. **Pricing and streaming:** settings can change between pricing and settlement. Customer stream checks reduce exposure but an in-flight event can race deactivation.
4. **Operational verification:** representative load, real devices and restaurant pilot, deployment security, monitoring, off-host backup and restore, and legal/refund-policy review remain open.
5. **Deferred providers:** real Razorpay test-account verification and hosting selection, including Oracle if chosen, have not been completed.

Use the [release ledger](docs/context-management/13-RELEASE-READINESS.md) and [active handoff](docs/context-management/00-ACTIVE-HANDOFF.md) for detailed history. Historical entries describe the state at their date and may be superseded by newer ones.
