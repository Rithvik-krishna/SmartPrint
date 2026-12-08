-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('INACTIVE', 'PENDING', 'ACTIVE', 'PAST_DUE', 'CANCELLED');

-- AlterTable
ALTER TABLE "shops"
ADD COLUMN "subscription_status" "SubscriptionStatus" NOT NULL DEFAULT 'INACTIVE',
ADD COLUMN "razorpay_subscription_id" TEXT,
ADD COLUMN "razorpay_customer_id" TEXT,
ADD COLUMN "subscription_period_end" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "shops_razorpay_subscription_id_key" ON "shops"("razorpay_subscription_id");
