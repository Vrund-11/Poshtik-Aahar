-- Keep the original service charge and round-off for prepaid orders.
-- NULL marks historical orders requiring explicit reconciliation before auto-settlement.
ALTER TABLE "Order"
  ADD COLUMN "serviceCharge" DECIMAL(10,2),
  ADD COLUMN "roundOff" DECIMAL(10,2);
