-- Stripe Connect: store each driver's connected account and payout readiness.
-- No values are backfilled; readiness is synced from Stripe when it reports it.

ALTER TABLE "Driver" ADD COLUMN IF NOT EXISTS "stripeAccountId" TEXT;
ALTER TABLE "Driver" ADD COLUMN IF NOT EXISTS "chargesEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Driver" ADD COLUMN IF NOT EXISTS "payoutsEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Driver" ADD COLUMN IF NOT EXISTS "detailsSubmitted" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS "Driver_stripeAccountId_key" ON "Driver"("stripeAccountId");

ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "stripeTransferId" TEXT;
