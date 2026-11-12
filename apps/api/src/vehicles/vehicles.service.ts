import { Injectable } from "@nestjs/common";
import { DomainException } from "../common/exceptions/domain.exception";
import type { Vehicle } from "../generated/prisma/client";
import type { ApiVehicle } from "../drivers/drivers.types";
import { PrismaService } from "../prisma/prisma.service";
import type { CreateVehicleInput } from "./dto/create-vehicle.schema";
import type { UpdateVehicleInput } from "./dto/update-vehicle.schema";
import { mapVehicle } from "./vehicle.mapper";

@Injectable()
export class VehiclesService {
  constructor(private readonly prisma: PrismaService) {}

  async createVehicle(
    userId: string,
    dto: CreateVehicleInput,
  ): Promise<ApiVehicle> {
    const driver = await this.requireDriver(userId);
    const existing = await this.prisma.vehicle.findUnique({
      where: { driverId: driver.id },
      select: { id: true },
    });

    if (existing) {
      throw new DomainException(
        409,
        "VEHICLE_EXISTS",
        "Driver already has a vehicle",
      );
    }

    try {
      const vehicle = await this.prisma.vehicle.create({
        data: {
          driverId: driver.id,
          ...dto,
          approvalStatus: "PENDING",
        },
      });

      return mapVehicle(vehicle);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new DomainException(
          409,
          "PLATE_TAKEN",
          "Plate number already registered",
        );
      }

      throw error;
    }
  }

  async getVehicle(userId: string): Promise<ApiVehicle> {
    const driver = await this.requireDriver(userId);
    return mapVehicle(await this.requireVehicle(driver.id));
  }

  async approveVehicleForDevelopment(userId: string): Promise<ApiVehicle> {
    const driver = await this.requireDriver(userId);
    await this.requireVehicle(driver.id);

    const vehicle = await this.prisma.vehicle.update({
      where: { driverId: driver.id },
      data: { approvalStatus: "APPROVED" },
    });

    return mapVehicle(vehicle);
  }

  async updateVehicle(
    userId: string,
    dto: UpdateVehicleInput,
  ): Promise<ApiVehicle> {
    const driver = await this.requireDriver(userId);
    await this.requireVehicle(driver.id);
    await this.assertNoActiveRide(driver.id);

    try {
      const [vehicle] = await this.prisma.$transaction([
        this.prisma.vehicle.update({
          where: { driverId: driver.id },
          data: {
            ...dto,
            approvalStatus: "PENDING",
          },
        }),
        this.prisma.driver.update({
          where: { id: driver.id },
          data: { isOnline: false, isAvailable: false, status: "OFFLINE" },
        }),
      ]);

      return mapVehicle(vehicle);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new DomainException(
          409,
          "PLATE_TAKEN",
          "Plate number already registered",
        );
      }

      throw error;
    }
  }

  async deleteVehicle(userId: string): Promise<void> {
    const driver = await this.requireDriver(userId);
    await this.requireVehicle(driver.id);
    await this.assertNoActiveRide(driver.id);

    await this.prisma.$transaction([
      this.prisma.vehicle.delete({ where: { driverId: driver.id } }),
      this.prisma.driver.update({
        where: { id: driver.id },
        data: { isOnline: false, isAvailable: false, status: "OFFLINE" },
      }),
    ]);
  }

  private async requireDriver(userId: string): Promise<{ id: string }> {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!driver) {
      throw new DomainException(
        404,
        "DRIVER_PROFILE_NOT_FOUND",
        "Driver profile not found",
      );
    }

    return driver;
  }

  private async requireVehicle(driverId: string): Promise<Vehicle> {
    const vehicle = await this.prisma.vehicle.findUnique({
      where: { driverId },
    });

    if (!vehicle) {
      throw new DomainException(404, "VEHICLE_NOT_FOUND", "Vehicle not found");
    }

    return vehicle;
  }

  private async assertNoActiveRide(driverId: string): Promise<void> {
    const activeRides = await this.prisma.ride.count({
      where: {
        driverId,
        status: { in: ["ACCEPTED", "IN_PROGRESS"] },
      },
    });

    if (activeRides > 0) {
      throw new DomainException(
        409,
        "DRIVER_HAS_ACTIVE_RIDE",
        "Cannot change vehicle during an active ride",
      );
    }
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}
