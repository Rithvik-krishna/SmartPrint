-- A.2-3: Authoritative integer paise column on payments
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "amount_paise" INTEGER NOT NULL DEFAULT 0;

UPDATE "payments"
SET "amount_paise" = ROUND("amount" * 100)::INTEGER
WHERE "amount_paise" = 0 AND "amount" <> 0;
