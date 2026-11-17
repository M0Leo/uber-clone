-- Remove the city/service-area concept. Dispatch is now a global 3 km search
-- around the pickup, using Postgres for driver state and Redis only for GEO.

ALTER TABLE "Driver" DROP CONSTRAINT IF EXISTS "Driver_cityId_fkey";
ALTER TABLE "Ride" DROP CONSTRAINT IF EXISTS "Ride_cityId_fkey";

DROP INDEX IF EXISTS "Driver_status_cityId_idx";
DROP INDEX IF EXISTS "Ride_cityId_status_idx";

ALTER TABLE "Driver" DROP COLUMN IF EXISTS "cityId";
ALTER TABLE "Ride" DROP COLUMN IF EXISTS "cityId";

DROP TABLE IF EXISTS "City";

ALTER TABLE "Driver" ADD COLUMN "lastHeartbeatAt" TIMESTAMP(3);

UPDATE "Driver"
SET "lastHeartbeatAt" = COALESCE("lastLocationUpdate", CURRENT_TIMESTAMP)
WHERE "status" <> 'OFFLINE';

CREATE INDEX "Driver_status_lastHeartbeatAt_idx"
  ON "Driver"("status", "lastHeartbeatAt");
