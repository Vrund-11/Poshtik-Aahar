CREATE TABLE "reward_reservations" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "customerId" TEXT,
  "rewardCodeId" TEXT,
  "points" DECIMAL(10,2) NOT NULL DEFAULT 0,
  "state" TEXT NOT NULL DEFAULT 'HELD',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "reward_reservations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "reward_reservations_points_nonnegative" CHECK ("points" >= 0),
  CONSTRAINT "reward_reservations_nonempty" CHECK ("points" > 0 OR "rewardCodeId" IS NOT NULL),
  CONSTRAINT "reward_reservations_points_owner" CHECK ("points" = 0 OR "customerId" IS NOT NULL),
  CONSTRAINT "reward_reservations_state_valid" CHECK ("state" IN ('HELD', 'CONSUMED', 'RELEASED')),
  CONSTRAINT "reward_reservations_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "reward_reservations_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "reward_reservations_rewardCodeId_fkey" FOREIGN KEY ("rewardCodeId") REFERENCES "reward_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "reward_reservations_orderId_key" ON "reward_reservations"("orderId");
CREATE INDEX "reward_reservations_customerId_state_idx" ON "reward_reservations"("customerId", "state");
CREATE UNIQUE INDEX "reward_reservations_active_code_key" ON "reward_reservations"("rewardCodeId") WHERE "state" = 'HELD' AND "rewardCodeId" IS NOT NULL;
