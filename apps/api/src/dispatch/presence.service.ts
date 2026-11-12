import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import {
  cityGeoKey,
  DISPATCH_RADIUS_KM,
  DRIVER_STATUS_TTL_MS,
  driverOfferKey,
  driverStatusKey,
  OFFER_TTL_MS,
} from "./dispatch.constants";
import {
  ACCEPT_OFFER_SCRIPT,
  CLAIM_OFFER_SCRIPT,
  HEARTBEAT_SCRIPT,
  RELEASE_OFFER_SCRIPT,
} from "./dispatch.scripts";

export type PresenceCandidate = {
  driverId: string;
  distanceKm: number;
};

@Injectable()
export class PresenceService {
  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
  ) {}

  async setIdle(
    driverId: string,
    cityId: string,
    latitude: number,
    longitude: number,
  ): Promise<void> {
    await Promise.all([
      this.redis.client.set(
        driverStatusKey(driverId),
        "IDLE",
        "PX",
        DRIVER_STATUS_TTL_MS,
      ),
      this.redis.client.geoadd(
        cityGeoKey(cityId),
        longitude,
        latitude,
        driverId,
      ),
    ]);
  }

  async setBusy(driverId: string, cityId: string | null): Promise<void> {
    await this.redis.client.set(
      driverStatusKey(driverId),
      "BUSY",
      "PX",
      DRIVER_STATUS_TTL_MS,
    );

    if (cityId) {
      await this.redis.client.zrem(cityGeoKey(cityId), driverId);
    }
  }

  async setOffline(driverId: string, cityId: string | null): Promise<void> {
    await this.redis.client.del(driverStatusKey(driverId));

    if (cityId) {
      await this.redis.client.zrem(cityGeoKey(cityId), driverId);
    }
  }

  async heartbeat(
    driverId: string,
    fallback: "IDLE" | "BUSY",
  ): Promise<string | null> {
    const status = await this.redis.client.eval(
      HEARTBEAT_SCRIPT,
      1,
      driverStatusKey(driverId),
      String(DRIVER_STATUS_TTL_MS),
      fallback,
    );

    return (status as string | null) ?? null;
  }

  async claimOffer(
    driverId: string,
    cityId: string,
    rideId: string,
  ): Promise<boolean> {
    const claimed = await this.redis.client.eval(
      CLAIM_OFFER_SCRIPT,
      3,
      driverStatusKey(driverId),
      driverOfferKey(driverId),
      cityGeoKey(cityId),
      String(DRIVER_STATUS_TTL_MS),
      rideId,
      String(OFFER_TTL_MS),
      driverId,
    );

    return claimed === 1;
  }

  async releaseOffer(driverId: string, rideId: string): Promise<boolean> {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: {
        status: true,
        cityId: true,
        currentLatitude: true,
        currentLongitude: true,
      },
    });
    const fallbackStatus = driver?.status ?? "OFFLINE";
    const hasCoordinates =
      Boolean(driver?.cityId) &&
      driver?.currentLatitude !== null &&
      driver?.currentLatitude !== undefined &&
      driver?.currentLongitude !== null &&
      driver?.currentLongitude !== undefined;
    const longitude = hasCoordinates ? String(driver.currentLongitude) : "";
    const latitude = hasCoordinates ? String(driver.currentLatitude) : "";

    const released = await this.redis.client.eval(
      RELEASE_OFFER_SCRIPT,
      3,
      driverStatusKey(driverId),
      driverOfferKey(driverId),
      cityGeoKey(driver?.cityId ?? "none"),
      rideId,
      String(DRIVER_STATUS_TTL_MS),
      driverId,
      fallbackStatus,
      longitude,
      latitude,
    );

    return released === 1;
  }

  async acceptOffer(driverId: string, rideId: string): Promise<void> {
    // The Lua script needs the city GEO key, but this interface only receives
    // the driver id. Load the city so the ZREM targets the right index even if
    // the caller's post-commit cleanup does not run.
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: { cityId: true },
    });

    await this.redis.client.eval(
      ACCEPT_OFFER_SCRIPT,
      3,
      driverStatusKey(driverId),
      driverOfferKey(driverId),
      cityGeoKey(driver?.cityId ?? "none"),
      rideId,
      String(DRIVER_STATUS_TTL_MS),
      driverId,
    );
  }

  async candidates(
    cityId: string,
    latitude: number,
    longitude: number,
    limit: number,
  ): Promise<PresenceCandidate[]> {
    const members = (await this.redis.client.call(
      "GEOSEARCH",
      cityGeoKey(cityId),
      "FROMLONLAT",
      longitude,
      latitude,
      "BYRADIUS",
      DISPATCH_RADIUS_KM,
      "km",
      "ASC",
      "COUNT",
      limit,
      "WITHDIST",
    )) as Array<[string, string]> | null;

    if (!members || members.length === 0) {
      return [];
    }

    const pipeline = this.redis.client.pipeline();

    for (const [driverId] of members) {
      pipeline.get(driverStatusKey(driverId));
      pipeline.exists(driverOfferKey(driverId));
    }

    const results = await pipeline.exec();

    if (!results) {
      return [];
    }

    const candidates: PresenceCandidate[] = [];

    members.forEach(([driverId, distance], index) => {
      const status = results[index * 2]?.[1];
      const hasOffer = results[index * 2 + 1]?.[1];

      if (status === "IDLE" && hasOffer === 0) {
        candidates.push({
          driverId,
          distanceKm: Number.parseFloat(distance),
        });
      }
    });

    return candidates;
  }

  async currentStatus(driverId: string): Promise<string | null> {
    return this.redis.client.get(driverStatusKey(driverId));
  }

  async addToGeo(
    cityId: string,
    driverId: string,
    latitude: number,
    longitude: number,
  ): Promise<void> {
    await this.redis.client.geoadd(
      cityGeoKey(cityId),
      longitude,
      latitude,
      driverId,
    );
  }

  async removeFromGeo(cityId: string, driverId: string): Promise<void> {
    await this.redis.client.zrem(cityGeoKey(cityId), driverId);
  }
}
