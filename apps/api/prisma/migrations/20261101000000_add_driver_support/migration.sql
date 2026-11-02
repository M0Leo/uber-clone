-- Add ride payment/currency/completion metadata used by the driver and ride APIs.
ALTER TABLE "Ride" ADD COLUMN     "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'CASH',
ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'EGP',
ADD COLUMN     "completedAt" TIMESTAMP(3);

-- Ratings need a timestamp for sorting and display.
ALTER TABLE "ratings" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Driver-facing lookup paths: nearby open rides and ride history.
CREATE INDEX "Ride_status_pickupLatitude_pickupLongitude_idx" ON "Ride"("status", "pickupLatitude", "pickupLongitude");
CREATE INDEX "Ride_driverId_status_idx" ON "Ride"("driverId", "status");

-- Ratings are displayed per driver, newest first.
CREATE INDEX "ratings_driverId_createdAt_idx" ON "ratings"("driverId", "createdAt");

-- One payment and one rider rating per ride.
CREATE UNIQUE INDEX "Payment_rideId_key" ON "Payment"("rideId");
CREATE UNIQUE INDEX "ratings_rideId_riderId_key" ON "ratings"("rideId", "riderId");
