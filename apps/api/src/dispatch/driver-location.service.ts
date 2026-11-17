import { Injectable } from "@nestjs/common";
import { RedisService } from "../redis/redis.service";
import { DISPATCH_RADIUS_KM, DRIVER_LOCATION_KEY } from "./dispatch.constants";

export type NearbyDriver = {
  driverId: string;
  distanceKm: number;
};

@Injectable()
export class DriverLocationService {
  constructor(private readonly redis: RedisService) {}

  async upsert(
    driverId: string,
    latitude: number,
    longitude: number,
  ): Promise<void> {
    await this.redis.client.geoadd(
      DRIVER_LOCATION_KEY,
      longitude,
      latitude,
      driverId,
    );
  }

  async remove(driverId: string): Promise<void> {
    await this.redis.client.zrem(DRIVER_LOCATION_KEY, driverId);
  }

  async nearby(
    latitude: number,
    longitude: number,
    limit: number,
    radiusKm = DISPATCH_RADIUS_KM,
  ): Promise<NearbyDriver[]> {
    const members = (await this.redis.client.call(
      "GEOSEARCH",
      DRIVER_LOCATION_KEY,
      "FROMLONLAT",
      longitude,
      latitude,
      "BYRADIUS",
      radiusKm,
      "km",
      "ASC",
      "COUNT",
      limit,
      "WITHDIST",
    )) as Array<[string, string]> | null;

    if (!members || members.length === 0) {
      return [];
    }

    return members.map(([driverId, distance]) => ({
      driverId,
      distanceKm: Number.parseFloat(distance),
    }));
  }

  async clear(): Promise<void> {
    await this.redis.client.del(DRIVER_LOCATION_KEY);
  }
}
