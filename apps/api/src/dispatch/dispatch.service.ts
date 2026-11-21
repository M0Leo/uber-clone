import { Injectable } from "@nestjs/common";
import type { OfferClosedReason, RideOfferPayload } from "@repo/shared";
import { mapPlace } from "../drivers/driver.mapper";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import {
  DRIVER_HEARTBEAT_STALE_MS,
  MAX_DISPATCH_CANDIDATES,
  OFFER_RETRY_COOLDOWN_MS,
  OFFER_TTL_MS,
} from "./dispatch.constants";
import { DriverLocationService } from "./driver-location.service";

@Injectable()
export class DispatchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly locations: DriverLocationService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async dispatchRide(rideId: string): Promise<void> {
    const ride = await this.prisma.ride.findUnique({
      where: { id: rideId },
      select: {
        id: true,
        riderId: true,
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

    if (!ride || ride.status !== "REQUESTED" || ride.driverId !== null) {
      return;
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
      const resolved = await this.resolveOffer(activeOffer.id, "EXPIRED");
      if (resolved) {
        this.realtime.emitRideSearching(ride.riderId, { rideId });
      }
      return;
    }

    const pickupLatitude = ride.pickupLatitude.toNumber();
    const pickupLongitude = ride.pickupLongitude.toNumber();
    const candidates = await this.locations.nearby(
      pickupLatitude,
      pickupLongitude,
      MAX_DISPATCH_CANDIDATES,
    );

    if (candidates.length === 0) {
      await this.deferDispatch(ride.id, ride.riderId);
      return;
    }

    const now = Date.now();
    const currentFare = ride.estimatedFare.toNumber();
    const priorOffers = await this.prisma.rideOffer.findMany({
      where: { rideId },
      select: {
        id: true,
        driverId: true,
        resolution: true,
        resolvedAt: true,
        fareAtOffer: true,
      },
    });
    const blockedDriverIds = new Set<string>();
    const reofferByDriver = new Map<string, (typeof priorOffers)[number]>();

    for (const offer of priorOffers) {
      if (canReoffer(offer, currentFare, now)) {
        reofferByDriver.set(offer.driverId, offer);
      } else {
        blockedDriverIds.add(offer.driverId);
      }
    }

    const candidateIds = candidates
      .map((candidate) => candidate.driverId)
      .filter((driverId) => !blockedDriverIds.has(driverId));

    if (candidateIds.length === 0) {
      await this.deferDispatch(ride.id, ride.riderId);
      return;
    }

    const staleBefore = new Date(Date.now() - DRIVER_HEARTBEAT_STALE_MS);
    const eligibleDrivers = await this.prisma.driver.findMany({
      where: {
        id: { in: candidateIds },
        status: "IDLE",
        isOnline: true,
        isAvailable: true,
        lastHeartbeatAt: { gte: staleBefore },
        vehicle: { is: { approvalStatus: "APPROVED" } },
        offers: { none: { resolution: null } },
      },
      select: { id: true },
    });
    const eligibleDriverIds = new Set(
      eligibleDrivers.map((driver) => driver.id),
    );

    for (const candidate of candidates) {
      if (
        blockedDriverIds.has(candidate.driverId) ||
        !eligibleDriverIds.has(candidate.driverId)
      ) {
        continue;
      }

      const shownAt = new Date();
      const expiresAt = new Date(shownAt.getTime() + OFFER_TTL_MS);
      let offer: { shownAt: Date; expiresAt: Date };

      const priorOffer = reofferByDriver.get(candidate.driverId);

      if (priorOffer) {
        const renewed = await this.prisma.rideOffer.updateMany({
          where: { id: priorOffer.id, resolution: { not: null } },
          data: {
            resolution: null,
            resolvedAt: null,
            fareAtOffer: ride.estimatedFare,
            shownAt,
            expiresAt,
          },
        });

        if (renewed.count === 0) {
          continue;
        }

        offer = { shownAt, expiresAt };
      } else {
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
          if (isUniqueConstraintError(error)) {
            continue;
          }

          throw error;
        }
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

      await this.prisma.ride.updateMany({
        where: { id: ride.id, status: "REQUESTED", driverId: null },
        data: { dispatchExhaustedAt: null },
      });

      this.realtime.emitRideOffer(candidate.driverId, payload);
      return;
    }

    const liveOffer = await this.prisma.rideOffer.findFirst({
      where: {
        rideId,
        resolution: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });

    if (liveOffer) {
      return;
    }

    await this.deferDispatch(ride.id, ride.riderId);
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

    this.realtime.emitOfferClosed(offer.driverId, {
      rideId: offer.rideId,
      reason,
    });

    return true;
  }

  private async deferDispatch(rideId: string, riderId?: string): Promise<void> {
    const updated = await this.prisma.ride.updateMany({
      where: { id: rideId, status: "REQUESTED", driverId: null },
      data: { dispatchExhaustedAt: new Date() },
    });

    if (updated.count > 0 && riderId) {
      this.realtime.emitRideUpdated(riderId, null, {
        rideId,
        status: "REQUESTED",
      });
    }
  }
}

type PriorOffer = {
  resolution: "ACCEPTED" | "REJECTED" | "EXPIRED" | null;
  resolvedAt: Date | null;
  fareAtOffer: { toNumber(): number };
};

function canReoffer(
  offer: PriorOffer,
  currentFare: number,
  now: number,
): boolean {
  if (!offer.resolution || !offer.resolvedAt) {
    return false;
  }

  if (offer.fareAtOffer.toNumber() < currentFare) {
    return true;
  }

  return offer.resolvedAt.getTime() <= now - OFFER_RETRY_COOLDOWN_MS;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}
