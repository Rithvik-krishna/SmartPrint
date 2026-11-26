-- Milestone A: Non-destructive migration
-- 1. Orders: publicToken, idempotencyKey, integer paise columns
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "public_token" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "idempotency_key" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "subtotal_paise" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "total_amount_paise" INTEGER NOT NULL DEFAULT 0;

-- Backfill >=128-bit unguessable public_token for any existing orders
UPDATE "orders"
SET "public_token" = md5(random()::text || clock_timestamp()::text || "id") || md5("id" || random()::text)
WHERE "public_token" IS NULL;

-- Backfill integer paise from existing rupee floats
UPDATE "orders"
SET "subtotal_paise" = ROUND("subtotal" * 100)::INTEGER,
    "total_amount_paise" = ROUND("total_amount" * 100)::INTEGER
WHERE "subtotal_paise" = 0 AND "subtotal" > 0;

ALTER TABLE "orders" ALTER COLUMN "public_token" SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "orders_public_token_key" ON "orders"("public_token");
CREATE UNIQUE INDEX IF NOT EXISTS "orders_shop_id_idempotency_key_key" ON "orders"("shop_id", "idempotency_key");

-- 2. Documents: price snapshot fields in paise
ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "unit_price_paise" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "total_price_paise" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "pricing_snapshot" JSONB;

UPDATE "documents"
SET "total_price_paise" = ROUND("estimated_price" * 100)::INTEGER
WHERE "total_price_paise" = 0 AND "estimated_price" > 0;

-- 3. PriceAdjustments: append-only table
CREATE TABLE IF NOT EXISTS "price_adjustments" (
  "id" TEXT NOT NULL,
  "order_id" TEXT NOT NULL,
  "amount_paise" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "adjusted_by" TEXT NOT NULL,
  "visible_to_customer" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "price_adjustments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "price_adjustments_order_id_created_at_idx" ON "price_adjustments"("order_id", "created_at");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'price_adjustments_order_id_fkey'
  ) THEN
    ALTER TABLE "price_adjustments"
      ADD CONSTRAINT "price_adjustments_order_id_fkey"
      FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'price_adjustments_adjusted_by_fkey'
  ) THEN
    ALTER TABLE "price_adjustments"
      ADD CONSTRAINT "price_adjustments_adjusted_by_fkey"
      FOREIGN KEY ("adjusted_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
