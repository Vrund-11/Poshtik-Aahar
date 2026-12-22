# Ordering, payment and kitchen flow inventory

This is a source map for optimization and parity work, not certification of every product flow. Inspect source at the target revision before changing behavior.

## Order entry

- QR dine-in uses `POST /orders` in `backend/src/modules/order/order.controller.ts` and `OrderService`. It checks guest/session access, server pricing and retries. Counter orders use authenticated `POST /orders/counter`. Takeaway uses `POST /takeaway`; prepaid creates a gateway intent through `payment.controller.ts`.
- Order creation and capture paths enqueue inventory operations inside their database transaction. A separate worker processes those durable operations; an HTTP response does not prove that the worker has finished.
- Restaurant and table events are published by `order.service.ts` or `payment.service.ts`. Kitchen receives restaurant events via SSE and uses polling for recovery. A repository transaction benchmark does not measure HTTP authorization, pricing, event transport or rendering.

## Kitchen, settlement and recovery

- Staff order status and void routes are in `order.controller.ts`; takeaway accept, reject, ready and paid routes are in `takeaway.controller.ts`. Pending gateway payments have transition guards.
- Session bill request, payment confirmation and close are in `table.controller.ts` and `table.service.ts`. Table settlement publishes payment and session events; loyalty handling is a separate effect.
- Prepaid capture and late/conflicting observations are handled in `payment.service.ts` and `payment-attempts.ts`. Refunds use a durable ledger with a test-only provider gate; UNKNOWN is not a successful refund.
- Restore scripts and CI rehearsal exercise a disposable local backup. An actual off-host restore and operational host remain separate gates.

## Parity requirements

Preserve tenant and role checks, guest proof, server pricing and snapshots, order/payment state transitions, idempotency and retries, inventory enqueue, settlement arithmetic, event behavior, loyalty, error responses and rollback under concurrent requests. Future Rust or Drizzle implementations require the same fixtures and failure cases. The onboarding prototype does not establish order parity.

## Coverage still needed

Map remaining staff, loyalty, reporting, offline sync, print and admin flows. Collect full HTTP order-to-kitchen event measurements under representative load; rehearse a whole shift and recovery in an isolated environment, then verify on actual devices before launch.
