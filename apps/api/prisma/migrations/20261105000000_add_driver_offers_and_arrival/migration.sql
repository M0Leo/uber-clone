-- Arrival state for the accepted-ride pickup step.
ALTER TABLE "Ride" ADD COLUMN "arrivedAt" TIMESTAMP(3);

-- Per-driver offer windows and their resolution.
CREATE TYPE "RideOfferResolution" AS ENUM ('ACCEPTED', 'REJECTED', 'EXPIRED');

CREATE TABLE "RideOffer" (
    "id" UUID NOT NULL,
    "rideId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "fareAtOffer" DECIMAL(10,2) NOT NULL,
    "shownAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "resolution" "RideOfferResolution",
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "RideOffer_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RideOffer_rideId_driverId_key" ON "RideOffer"("rideId", "driverId");
CREATE INDEX "RideOffer_driverId_rideId_idx" ON "RideOffer"("driverId", "rideId");
CREATE INDEX "RideOffer_rideId_idx" ON "RideOffer"("rideId");

ALTER TABLE "RideOffer" ADD CONSTRAINT "RideOffer_rideId_fkey" FOREIGN KEY ("rideId") REFERENCES "Ride"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RideOffer" ADD CONSTRAINT "RideOffer_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
