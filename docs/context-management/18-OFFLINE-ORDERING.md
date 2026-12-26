# Offline order and settlement ordering

Offline counter orders and settlements are stored in this browser profile. Dine-in order capture writes the local session and pending order in one IndexedDB transaction. Queue writes, retry/dismiss actions and replay use the same browser-wide Web Lock. The server remains authoritative for order acceptance and settlement.

A settlement stays queued if a possibly related table order is pending, rejected, missing a confirmed replay, or cannot be linked safely. Matching uses local session, server session and table identifiers; known unrelated tables can progress. A failed table order cannot be dismissed as manually handled because that would erase the ordering evidence. Staff must retry it or seek assistance to reconcile it. Old local session records without an explicit per-order sync confirmation intentionally remain blocked for review.

If this browser does not support Web Locks, staff can still save offline work but settlement replay is disabled. Keep the same browser profile and contact support. If IndexedDB cannot save an order or bill, the UI must report failure; a dine-in order save rolls back both the pending row and local session record.

The lock applies only to tabs sharing this browser profile on this device. It cannot coordinate another browser profile, another device, or direct online writes. Staff must reconcile queued work before settling a table elsewhere. Clearing site data or losing the device can remove unsynced work; browser storage is not an off-device backup.

## Verification and limits

`tests/e2e/offline-settlement-ordering.spec.ts` uses mocked APIs and real browser IndexedDB to check transient and permanent order failures, unrelated table progress, same-key retry, two-tab synchronization, unknown linkage and older unconfirmed sessions. `tests/e2e/offline-storage-safety.spec.ts` checks an IndexedDB write failure rolls back the local session and order, and that missing Web Locks leaves a bill queued with a warning. These tests do not establish real-device, multi-profile, multi-device, printer or full backend recovery behavior. A complete restaurant shift and device pilot remain release gates.
