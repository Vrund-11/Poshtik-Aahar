-- Append-only evidence for payment attempts requiring operator review.
-- `dedupeKey` is set only for idempotent capture observations; NULL allows each
-- provider recheck and operator action to retain its own historical event.
CREATE TABLE "payment_review_events" (
  "id" TEXT NOT NULL,
  "receipt" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "paymentId" TEXT,
  "dedupeKey" TEXT,
  "providerOrderId" TEXT,
  "amountPaise" INTEGER,
  "actorId" TEXT,
  "reason" TEXT,
  "evidence" JSONB,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_review_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payment_review_events_dedupeKey_key"
  ON "payment_review_events"("dedupeKey");
CREATE INDEX "payment_review_events_receipt_createdAt_idx"
  ON "payment_review_events"("receipt", "createdAt");
CREATE INDEX "payment_review_events_restaurantId_createdAt_idx"
  ON "payment_review_events"("restaurantId", "createdAt");
CREATE INDEX "payment_review_events_orderId_createdAt_idx"
  ON "payment_review_events"("orderId", "createdAt");

ALTER TABLE "payment_review_events"
  ADD CONSTRAINT "payment_review_events_receipt_fkey"
  FOREIGN KEY ("receipt") REFERENCES "payment_attempts"("receipt")
  ON DELETE RESTRICT ON UPDATE CASCADE;
