CREATE TABLE "PrepaidReconciliation" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "servicePaise" INTEGER NOT NULL,
  "roundOffPaise" INTEGER NOT NULL,
  "evidenceReference" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PrepaidReconciliation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PrepaidReconciliation_orderId_key" ON "PrepaidReconciliation"("orderId");
CREATE INDEX "PrepaidReconciliation_restaurantId_createdAt_idx" ON "PrepaidReconciliation"("restaurantId", "createdAt");
