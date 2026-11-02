import type { Vehicle } from "../generated/prisma/client";
import type { ApiVehicle } from "../drivers/drivers.types";

export function mapVehicle(vehicle: Vehicle): ApiVehicle {
  return {
    id: vehicle.id,
    driverId: vehicle.driverId,
    make: vehicle.make,
    model: vehicle.model,
    color: vehicle.color,
    plateNumber: vehicle.plateNumber,
    approvalStatus: vehicle.approvalStatus,
    createdAt: vehicle.createdAt.toISOString(),
    updatedAt: vehicle.updatedAt.toISOString(),
  };
}
