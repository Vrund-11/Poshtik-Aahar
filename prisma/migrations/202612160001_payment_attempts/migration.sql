-- Additive. Existing orders retain their original provider references.
CREATE TABLE "payment_attempts" (
    "receipt" TEXT PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "merchantKeyHash" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'CREATING',
    "providerOrderId" TEXT,
    "reviewPaymentId" TEXT,
    "reason" TEXT,
    "lookups" INTEGER NOT NULL DEFAULT 0,
    "nextLookupAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payment_attempts_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "payment_attempts_orderId_key" ON "payment_attempts"("orderId");
CREATE UNIQUE INDEX "payment_attempts_providerOrderId_key" ON "payment_attempts"("providerOrderId");
CREATE INDEX "payment_attempts_state_nextLookupAt_idx" ON "payment_attempts"("state", "nextLookupAt");
