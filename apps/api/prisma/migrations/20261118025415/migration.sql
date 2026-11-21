-- DropForeignKey
ALTER TABLE "DriverEarning" DROP CONSTRAINT "DriverEarning_rideId_fkey";

-- DropIndex
DROP INDEX "Payment_rideId_key";
