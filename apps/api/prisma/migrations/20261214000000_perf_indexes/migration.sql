-- Add performance indexes for queue queries, dashboard stats, and shop lookups
CREATE INDEX IF NOT EXISTS "shops_owner_id_idx" ON "shops"("owner_id");
CREATE INDEX IF NOT EXISTS "shop_staff_user_id_idx" ON "shop_staff"("user_id");
CREATE INDEX IF NOT EXISTS "orders_shop_id_created_at_idx" ON "orders"("shop_id", "created_at");
CREATE INDEX IF NOT EXISTS "orders_shop_id_payment_status_idx" ON "orders"("shop_id", "payment_status");
CREATE INDEX IF NOT EXISTS "documents_order_id_sort_order_idx" ON "documents"("order_id", "sort_order");
CREATE INDEX IF NOT EXISTS "payments_order_id_recorded_at_idx" ON "payments"("order_id", "recorded_at");
CREATE INDEX IF NOT EXISTS "payments_recorded_at_idx" ON "payments"("recorded_at");
