-- B-core part 1: hold_reason on orders
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "hold_reason" TEXT;
