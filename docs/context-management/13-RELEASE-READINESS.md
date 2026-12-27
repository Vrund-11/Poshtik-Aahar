# Release readiness ledger

Updated 2026-12-21 for draft PR #2 on `codex/v2-release-hardening`. The previously staged V2 work and the later hardening were saved as separate commits; the branch includes current `main`.

## Verified locally

- Root unit suite: 37/37 passing.
- Database/shared/backend/web builds: passing; web emits 63 routes.
- Isolated PostgreSQL regressions: inventory retry and three-worker stale-claim recovery; owner settled revenue; QR/counter/payment table reset races; durable payment attempt create/recovery; pending order gate; takeaway manager/privacy gate; prepaid table balance; SaaS test-mode capture gate. Each test created its own disposable database, which was removed.
- Original V3 baseline with representative restaurant, menu, table, order and confirmed payment data upgraded through four migrations. Data survived; Prisma schema diff was zero.
- A custom PostgreSQL archive restored into a second disposable database with data and migration history intact. See `12-DATABASE-RECOVERY-DRILL.md`.
- Clean Linux Docker `npm ci` installed both Linux native esbuild and Next SWC packages after lock repair. CI YAML parses with Prettier. Production dependency audit has 0 high/critical and 4 moderate findings.
- Isolated PostgreSQL API checks now cover active owner/manager tenant isolation for the payment review queue and counter takeaway paid pickup appearing in completed orders (1/1 each; disposable databases removed).
- Focused Playwright browser checks pass 3/3 for bill load failure, UPI link removal after payment notification, and takeaway due/cancelled labels. These use mocked API responses and a local Next development server; they are not a full shift test.
- GitHub Actions run `50802901713` passed all three jobs (`verify`, `postgres-regressions`, `browser-ux`) on prepaid snapshot head `05aa353`.
- Prepaid checkout now stores immutable service charge and round-off values. The isolated PostgreSQL regression passed after tax and service settings changed post-capture, and blocked a historical order with missing snapshots. Five migrations applied with zero Prisma schema drift; the disposable database was removed. Backend/web builds and 37/37 unit tests passed locally.
- Payment review now retains distinct late/conflicting capture observations and owner-initiated provider check evidence. Isolated PostgreSQL tests passed for tenant/role access, provider mismatch/failure, duplicate checks and duplicate/conflicting captures; three disposable databases were removed. Review checking never settles or refunds an order.
- Backup/restore scripts now use a portable checksum and reject missing/corrupt checksums and nonempty restore targets. The Linux disposable restore drill runs in CI with a PostgreSQL 16 client and server; verify its latest result on draft PR #2.
- Refund workflow candidate: additive ledger migration, owner-only tenant-scoped API, Razorpay test-key gate, cumulative cap, exact-body/idempotency retry, signed refund webhook and terminal-conflict audit. Synthetic-provider isolated PostgreSQL regression passed 1/1; migration diff zero. Refund-aware analytics and Z-report isolated regression passed 1/1, including late-capture exception and tenant boundaries. Backend/web builds (63 routes), 37/37 units, CI YAML formatting and `git diff --check` passed locally. This is not real Razorpay test-account certification.

## Open release gates

1. **PR review and final CI:** draft PR #2 is open and mergeable. All three GitHub CI jobs passed on restore-drill head `ce606d4`; recheck after refund commits. Review the full diff and keep the PR draft until the release gates below are closed.
2. **Payment operations:** the owner review queue retains distinct capture observations, audited provider checks and a verified full-refund outcome for an individual capture. New distinct captures reopen review; complete safe whole-order resolution and test with real Razorpay **test** credentials. Synthetic transport cannot prove provider behavior. Live keys and real money remain disabled.
3. **Refund handling:** the backend test-mode refund workflow and financial reporting are implemented, but `ENABLE_TEST_REFUNDS` remains off by default. Verify exact behavior with a real Razorpay test account, complete customer notification UX, and record the restaurant owner's credit-note decision and accountant-reviewed loyalty and GST policy before activation. The owner screen provides a provider-checked balance estimate and revalidates on submission. See `11-REFUNDS-AND-RECONCILIATION.md`.
4. **Production-like environment:** select hosting and storage when needed, configure secrets, HTTPS, Redis, job scheduling, monitoring and off-host backups. The Linux disposable restore drill is now in CI, but a timed off-host restore on the selected host remains required. Oracle remains deferred.
5. **End-to-end acceptance:** rehearse an entire restaurant shift with QR, POS, KDS, bill, split payment, cancellations, printer, offline recovery, admin onboarding and day-end reports on real devices and slow Wi-Fi. Run a restaurant pilot before a paid launch.
6. **Performance and security:** capture repeatable order/payment/reporting p95 latency, throughput, memory and error rates under representative load. Address dependency findings and any failures found in pilot. There is no valid V1 versus V2 latency comparison yet.
7. **Historical prepaid orders:** an owner-only, audited workflow can restore missing snapshots using exact amounts from original records, validated against the captured total. Identify any affected orders and verify their original evidence before restoring; current settings cannot establish historic charges.

8. **Historical guest takeaway records:** older unpaid orders may carry the former default CONFIRMED status and lack inventory operations. New guest orders use PENDING and enqueue inventory atomically. Review affected legacy records and reconcile from evidence before rejection; do not mass-update statuses or stock. See `17-LEGACY-TAKEAWAY-RECONCILIATION.md`.

9. **Offline coordination:** settlements wait for unresolved related orders within one browser profile. Other devices, browser profiles and direct online writes are not coordinated. Reconcile queued work before settling elsewhere; exercise multi-device operation before release. See `18-OFFLINE-ORDERING.md`.

10. **Loyalty and settlement correctness:** outstanding table-round completion is now atomic with close and tests cover wallet/code contention, deactivation, replay and rollback. Evaluation still precedes the transaction, so offer, tier and pricing settings may change before close. Takeaway and prepaid price rewards before capture or delivery and complete later outside this locking discipline; cross-path double spending, failed completion, disabled-config points and the 50% discount cap remain open. Define reservation, release and durable reconciliation across those flows, preserve captured snapshots, and test failure and concurrency before release.

12. **Guest identity:** anonymous phone-based guest upsert can update an existing customer name and link that profile to a session without identity proof. Correct this with explicit guest identity handling and test existing accounts before release.

11. **Stream authorization:** customer streams recheck active status before each event and heartbeat, fail closed on DB failure, and cap queued events. This reduces exposure, but an in-flight check/write can race deactivation and an idle stream closes only at a subsequent heartbeat. Measure database load and latency, test cross-worker behavior and reconnect/reconciliation after queue overflow, and define the required revocation guarantee.

## Release rule

Do not label Foodmart production ready or accept real payments while any payment, recovery, CI, security or pilot gate above is open. No single test suite can guarantee zero future bugs. The intended release criterion is passing checks with a rollback and recovery procedure that has been rehearsed.
