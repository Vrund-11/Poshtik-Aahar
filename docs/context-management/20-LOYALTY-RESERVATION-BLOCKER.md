# Cross-path loyalty reservation blocker

The isolated `backend/src/tests/loyalty-cross-path-wallet-api.ts` is a **known failing regression**, deliberately outside release CI until fixed. On a disposable local PostgreSQL database, a takeaway promised 80 points from a 100-point balance without reserving them. A table then spent 80 points; takeaway pickup spent another 80 and the wallet went negative. The exact disposable database was dropped. This is a release blocker, not a passing acceptance test.

An experimental reserve-only helper and additive reservation table now exist, with an isolated contention test. No production path uses them; consumption, release, coherent lock ordering, deactivation and gateway reconciliation are not implemented. They do not protect the flows described above.

A complete solution needs durable reservations linked to the specific order and reward owner, atomically created with the order's booked discount, with available balance computed across table, takeaway and prepaid. Lock customer and wallet and any reward-code owner in a consistent order shared by deactivation and all redemption paths. Manual codes may belong to a different person from the wallet owner. Enforce idempotent consume and release with database constraints and durable event identity.

Uncertain gateway creation or capture cannot safely release rewards just because time elapsed. A late capture must retain the booked monetary snapshot and enter an explicit reconciliation/compensation path. Only release on verified terminal failure or cancellation with appropriate transaction boundaries. Review existing discounted orders before backfill; do not infer an historical reservation or alter captured amounts without evidence.

Acceptance must include concurrent cross-path and cross-restaurant spending, reward-code races, cancellation, deactivation, process crashes, duplicate callbacks, failed ledger writes, uncertain and late capture, idempotent retries, and customer-visible recovery. Add the failing regression to CI only when it passes meaningfully.

Pricing configuration can change between evaluation and commit, including insertion of a new offer; a coherent snapshot or shared version fence for every relevant writer is needed. Anonymous phone-based guest upsert can update an existing customer's name and associate a session without proof; address this separately before release.
