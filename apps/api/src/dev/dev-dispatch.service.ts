import { Injectable, NotFoundException } from "@nestjs/common";
import { CityService } from "../cities/city.service";
import { DomainException } from "../common/exceptions/domain.exception";
import { driverOfferKey } from "../dispatch/dispatch.constants";
import { PresenceService } from "../dispatch/presence.service";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";

const RESET_SCAN_COUNT = 100;
const RESET_KEY_PATTERNS = [
  "geo:*",
  "driver:*:status",
  "driver:*:offer",
] as const;

@Injectable()
export class DevDispatchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cities: CityService,
    private readonly presence: PresenceService,
    private readonly redis: RedisService,
  ) {}

  async setLocation(
    driverId: string,
    latitude: number,
    longitude: number,
  ): Promise<{
    driverId: string;
    cityId: string;
    latitude: number;
    longitude: number;
  }> {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: { id: true, status: true, cityId: true },
    });
    if (!driver) {
      throw new NotFoundException("Driver not found");
    }

    const city = await this.cities.require(latitude, longitude);

    await this.prisma.driver.update({
      where: { id: driver.id },
      data: {
        cityId: city.id,
        currentLatitude: latitude,
        currentLongitude: longitude,
        lastLocationUpdate: new Date(),
      },
    });

    if (driver.cityId && driver.cityId !== city.id) {
      await this.presence.removeFromGeo(driver.cityId, driver.id);
    }

    if (driver.status === "IDLE") {
      await this.presence.addToGeo(city.id, driver.id, latitude, longitude);
    }

    return { driverId: driver.id, cityId: city.id, latitude, longitude };
  }

  async setPresence(
    driverId: string,
    status: "IDLE" | "OFFLINE",
  ): Promise<{ driverId: string; status: "IDLE" | "OFFLINE" }> {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: {
        cityId: true,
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
      if (
        !driver.cityId ||
        latitude === undefined ||
        longitude === undefined
      ) {
        throw new DomainException(
          409,
          "DRIVER_LOCATION_REQUIRED",
          "Set the driver location before making them idle",
        );
      }

      await this.prisma.driver.update({
        where: { id: driverId },
        data: { status: "IDLE", isOnline: true, isAvailable: true },
      });
      await this.presence.setIdle(
        driverId,
        driver.cityId,
        latitude,
        longitude,
      );

      return { driverId, status };
    }

    await this.prisma.driver.update({
      where: { id: driverId },
      data: { status: "OFFLINE", isOnline: false, isAvailable: false },
    });
    await Promise.all([
      this.presence.setOffline(driverId, driver.cityId),
      this.redis.client.del(driverOfferKey(driverId)),
    ]);

    return { driverId, status };
  }

  async reset(): Promise<{ deleted: number }> {
    let deleted = 0;

    for (const pattern of RESET_KEY_PATTERNS) {
      let cursor = "0";
      do {
        const [nextCursor, keys] = await this.redis.client.scan(
          cursor,
          "MATCH",
          pattern,
          "COUNT",
          RESET_SCAN_COUNT,
        );
        cursor = nextCursor;

        if (keys.length > 0) {
          await this.redis.client.del(...keys);
          deleted += keys.length;
        }
      } while (cursor !== "0");
    }

    return { deleted };
  }
}
