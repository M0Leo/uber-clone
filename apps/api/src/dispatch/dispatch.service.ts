import { Injectable, Logger } from "@nestjs/common";
import type { OfferClosedReason, RideOfferPayload } from "@repo/shared";
import { CityService } from "../cities/city.service";
import { mapPlace } from "../drivers/driver.mapper";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { RedisService } from "../redis/redis.service";
import {
  DISPATCH_LOCK_TTL_MS,
  driverLockKey,
  MAX_DISPATCH_CANDIDATES,
  OFFER_TTL_MS,
  rideLockKey,
} from "./dispatch.constants";
import { PresenceService } from "./presence.service";

@Injectable()
export class DispatchService {
  private readonly logger = new Logger(DispatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cities: CityService,
    private readonly presence: PresenceService,
    private readonly redis: RedisService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async dispatchRide(rideId: string): Promise<void> {
    const lockKey = rideLockKey(rideId);
    const rideLockToken = await this.redis.tryLock(
      lockKey,
      DISPATCH_LOCK_TTL_MS,
    );

    if (!rideLockToken) {
      return;
    }

    try {
      const ride = await this.prisma.ride.findUnique({
        where: { id: rideId },
        select: {
          id: true,
          riderId: true,
          cityId: true,
          status: true,
          driverId: true,
          pickupLatitude: true,
          pickupLongitude: true,
          pickupAddress: true,
          dropoffLatitude: true,
          dropoffLongitude: true,
          dropoffAddress: true,
          estimatedDistance: true,
          estimatedDuration: true,
          estimatedFare: true,
          requestedAt: true,
          dispatchExhaustedAt: true,
        },
      });

      if (
        !ride ||
        ride.status !== "REQUESTED" ||
        ride.driverId !== null ||
        ride.dispatchExhaustedAt !== null
      ) {
        return;
      }

      let cityId = ride.cityId;

      if (cityId === null) {
        const city = await this.cities.resolve(
          ride.pickupLatitude.toNumber(),
          ride.pickupLongitude.toNumber(),
        );

        if (!city) {
          return;
        }

        await this.prisma.ride.update({
          where: { id: rideId },
          data: { cityId: city.id },
        });
        cityId = city.id;
      }

      const activeOffer = await this.prisma.rideOffer.findFirst({
        where: { rideId, resolution: null },
        select: { id: true, expiresAt: true },
      });

      if (activeOffer) {
        if (activeOffer.expiresAt.getTime() > Date.now()) {
          return;
        }

        // The scheduler dispatches the next candidate on its next tick.
        await this.resolveOffer(activeOffer.id, "EXPIRED");
        return;
      }

      const pickupLatitude = ride.pickupLatitude.toNumber();
      const pickupLongitude = ride.pickupLongitude.toNumber();
      const candidates = await this.presence.candidates(
        cityId,
        pickupLatitude,
        pickupLongitude,
        MAX_DISPATCH_CANDIDATES,
      );
      const priorOffers = await this.prisma.rideOffer.findMany({
        where: { rideId },
        select: { driverId: true },
      });
      const priorDriverIds = new Set(
        priorOffers.map((offer) => offer.driverId),
      );
      const candidateIds = candidates
        .map((candidate) => candidate.driverId)
        .filter((driverId) => !priorDriverIds.has(driverId));
      const eligibleDrivers =
        candidateIds.length === 0
          ? []
          : await this.prisma.driver.findMany({
              where: {
                id: { in: candidateIds },
                status: "IDLE",
                isAvailable: true,
                cityId,
                vehicle: { is: { approvalStatus: "APPROVED" } },
              },
              select: { id: true },
            });
      const eligibleDriverIds = new Set(
        eligibleDrivers.map((driver) => driver.id),
      );

      for (const candidate of candidates) {
        if (
          priorDriverIds.has(candidate.driverId) ||
          !eligibleDriverIds.has(candidate.driverId)
        ) {
          continue;
        }

        const driverLockKeyName = driverLockKey(candidate.driverId);
        const driverLockToken = await this.redis.tryLock(
          driverLockKeyName,
          DISPATCH_LOCK_TTL_MS,
        );

        if (!driverLockToken) {
          continue;
        }

        try {
          const claimed = await this.presence.claimOffer(
            candidate.driverId,
            cityId,
            rideId,
          );

          if (!claimed) {
            continue;
          }

          const shownAt = new Date();
          const expiresAt = new Date(shownAt.getTime() + OFFER_TTL_MS);
          let offer: { shownAt: Date; expiresAt: Date };

          try {
            offer = await this.prisma.rideOffer.create({
              data: {
                rideId,
                driverId: candidate.driverId,
                fareAtOffer: ride.estimatedFare,
                shownAt,
                expiresAt,
              },
            });
          } catch (error) {
            await this.releaseClaimBestEffort(candidate.driverId, rideId);

            if ((error as { code?: unknown }).code === "P2002") {
              continue;
            }

            throw error;
          }

          const payload: RideOfferPayload = {
            rideId: ride.id,
            fare: ride.estimatedFare.toFixed(2),
            pickup: mapPlace(
              ride.pickupLatitude,
              ride.pickupLongitude,
              ride.pickupAddress,
            ),
            dropoff: mapPlace(
              ride.dropoffLatitude,
              ride.dropoffLongitude,
              ride.dropoffAddress,
            ),
            estimatedDistance: ride.estimatedDistance.toFixed(2),
            estimatedDuration: ride.estimatedDuration,
            distanceToPickupKm: Number(candidate.distanceKm.toFixed(2)),
            requestedAt: ride.requestedAt.toISOString(),
            shownAt: offer.shownAt.toISOString(),
            expiresAt: offer.expiresAt.toISOString(),
          };

          this.realtime.emitRideOffer(candidate.driverId, payload);
          return;
        } finally {
          await this.unlockBestEffort(driverLockKeyName, driverLockToken);
        }
      }

      await this.prisma.ride.updateMany({
        where: {
          id: rideId,
          status: "REQUESTED",
          driverId: null,
          dispatchExhaustedAt: null,
        },
        data: { dispatchExhaustedAt: new Date() },
      });
      this.realtime.emitRideNoDrivers(ride.riderId, { rideId });
    } finally {
      await this.unlockBestEffort(lockKey, rideLockToken);
    }
  }

  async resolveOffer(
    offerId: string,
    reason: OfferClosedReason,
  ): Promise<boolean> {
    const offer = await this.prisma.rideOffer.findUnique({
      where: { id: offerId },
      select: { id: true, rideId: true, driverId: true },
    });

    if (!offer) {
      return false;
    }

    const resolution = reason === "REJECTED" ? "REJECTED" : "EXPIRED";
    const updated = await this.prisma.rideOffer.updateMany({
      where: { id: offerId, resolution: null },
      data: { resolution, resolvedAt: new Date() },
    });

    if (updated.count === 0) {
      return false;
    }

    try {
      await this.presence.releaseOffer(offer.driverId, offer.rideId);
    } catch (error) {
      this.logger.warn(
        `Failed to release offer ${offerId} for driver ${offer.driverId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    this.realtime.emitOfferClosed(offer.driverId, {
      rideId: offer.rideId,
      reason,
    });

    return true;
  }

  private async releaseClaimBestEffort(
    driverId: string,
    rideId: string,
  ): Promise<void> {
    try {
      await this.presence.releaseOffer(driverId, rideId);
    } catch (error) {
      this.logger.warn(
        `Failed to release claim for driver ${driverId} on ride ${rideId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async unlockBestEffort(
    key: string,
    token: string,
  ): Promise<void> {
    try {
      await this.redis.unlock(key, token);
    } catch (error) {
      this.logger.warn(
        `Failed to release dispatch lock ${key}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
