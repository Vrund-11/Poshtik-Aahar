-- Preserve each refund request and its provider evidence without changing the original order.
CREATE TABLE "payment_refunds" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "amountPaise" INTEGER NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "requestBody" TEXT NOT NULL,
  "providerRefundId" TEXT,
  "state" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "errorCode" TEXT,
  "processedAt" TIMESTAMPTZ(3),
  "leaseUntil" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "payment_refunds_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payment_refund_events" (
  "id" TEXT NOT NULL,
  "refundId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "providerRefundId" TEXT,
  "providerStatus" TEXT,
  "actorId" TEXT,
  "reason" TEXT,
  "evidence" JSONB,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_refund_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payment_refunds_idempotencyKey_key" ON "payment_refunds"("idempotencyKey");
CREATE UNIQUE INDEX "payment_refunds_providerRefundId_key" ON "payment_refunds"("providerRefundId");
CREATE INDEX "payment_refunds_restaurantId_state_createdAt_idx" ON "payment_refunds"("restaurantId", "state", "createdAt");
CREATE INDEX "payment_refunds_orderId_state_idx" ON "payment_refunds"("orderId", "state");
CREATE INDEX "payment_refunds_paymentId_state_idx" ON "payment_refunds"("paymentId", "state");
CREATE INDEX "payment_refund_events_refundId_createdAt_idx" ON "payment_refund_events"("refundId", "createdAt");

ALTER TABLE "payment_refunds"
  ADD CONSTRAINT "payment_refunds_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_refund_events"
  ADD CONSTRAINT "payment_refund_events_refundId_fkey"
  FOREIGN KEY ("refundId") REFERENCES "payment_refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
