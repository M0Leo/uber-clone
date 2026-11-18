-- Rider card setup: store only Stripe IDs and non-sensitive card display metadata.
-- No raw card data is stored in the application database.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "stripeCustomerId" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "stripePaymentMethodId" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "cardBrand" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "cardLast4" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "User_stripeCustomerId_key" ON "User"("stripeCustomerId");
