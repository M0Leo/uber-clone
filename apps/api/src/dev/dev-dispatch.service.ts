import { Injectable, NotFoundException } from "@nestjs/common";
import { DomainException } from "../common/exceptions/domain.exception";
import { DRIVER_LOCATION_KEY } from "../dispatch/dispatch.constants";
import { DriverLocationService } from "../dispatch/driver-location.service";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";

@Injectable()
export class DevDispatchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly locations: DriverLocationService,
    private readonly redis: RedisService,
  ) {}

  async setLocation(
    driverId: string,
    latitude: number,
    longitude: number,
  ): Promise<{
    driverId: string;
    latitude: number;
    longitude: number;
  }> {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: { id: true, status: true },
    });
    if (!driver) {
      throw new NotFoundException("Driver not found");
    }

    await this.prisma.driver.update({
      where: { id: driver.id },
      data: {
        currentLatitude: latitude,
        currentLongitude: longitude,
        lastLocationUpdate: new Date(),
        lastHeartbeatAt: new Date(),
      },
    });

    if (driver.status === "IDLE") {
      await this.locations.upsert(driver.id, latitude, longitude);
    } else {
      await this.locations.remove(driver.id);
    }

    return { driverId: driver.id, latitude, longitude };
  }

  async setPresence(
    driverId: string,
    status: "IDLE" | "OFFLINE",
  ): Promise<{ driverId: string; status: "IDLE" | "OFFLINE" }> {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: {
        currentLatitude: true,
        currentLongitude: true,
      },
    });
    if (!driver) {
      throw new NotFoundException("Driver not found");
    }

    if (status === "IDLE") {
      const latitude = driver.currentLatitude?.toNumber();
      const longitude = driver.currentLongitude?.toNumber();
      if (latitude === undefined || longitude === undefined) {
        throw new DomainException(
          409,
          "DRIVER_LOCATION_REQUIRED",
          "Set the driver location before making them idle",
        );
      }

      await this.prisma.driver.update({
        where: { id: driverId },
        data: {
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          lastHeartbeatAt: new Date(),
        },
      });
      await this.locations.upsert(driverId, latitude, longitude);

      return { driverId, status };
    }

    await this.prisma.driver.update({
      where: { id: driverId },
      data: {
        status: "OFFLINE",
        isOnline: false,
        isAvailable: false,
        lastHeartbeatAt: new Date(),
      },
    });
    await this.locations.remove(driverId);

    return { driverId, status };
  }

  async reset(): Promise<{ deleted: number }> {
    const deleted = await this.redis.client.del(DRIVER_LOCATION_KEY);

    return { deleted };
  }
}
