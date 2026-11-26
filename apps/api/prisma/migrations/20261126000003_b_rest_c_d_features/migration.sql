-- Non-destructive migration for B-core-2, B-rest, Milestone C, and Milestone D
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PaymentEntryType') THEN
    CREATE TYPE "PaymentEntryType" AS ENUM ('PAYMENT', 'VOID', 'REFUND');
  END IF;
END $$;

ALTER TABLE "shops" ADD COLUMN IF NOT EXISTS "upi_id" TEXT;
ALTER TABLE "shops" ADD COLUMN IF NOT EXISTS "customer_upi_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "shops" ADD COLUMN IF NOT EXISTS "is_open" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "shops" ADD COLUMN IF NOT EXISTS "is_paused" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "shops" ADD COLUMN IF NOT EXISTS "pause_message" TEXT;
ALTER TABLE "shops" ADD COLUMN IF NOT EXISTS "seconds_per_page" INTEGER NOT NULL DEFAULT 6;
ALTER TABLE "shops" ADD COLUMN IF NOT EXISTS "addons_config" JSONB;

ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "customer_phone" TEXT;
ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "sort_order" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "entry_type" "PaymentEntryType" NOT NULL DEFAULT 'PAYMENT';
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "related_payment_id" TEXT;

CREATE TABLE IF NOT EXISTS "order_manual_items" (
  "id" TEXT NOT NULL,
  "order_id" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "unit_price_paise" INTEGER NOT NULL,
  "total_price_paise" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_manual_items_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'order_manual_items_order_id_fkey'
  ) THEN
    ALTER TABLE "order_manual_items"
      ADD CONSTRAINT "order_manual_items_order_id_fkey"
      FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
