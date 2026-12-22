# Historical takeaway payment and inventory reconciliation

Before the takeaway correction, a guest takeaway could be created with the schema's default `paymentStatus=CONFIRMED` even though no payment had been recorded. That path also did not enqueue an inventory deduction. A confirmed status by itself does not establish whether the guest paid; the absence of an inventory operation does not establish whether staff separately adjusted stock.

## Identify candidates

Run read-only queries against a separately restored production backup or a read replica. Restrict results to the affected deployment time window established from release history. Do not use the dates in these examples as a substitute for that window.

```sql
SELECT o.id, o."restaurantId", o."createdAt", o.status, o."paymentStatus",
       o."totalAmount", o."gatewayOrderId", p.id AS payment_id,
       p.status AS payment_record_status, p."confirmedAt",
       d.status AS deduction_status, v.status AS reversal_status
FROM "Order" o
LEFT JOIN "Payment" p ON p."orderId" = o.id
LEFT JOIN inventory_operations d ON d."orderId" = o.id AND d.operation = 'DEDUCT'
LEFT JOIN inventory_operations v ON v."orderId" = o.id AND v.operation = 'REVERSE'
WHERE o."restaurantId" = :restaurant_id
  AND o.type = 'TAKEAWAY'
  AND o.source = 'TAKEAWAY_ONLINE'
  AND o."gatewayOrderId" IS NULL
  AND o."createdAt" >= :affected_start
  AND o."createdAt" < :affected_end
ORDER BY o."restaurantId", o."createdAt";
```

Bind the restaurant ID and both timestamps using the database client. Identify order IDs and retain the report securely; it contains operational financial information. Review each restaurant separately. Orders in this result are candidates, not proof of an error. Inspect provider history, POS receipts, tender logs and restaurant records before determining whether each was paid, unpaid, cancelled or refunded. Confirm whether deductions or manual stock adjustments were already recorded using stock movements and physical stock counts.

## Resolution

Do not automatically mark candidate orders pending, confirmed, cancelled, refunded or delivered. Do not automatically backfill inventory deductions or reversals using current recipes: old recipes, substitutions and prior manual adjustments may differ. The application currently refuses rejection when either the order or payment record says confirmed; this deliberately fails closed until staff reconcile the conflicting record.

For each unresolved order, record the restaurant, order ID, original evidence reference, payment and inventory findings, reviewer, date, and approved corrective action. A correction requires a controlled, reviewed operation with a backup and a verified restore and audit trail; there is currently no dedicated automated correction endpoint for this legacy case. Use accountant-approved inventory and financial adjustment processes as appropriate. Verify resulting reports and stock against original records. If evidence is missing, keep the case unresolved.

After correcting a reviewed batch, rerun the read-only report and reconcile remaining cases, totals and adjustments. This runbook does not establish customer payment, authorize refunds, alter records, or replace a restaurant pilot.
