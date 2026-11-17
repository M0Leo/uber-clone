import { Injectable } from "@nestjs/common";
import type { OfferClosedReason, RideOfferPayload } from "@repo/shared";
import { mapPlace } from "../drivers/driver.mapper";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import {
  DRIVER_HEARTBEAT_STALE_MS,
  MAX_DISPATCH_CANDIDATES,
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

    if (
      !ride ||
      ride.status !== "REQUESTED" ||
      ride.driverId !== null ||
      ride.dispatchExhaustedAt !== null
    ) {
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
      await this.resolveOffer(activeOffer.id, "EXPIRED");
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
      await this.markExhausted(ride.id, ride.riderId);
      return;
    }

    const priorOffers = await this.prisma.rideOffer.findMany({
      where: { rideId },
      select: { driverId: true },
    });
    const priorDriverIds = new Set(priorOffers.map((offer) => offer.driverId));
    const candidateIds = candidates
      .map((candidate) => candidate.driverId)
      .filter((driverId) => !priorDriverIds.has(driverId));

    if (candidateIds.length === 0) {
      await this.markExhausted(ride.id, ride.riderId);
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
        priorDriverIds.has(candidate.driverId) ||
        !eligibleDriverIds.has(candidate.driverId)
      ) {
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
        if (isUniqueConstraintError(error)) {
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

    await this.markExhausted(ride.id, ride.riderId);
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

  private async markExhausted(rideId: string, riderId: string): Promise<void> {
    const updated = await this.prisma.ride.updateMany({
      where: {
        id: rideId,
        status: "REQUESTED",
        driverId: null,
        dispatchExhaustedAt: null,
      },
      data: { dispatchExhaustedAt: new Date() },
    });

    if (updated.count > 0) {
      this.realtime.emitRideNoDrivers(riderId, { rideId });
    }
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}
