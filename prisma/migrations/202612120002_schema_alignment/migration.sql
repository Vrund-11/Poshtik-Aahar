-- CreateEnum
CREATE TYPE "DietaryType" AS ENUM ('VEG', 'NON_VEG', 'EGG');

-- AlterEnum
ALTER TYPE "DiscountType" ADD VALUE 'FREE_ITEM';

-- DropForeignKey
ALTER TABLE "Reservation" DROP CONSTRAINT "Reservation_customerId_fkey";

-- AlterTable
ALTER TABLE "Complaint" ADD COLUMN     "menuItemId" TEXT;

-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "avgRating" DECIMAL(3,2) NOT NULL DEFAULT 0,
ADD COLUMN     "dietaryType" "DietaryType" NOT NULL DEFAULT 'VEG',
ADD COLUMN     "ratingCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "appliedRewardCodeId" TEXT,
ADD COLUMN     "appliedRewardLabel" TEXT,
ADD COLUMN     "discountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN     "loyaltyPointsUsed" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN     "orderedByName" TEXT;

-- AlterTable
ALTER TABLE "Reservation" ADD COLUMN     "guestName" TEXT,
ADD COLUMN     "guestPhone" TEXT,
ALTER COLUMN "customerId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Restaurant" ADD COLUMN     "enabledModules" TEXT[] DEFAULT ARRAY['DINE_IN', 'TAKEAWAY', 'QUEUE', 'RESERVATIONS', 'LOYALTY', 'RATINGS']::TEXT[],
ADD COLUMN     "qrOrderingPaused" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "razorpayWebhookSecretEnc" TEXT,
ADD COLUMN     "rolePermissions" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "setupCompleted" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Staff" ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "permissionsOverride" JSONB;

-- AlterTable
ALTER TABLE "Table" ADD COLUMN     "shortCode" TEXT;

-- AlterTable
ALTER TABLE "TableSession" ADD COLUMN     "appliedRewardCodeId" TEXT,
ADD COLUMN     "appliedRewardLabel" TEXT,
ADD COLUMN     "loyaltyPointsUsed" DECIMAL(10,2) NOT NULL DEFAULT 0,
ALTER COLUMN "guestToken" SET DEFAULT gen_random_uuid()::text,
ALTER COLUMN "billToken" SET DEFAULT gen_random_uuid()::text;

-- AlterTable
ALTER TABLE "customer_restaurant_profiles" ADD COLUMN     "dishCounts" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "offers" ADD COLUMN     "rewardItemId" TEXT,
ADD COLUMN     "rewardLabel" TEXT;

-- CreateTable
CREATE TABLE "platform_configs" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "platformName" TEXT NOT NULL DEFAULT 'PostiKK Aaharr',
    "supportEmail" TEXT NOT NULL DEFAULT 'support@postikkaaharr.in',
    "maintenanceMode" BOOLEAN NOT NULL DEFAULT false,
    "plans" JSONB NOT NULL DEFAULT '[]',
    "defaultLimits" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dish_reward_rules" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "requiredCount" INTEGER NOT NULL DEFAULT 4,
    "rewardType" TEXT NOT NULL DEFAULT 'FREE_ITEM',
    "rewardItemId" TEXT,
    "rewardValue" DECIMAL(10,2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dish_reward_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reward_codes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "rewardType" TEXT NOT NULL,
    "rewardValue" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "rewardItemId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3),
    "redeemedOrderId" TEXT,
    "redeemedSessionId" TEXT,
    "redeemedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reward_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dish_ratings" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "sessionId" TEXT,
    "customerId" TEXT,
    "rating" INTEGER NOT NULL,
    "tag" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dish_ratings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "dish_reward_rules_restaurantId_menuItemId_key" ON "dish_reward_rules"("restaurantId", "menuItemId");

-- CreateIndex
CREATE UNIQUE INDEX "reward_codes_code_key" ON "reward_codes"("code");

-- CreateIndex
CREATE INDEX "reward_codes_restaurantId_customerId_status_idx" ON "reward_codes"("restaurantId", "customerId", "status");

-- CreateIndex
CREATE INDEX "dish_ratings_restaurantId_menuItemId_idx" ON "dish_ratings"("restaurantId", "menuItemId");

-- CreateIndex
CREATE UNIQUE INDEX "dish_ratings_orderId_menuItemId_key" ON "dish_ratings"("orderId", "menuItemId");

-- CreateIndex
CREATE UNIQUE INDEX "Table_shortCode_key" ON "Table"("shortCode");

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Complaint" ADD CONSTRAINT "Complaint_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dish_reward_rules" ADD CONSTRAINT "dish_reward_rules_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_codes" ADD CONSTRAINT "reward_codes_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_codes" ADD CONSTRAINT "reward_codes_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dish_ratings" ADD CONSTRAINT "dish_ratings_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dish_ratings" ADD CONSTRAINT "dish_ratings_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
