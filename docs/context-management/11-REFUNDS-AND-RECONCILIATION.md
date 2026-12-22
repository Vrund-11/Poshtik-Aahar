# Refunds and payment reconciliation

## Current capability

Foodmart has a test-gated, owner-only food-order refund workflow. `ENABLE_TEST_REFUNDS` defaults to false; submission requires a restaurant `rzp_test_` merchant key. The owner can request a partial or full refund against a provider-confirmed capture, read the tenant-scoped ledger, and retry reconciliation. A durable request with the exact provider body and idempotency key is saved before the Razorpay POST. Unknown and pending outcomes reserve the refundable balance; a timeout is never presented as processed. The provider refund ID, state transitions and signed restaurant webhook outcomes are recorded as audit events. Diner payments still go directly to the restaurant's own Razorpay account.

This implementation is verified with a synthetic provider and isolated PostgreSQL tests. It has not been verified with a real Razorpay test account. Leave the flag off until that test passes. The owner refund screen supports test requests, the recent ledger and same-request retry after an uncertain response. Staff must compare the provider account before creating a request, including across devices. Customer notification is not implemented. Owner analytics and Z-report show gross sales, processed refunds and net sales separately; the Excel workbook includes a processed refund ledger. Refunds do not silently rewrite the original order, payment, stock, loyalty, invoice or GST. A late capture without a recognized sale appears as an exception refund in reporting.

SaaS subscription refunds are also not automated by the current backend. Support policy language describing review or handling is not evidence of a refund API or provider operation.

## Reconciliation requirement

For every paid order, compare provider payment/capture IDs and captured amount with the Foodmart order, payment, invoice and settlement. Record any refund in provider records and reconcile its amount and provider refund ID against the original payment. Do not silently change an order from paid to failed or cancelled after a capture. Late captures, partial refunds and duplicate webhook deliveries require explicit exception handling and an auditable outcome.

## Activation and remaining work

- Run real Razorpay **test** key checks for partial and full refunds, duplicate requests, timeout retry, provider `409` in-flight response, `refund.created`, `refund.processed` and `refund.failed` webhooks, and receipt lookup. Synthetic transport cannot establish exact provider behavior.
- The owner screen can check the provider capture and display an estimated remaining balance accounting for pending local reservations. The estimate is not a reservation; submission validates again. Add customer confirmation and refund timing text after the real provider test.
- Reconcile any terminal-state conflict event or prolonged UNKNOWN state manually against the provider; never infer success from a local timeout. A definite provider rejection currently remains UNKNOWN conservatively until reconciliation.
- Decide the business policy for loyalty reversal, stock, invoice/credit-note and GST adjustment with an accountant and a pilot restaurant. The current refund does not mutate these records.
- Complete full-shift acceptance, off-host recovery, security and performance gates in `13-RELEASE-READINESS.md` before production activation.
