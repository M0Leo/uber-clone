CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE "City" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "boundary" geography(MultiPolygon, 4326) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "City_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "City_slug_key" ON "City"("slug");
CREATE INDEX "City_boundary_gist" ON "City" USING GIST ("boundary");

INSERT INTO "City" ("id", "slug", "name", "boundary", "updatedAt")
VALUES
  (gen_random_uuid(), 'cairo', 'Cairo',
   ST_GeogFromText('MULTIPOLYGON(((30.70 30.30, 31.90 30.30, 31.90 30.70, 30.70 30.70, 30.70 30.30)))'),
   CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'alexandria', 'Alexandria',
   ST_GeogFromText('MULTIPOLYGON(((29.50 30.90, 30.20 30.90, 30.20 31.40, 29.50 31.40, 29.50 30.90)))'),
   CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;

CREATE TYPE "DriverStatus" AS ENUM ('OFFLINE', 'IDLE', 'BUSY');
ALTER TABLE "Driver"
  ADD COLUMN "status" "DriverStatus" NOT NULL DEFAULT 'OFFLINE',
  ADD COLUMN "cityId" UUID;
ALTER TABLE "Ride"
  ADD COLUMN "cityId" UUID,
  ADD COLUMN "dispatchExhaustedAt" TIMESTAMP(3);

ALTER TABLE "Driver"
  ADD CONSTRAINT "Driver_cityId_fkey"
  FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Ride"
  ADD CONSTRAINT "Ride_cityId_fkey"
  FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Driver_status_cityId_idx" ON "Driver"("status", "cityId");
CREATE INDEX "Ride_cityId_status_idx" ON "Ride"("cityId", "status");

UPDATE "Driver"
SET "status" = CASE
  WHEN "isOnline" AND "isAvailable" THEN 'IDLE'::"DriverStatus"
  WHEN "isOnline" THEN 'BUSY'::"DriverStatus"
  ELSE 'OFFLINE'::"DriverStatus"
END;

UPDATE "Ride" r
SET "cityId" = c."id"
FROM "City" c
WHERE r."cityId" IS NULL
  AND ST_Covers(
    c."boundary",
    ST_SetSRID(ST_MakePoint(r."pickupLongitude"::float8, r."pickupLatitude"::float8), 4326)::geography
  );

UPDATE "Driver" d
SET "cityId" = c."id"
FROM "City" c
WHERE d."cityId" IS NULL
  AND d."currentLongitude" IS NOT NULL
  AND d."currentLatitude" IS NOT NULL
  AND ST_Covers(
    c."boundary",
    ST_SetSRID(ST_MakePoint(d."currentLongitude"::float8, d."currentLatitude"::float8), 4326)::geography
  );

-- Keep only the newest unresolved offer per ride before adding the constraints.
WITH ranked AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "rideId" ORDER BY "shownAt" DESC, "id" DESC
  ) AS rn
  FROM "RideOffer"
  WHERE "resolution" IS NULL
)
UPDATE "RideOffer" o
SET "resolution" = 'EXPIRED', "resolvedAt" = CURRENT_TIMESTAMP
FROM ranked
WHERE o."id" = ranked."id" AND ranked.rn > 1;

-- Keep only the newest unresolved offer per driver.
WITH ranked AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "driverId" ORDER BY "shownAt" DESC, "id" DESC
  ) AS rn
  FROM "RideOffer"
  WHERE "resolution" IS NULL
)
UPDATE "RideOffer" o
SET "resolution" = 'EXPIRED', "resolvedAt" = CURRENT_TIMESTAMP
FROM ranked
WHERE o."id" = ranked."id" AND ranked.rn > 1;

CREATE UNIQUE INDEX "RideOffer_one_active_per_ride"
  ON "RideOffer"("rideId") WHERE "resolution" IS NULL;
CREATE UNIQUE INDEX "RideOffer_one_active_per_driver"
  ON "RideOffer"("driverId") WHERE "resolution" IS NULL;

-- Preflight: the active-ride index fails rather than silently cancelling live
-- rides if a driver already has more than one ACCEPTED/IN_PROGRESS ride.
-- Run this first on any non-empty production database and resolve rows manually:
-- SELECT "driverId", COUNT(*) FROM "Ride"
-- WHERE "status" IN ('ACCEPTED', 'IN_PROGRESS') GROUP BY "driverId" HAVING COUNT(*) > 1;
CREATE UNIQUE INDEX "Ride_one_active_per_driver"
  ON "Ride"("driverId")
  WHERE "driverId" IS NOT NULL AND "status" IN ('ACCEPTED', 'IN_PROGRESS');
