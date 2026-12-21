ALTER TABLE "stock_movements" ADD COLUMN "idempotencyKey" TEXT;
CREATE UNIQUE INDEX "stock_movements_idempotencyKey_key" ON "stock_movements"("idempotencyKey");
CREATE TABLE "inventory_operations" (
  "id" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "operation" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "inventory_operations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "inventory_operations_idempotencyKey_key" ON "inventory_operations"("idempotencyKey");
CREATE INDEX "inventory_operations_status_nextAttemptAt_idx" ON "inventory_operations"("status", "nextAttemptAt");
CREATE INDEX "inventory_operations_orderId_operation_idx" ON "inventory_operations"("orderId", "operation");
