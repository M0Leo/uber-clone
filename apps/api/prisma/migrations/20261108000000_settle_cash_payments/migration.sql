-- Cash is collected when the driver completes the trip. Settle existing cash
-- payments that were created before completion started recording that fact.
-- Stripe and failed payments are intentionally untouched.
UPDATE "Payment"
SET "status" = 'SUCCEEDED',
    "processedAt" = COALESCE("processedAt", "createdAt")
WHERE "method" = 'CASH'
  AND "status" = 'PENDING';
