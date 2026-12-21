# Refunds and payment reconciliation

## Current capability

Foodmart has no automated food-order refund endpoint, provider refund call, refund state, or refund ledger. Diner food payments go directly to the restaurant's own payment account. Staff must contact that restaurant for cancellation or refund requests and the restaurant must process any approved refund through its payment provider or accounting process. Foodmart must not claim it has initiated a refund based on a local status change.

SaaS subscription refunds are also not automated by the current backend. Support policy language describing review or handling is not evidence of a refund API or provider operation.

## Reconciliation requirement

For every paid order, compare provider payment/capture IDs and captured amount with the Foodmart order, payment, invoice and settlement. Record any refund in provider records and reconcile its amount and provider refund ID against the original payment. Do not silently change an order from paid to failed or cancelled after a capture. Late captures, partial refunds and duplicate webhook deliveries require explicit exception handling and an auditable outcome.

## Future implementation gate

Before enabling automated refunds, define and test:

- Which restaurant roles may request and approve a refund, including tenant scoping and audit identity.
- Full and partial refunds, repeated attempts, cumulative refund cap, provider idempotency and timeout reconciliation.
- Whether and how refunds affect stock, loyalty points/reward codes, invoices, GST, reports and settlement. These are separate business events and must not be guessed.
- Durable refund records linked to the original payment and provider refund ID, with pending, succeeded, failed and unknown states.
- Signed webhook and provider lookup behavior, retries and manual exception review.
- Customer confirmation and refund timing wording, reviewed against actual provider behavior.

Do not expose a refund action until the provider operation, durable ledger, reconciliation, authorization and regression suite are complete.
