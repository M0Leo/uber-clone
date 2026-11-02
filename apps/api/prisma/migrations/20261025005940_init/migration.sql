/*
  Warnings:

  - You are about to drop the column `comment` on the `ratings` table. All the data in the column will be lost.
  - You are about to drop the column `created_at` on the `ratings` table. All the data in the column will be lost.
  - You are about to drop the column `reviewee_user_id` on the `ratings` table. All the data in the column will be lost.
  - You are about to drop the column `reviewer_user_id` on the `ratings` table. All the data in the column will be lost.
  - You are about to drop the column `ride_id` on the `ratings` table. All the data in the column will be lost.
  - You are about to drop the column `score` on the `ratings` table. All the data in the column will be lost.
  - You are about to drop the `driver_payouts` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `drivers` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `earning_entries` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `payments` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `payout_entries` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `rides` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `users` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `vehicles` table. If the table is not empty, all the data it contains will be lost.
  - Added the required column `driverId` to the `ratings` table without a default value. This is not possible if the table is not empty.
  - Added the required column `rating` to the `ratings` table without a default value. This is not possible if the table is not empty.
  - Added the required column `rideId` to the `ratings` table without a default value. This is not possible if the table is not empty.
  - Added the required column `riderId` to the `ratings` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'STRIPE');

-- CreateEnum
CREATE TYPE "LedgerEntryType" AS ENUM ('CASH_COMMISSION', 'STRIPE_EARNING', 'PAYOUT', 'ADJUSTMENT');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PaymentStatus" ADD VALUE 'PROCESSING';
ALTER TYPE "PaymentStatus" ADD VALUE 'PARTIALLY_REFUNDED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "RideStatus" ADD VALUE 'MATCHING';
ALTER TYPE "RideStatus" ADD VALUE 'DRIVER_ARRIVING';
ALTER TYPE "RideStatus" ADD VALUE 'ARRIVED';
ALTER TYPE "RideStatus" ADD VALUE 'EXPIRED';

-- DropForeignKey
ALTER TABLE "driver_payouts" DROP CONSTRAINT "driver_payouts_driver_id_fkey";

-- DropForeignKey
ALTER TABLE "drivers" DROP CONSTRAINT "drivers_user_id_fkey";

-- DropForeignKey
ALTER TABLE "earning_entries" DROP CONSTRAINT "earning_entries_driver_id_fkey";

-- DropForeignKey
ALTER TABLE "earning_entries" DROP CONSTRAINT "earning_entries_ride_id_fkey";

-- DropForeignKey
ALTER TABLE "payments" DROP CONSTRAINT "payments_ride_id_fkey";

-- DropForeignKey
ALTER TABLE "payout_entries" DROP CONSTRAINT "payout_entries_earning_entry_id_fkey";

-- DropForeignKey
ALTER TABLE "payout_entries" DROP CONSTRAINT "payout_entries_payout_id_fkey";

-- DropForeignKey
ALTER TABLE "ratings" DROP CONSTRAINT "ratings_reviewee_user_id_fkey";

-- DropForeignKey
ALTER TABLE "ratings" DROP CONSTRAINT "ratings_reviewer_user_id_fkey";

-- DropForeignKey
ALTER TABLE "ratings" DROP CONSTRAINT "ratings_ride_id_fkey";

-- DropForeignKey
ALTER TABLE "rides" DROP CONSTRAINT "rides_driver_id_fkey";

-- DropForeignKey
ALTER TABLE "rides" DROP CONSTRAINT "rides_passenger_id_fkey";

-- DropForeignKey
ALTER TABLE "vehicles" DROP CONSTRAINT "vehicles_driver_id_fkey";

-- DropIndex
DROP INDEX "ratings_reviewee_user_id_created_at_idx";

-- DropIndex
DROP INDEX "ratings_ride_id_reviewer_user_id_key";

-- AlterTable
ALTER TABLE "ratings" DROP COLUMN "comment",
DROP COLUMN "created_at",
DROP COLUMN "reviewee_user_id",
DROP COLUMN "reviewer_user_id",
DROP COLUMN "ride_id",
DROP COLUMN "score",
ADD COLUMN     "driverId" UUID NOT NULL,
ADD COLUMN     "feedback" TEXT,
ADD COLUMN     "rating" DECIMAL(10,2) NOT NULL,
ADD COLUMN     "rideId" UUID NOT NULL,
ADD COLUMN     "riderId" UUID NOT NULL;

-- DropTable
DROP TABLE "driver_payouts";

-- DropTable
DROP TABLE "drivers";

-- DropTable
DROP TABLE "earning_entries";

-- DropTable
DROP TABLE "payments";

-- DropTable
DROP TABLE "payout_entries";

-- DropTable
DROP TABLE "rides";

-- DropTable
DROP TABLE "users";

-- DropTable
DROP TABLE "vehicles";

-- DropEnum
DROP TYPE "CancelledBy";

-- DropEnum
DROP TYPE "DriverApprovalStatus";

-- DropEnum
DROP TYPE "DriverAvailabilityStatus";

-- DropEnum
DROP TYPE "EarningEntryType";

-- DropEnum
DROP TYPE "PaymentProvider";

-- DropEnum
DROP TYPE "PayoutStatus";

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "photoUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Driver" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "licenseNumber" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "isAvailable" BOOLEAN NOT NULL DEFAULT false,
    "rating" DECIMAL(3,2) NOT NULL DEFAULT 0,
    "totalRides" INTEGER NOT NULL DEFAULT 0,
    "currentLatitude" DECIMAL(10,8),
    "currentLongitude" DECIMAL(11,8),
    "lastLocationUpdate" TIMESTAMP(3),

    CONSTRAINT "Driver_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ride" (
    "id" UUID NOT NULL,
    "riderId" UUID NOT NULL,
    "driverId" UUID,
    "status" "RideStatus" NOT NULL DEFAULT 'REQUESTED',
    "pickupLatitude" DECIMAL(10,8) NOT NULL,
    "pickupLongitude" DECIMAL(11,8) NOT NULL,
    "pickupAddress" TEXT NOT NULL,
    "dropoffLatitude" DECIMAL(10,8) NOT NULL,
    "dropoffLongitude" DECIMAL(11,8) NOT NULL,
    "dropoffAddress" TEXT NOT NULL,
    "estimatedDistance" DECIMAL(10,2) NOT NULL,
    "estimatedDuration" INTEGER NOT NULL,
    "estimatedFare" DECIMAL(10,2) NOT NULL,
    "actualDistance" DECIMAL(10,2),
    "actualDuration" INTEGER,
    "finalFare" DECIMAL(10,2),
    "surgeMultiplier" DECIMAL(3,2) NOT NULL DEFAULT 1.00,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" TEXT,
    "rating" INTEGER,
    "feedback" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Ride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "rideId" UUID NOT NULL,
    "riderId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EGP',
    "commission" DECIMAL(10,2) NOT NULL,
    "driverEarnings" DECIMAL(10,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "stripePaymentIntentId" TEXT,
    "failureReason" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "Driver_userId_key" ON "Driver"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_stripePaymentIntentId_key" ON "Payment"("stripePaymentIntentId");

-- AddForeignKey
ALTER TABLE "Driver" ADD CONSTRAINT "Driver_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ride" ADD CONSTRAINT "Ride_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ride" ADD CONSTRAINT "Ride_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_rideId_fkey" FOREIGN KEY ("rideId") REFERENCES "Ride"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_rideId_fkey" FOREIGN KEY ("rideId") REFERENCES "Ride"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
