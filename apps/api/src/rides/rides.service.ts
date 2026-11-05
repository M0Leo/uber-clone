import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { AuthUser } from "../auth/types/auth-user.type";
import { DomainException } from "../common/exceptions/domain.exception";
import { mapPayment, mapRide } from "../drivers/driver.mapper";
import { driverRideInclude } from "../drivers/driver.select";
import type { Ride } from "../drivers/drivers.types";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type {
  CompleteRideInput,
  CreateRideInput,
  DeclineRideOfferInput,
  EstimateRideInput,
  UpdateRideFareInput,
} from "./dto/ride.schemas";
import { calculateFare, readCommissionRate, readPricingConfig } from "./pricing";
import type {
  ActiveRideResponse,
  DriverLocationResponse,
  FareEstimate,
  RideCompletionResponse,
  RideOfferWindow,
} from "./rides.types";
import { RoutingService } from "./routing.service";

const ACTIVE_RIDE_STATUSES = ["REQUESTED", "ACCEPTED", "IN_PROGRESS"] as const;
const COMPLETED_RIDE_VISIBLE_MS = 60 * 1000;
const RIDE_OFFER_WINDOW_MS = 15_000;

type RideClient = Pick<Prisma.TransactionClient, "ride">;

function mapRideOfferWindow(offer: {
  rideId: string;
  fareAtOffer: Prisma.Decimal;
  shownAt: Date;
  expiresAt: Date;
}): RideOfferWindow {
  return {
    rideId: offer.rideId,
    fare: offer.fareAtOffer.toFixed(2),
    shownAt: offer.shownAt.toISOString(),
    expiresAt: offer.expiresAt.toISOString(),
  };
}

@Injectable()
export class RidesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly routing: RoutingService,
  ) {}

  async estimate(dto: EstimateRideInput): Promise<FareEstimate> {
    const route = await this.routing.route(dto.pickup, dto.dropoff);

    return calculateFare(
      dto.pickup,
      dto.dropoff,
      readPricingConfig(this.config),
      route,
    );
  }

  async createRide(userId: string, dto: CreateRideInput): Promise<Ride> {
    const route = await this.routing.route(dto.pickup, dto.dropoff);
    const estimate = calculateFare(
      dto.pickup,
      dto.dropoff,
      readPricingConfig(this.config),
      route,
    );

    const ride = await this.prisma.$transaction(async (tx) => {
      // Serialize create attempts for this rider across API instances so two
      // concurrent requests cannot both pass the active-ride check.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;

      await this.expireStaleRequests(tx, userId);

      const activeRide = await tx.ride.findFirst({
        where: {
          riderId: userId,
          status: { in: [...ACTIVE_RIDE_STATUSES] },
        },
        select: { id: true },
      });

      if (activeRide) {
        throw new DomainException(
          409,
          "RIDE_ALREADY_ACTIVE",
          "You already have an active ride",
        );
      }

      return tx.ride.create({
        data: {
          riderId: userId,
          status: "REQUESTED",
          paymentMethod: dto.paymentMethod,
          currency: estimate.currency,
          pickupLatitude: dto.pickup.latitude,
          pickupLongitude: dto.pickup.longitude,
          pickupAddress: dto.pickup.address,
          dropoffLatitude: dto.dropoff.latitude,
          dropoffLongitude: dto.dropoff.longitude,
          dropoffAddress: dto.dropoff.address,
          estimatedDistance: estimate.estimatedDistance,
          estimatedDuration: estimate.estimatedDuration,
          estimatedFare:
            dto.fare !== undefined
              ? dto.fare.toFixed(2)
              : estimate.estimatedFare,
          surgeMultiplier: estimate.surgeMultiplier,
        },
        include: driverRideInclude,
      });
    });

    return mapRide(ride);
  }

  async updateFare(
    userId: string,
    rideId: string,
    dto: UpdateRideFareInput,
  ): Promise<Ride> {
    const ride = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.ride.findFirst({
        where: { id: rideId, riderId: userId },
        select: { status: true },
      });

      if (!existing) {
        throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
      }

      if (existing.status !== "REQUESTED") {
        throw new DomainException(
          409,
          "INVALID_RIDE_STATUS",
          "The fare can no longer be changed",
        );
      }

      const updated = await tx.ride.updateMany({
        where: { id: rideId, riderId: userId, status: "REQUESTED" },
        data: { estimatedFare: dto.fare.toFixed(2) },
      });

      if (updated.count === 0) {
        throw new DomainException(
          409,
          "INVALID_RIDE_STATUS",
          "The fare can no longer be changed",
        );
      }

      return tx.ride.findUniqueOrThrow({
        where: { id: rideId },
        include: driverRideInclude,
      });
    });

    return mapRide(ride);
  }

  async cancelRide(userId: string, rideId: string): Promise<Ride> {
    const ride = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.ride.findFirst({
        where: { id: rideId, riderId: userId },
        select: { status: true, driverId: true },
      });

      if (!existing) {
        throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
      }

      if (
        existing.status !== "REQUESTED" &&
        existing.status !== "ACCEPTED"
      ) {
        throw new DomainException(
          409,
          "INVALID_RIDE_STATUS",
          "This ride can no longer be cancelled",
        );
      }

      const updated = await tx.ride.updateMany({
        where: {
          id: rideId,
          riderId: userId,
          status: { in: ["REQUESTED", "ACCEPTED"] },
        },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancellationReason: "RIDER_CANCELLED",
        },
      });

      if (updated.count === 0) {
        throw new DomainException(
          409,
          "INVALID_RIDE_STATUS",
          "This ride can no longer be cancelled",
        );
      }

      if (existing.driverId) {
        const driver = await tx.driver.findUnique({
          where: { id: existing.driverId },
          select: { isOnline: true },
        });

        if (driver) {
          await tx.driver.update({
            where: { id: existing.driverId },
            data: { isAvailable: driver.isOnline },
          });
        }
      }

      return tx.ride.findUniqueOrThrow({
        where: { id: rideId },
        include: driverRideInclude,
      });
    });

    return mapRide(ride);
  }

  async acceptRide(
    userId: string,
    rideId: string,
    expectedFare?: number,
  ): Promise<Ride> {
    const ride = await this.prisma.$transaction(async (tx) => {
      const driver = await this.requireAvailableDriver(tx, userId);

      // Serialize this driver's accept attempts across API instances. The
      // conditional availability update below is the second guard against two
      // requests both claiming a ride for the same driver.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`driver:${driver.id}`}))`;

      const currentDriver = await this.requireAvailableDriver(tx, userId);
      const activeRide = await tx.ride.findFirst({
        where: {
          driverId: currentDriver.id,
          status: { in: ["ACCEPTED", "IN_PROGRESS"] },
        },
        select: { id: true },
      });

      if (activeRide) {
        throw new DomainException(
          409,
          "DRIVER_NOT_AVAILABLE",
          "You already have an active ride",
        );
      }

      const requestedRide = await tx.ride.findUnique({
        where: { id: rideId },
        select: {
          id: true,
          status: true,
          driverId: true,
          estimatedFare: true,
        },
      });

      if (!requestedRide) {
        throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
      }

      const offer = await tx.rideOffer.findUnique({
        where: {
          rideId_driverId: { rideId, driverId: currentDriver.id },
        },
      });

      if (offer) {
        if (
          expectedFare === undefined ||
          !offer.fareAtOffer.equals(expectedFare) ||
          !requestedRide.estimatedFare.equals(expectedFare)
        ) {
          throw new DomainException(
            409,
            "RIDE_OFFER_CHANGED",
            "The fare changed. Review the new offer before accepting.",
          );
        }

        if (offer.resolution) {
          throw new DomainException(
            409,
            "RIDE_OFFER_UNAVAILABLE",
            "This ride offer is no longer available",
          );
        }

        if (offer.expiresAt <= new Date()) {
          throw new DomainException(
            409,
            "RIDE_OFFER_EXPIRED",
            "This ride offer has expired",
          );
        }
      }

      const reserved = await tx.driver.updateMany({
        where: {
          id: currentDriver.id,
          isOnline: true,
          isAvailable: true,
        },
        data: { isAvailable: false },
      });

      if (reserved.count === 0) {
        throw new DomainException(
          409,
          "DRIVER_NOT_AVAILABLE",
          "Driver is not available to accept a ride",
        );
      }

      if (
        requestedRide.status !== "REQUESTED" ||
        requestedRide.driverId !== null
      ) {
        throw new DomainException(
          409,
          "RIDE_NOT_AVAILABLE",
          "This ride is no longer available",
        );
      }

      const accepted = await tx.ride.updateMany({
        where: { id: rideId, status: "REQUESTED", driverId: null },
        data: {
          driverId: currentDriver.id,
          status: "ACCEPTED",
          acceptedAt: new Date(),
        },
      });

      if (accepted.count === 0) {
        throw new DomainException(
          409,
          "RIDE_NOT_AVAILABLE",
          "This ride is no longer available",
        );
      }

      if (offer) {
        await tx.rideOffer.update({
          where: { id: offer.id },
          data: { resolution: "ACCEPTED", resolvedAt: new Date() },
        });
      }

      return tx.ride.findUniqueOrThrow({
        where: { id: rideId },
        include: driverRideInclude,
      });
    });

    return mapRide(ride);
  }

  async openOffer(userId: string, rideId: string): Promise<RideOfferWindow> {
    return this.prisma.$transaction(async (tx) => {
      const driver = await this.requireAvailableDriver(tx, userId);

      // Serialize offer windows for this driver so multiple tabs cannot race
      // the same ride into two different deadlines.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`driver:${driver.id}`}))`;

      const ride = await tx.ride.findUnique({
        where: { id: rideId },
        select: {
          id: true,
          status: true,
          driverId: true,
          estimatedFare: true,
        },
      });

      if (!ride) {
        throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
      }

      if (ride.status !== "REQUESTED" || ride.driverId !== null) {
        throw new DomainException(
          409,
          "RIDE_NOT_AVAILABLE",
          "This ride is no longer available",
        );
      }

      const existing = await tx.rideOffer.findUnique({
        where: {
          rideId_driverId: { rideId, driverId: driver.id },
        },
      });
      const currentFare = ride.estimatedFare;

      if (existing && existing.fareAtOffer.equals(currentFare)) {
        if (existing.resolution) {
          throw new DomainException(
            409,
            "RIDE_OFFER_UNAVAILABLE",
            "This ride offer is no longer available",
          );
        }

        return mapRideOfferWindow(existing);
      }

      const now = new Date();
      const expiresAt = new Date(now.getTime() + RIDE_OFFER_WINDOW_MS);

      if (existing) {
        const updated = await tx.rideOffer.update({
          where: { id: existing.id },
          data: {
            fareAtOffer: currentFare,
            shownAt: now,
            expiresAt,
            resolution: null,
            resolvedAt: null,
          },
        });

        return mapRideOfferWindow(updated);
      }

      const created = await tx.rideOffer.create({
        data: {
          rideId,
          driverId: driver.id,
          fareAtOffer: currentFare,
          shownAt: now,
          expiresAt,
        },
      });

      return mapRideOfferWindow(created);
    });
  }

  async declineOffer(
    userId: string,
    rideId: string,
    reason: DeclineRideOfferInput["reason"],
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const driver = await this.requireDriverId(tx, userId);
      const ride = await tx.ride.findUnique({
        where: { id: rideId },
        select: { id: true, estimatedFare: true },
      });

      if (!ride) {
        throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
      }

      const offer = await tx.rideOffer.findUnique({
        where: {
          rideId_driverId: { rideId, driverId: driver.id },
        },
      });

      if (!offer) {
        throw new DomainException(
          404,
          "RIDE_OFFER_NOT_FOUND",
          "Ride offer not found",
        );
      }

      if (offer.resolution || !offer.fareAtOffer.equals(ride.estimatedFare)) {
        return;
      }

      await tx.rideOffer.update({
        where: { id: offer.id },
        data: { resolution: reason, resolvedAt: new Date() },
      });
    });
  }

  async arriveRide(userId: string, rideId: string): Promise<Ride> {
    const ride = await this.prisma.$transaction(async (tx) => {
      const driver = await this.requireDriverId(tx, userId);
      const existing = await tx.ride.findUnique({
        where: { id: rideId },
        select: {
          id: true,
          driverId: true,
          status: true,
          arrivedAt: true,
        },
      });

      if (!existing) {
        throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
      }

      if (
        existing.status !== "ACCEPTED" ||
        existing.driverId !== driver.id
      ) {
        throw new DomainException(
          409,
          "INVALID_RIDE_STATUS",
          "This ride cannot be marked as arrived",
        );
      }

      if (!existing.arrivedAt) {
        await tx.ride.updateMany({
          where: {
            id: rideId,
            driverId: driver.id,
            status: "ACCEPTED",
            arrivedAt: null,
          },
          data: { arrivedAt: new Date() },
        });
      }

      return tx.ride.findUniqueOrThrow({
        where: { id: rideId },
        include: driverRideInclude,
      });
    });

    return mapRide(ride);
  }

  async startRide(userId: string, rideId: string): Promise<Ride> {
    const ride = await this.prisma.$transaction(async (tx) => {
      const driver = await this.requireDriverId(tx, userId);
      const existing = await tx.ride.findUnique({
        where: { id: rideId },
        select: {
          id: true,
          driverId: true,
          status: true,
          arrivedAt: true,
        },
      });

      if (!existing) {
        throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
      }

      if (
        existing.status !== "ACCEPTED" ||
        existing.driverId !== driver.id
      ) {
        throw new DomainException(
          409,
          "INVALID_RIDE_STATUS",
          "This ride cannot be started",
        );
      }

      if (!existing.arrivedAt) {
        throw new DomainException(
          409,
          "ARRIVAL_REQUIRED",
          "Mark arrival at pickup before starting the ride",
        );
      }

      const started = await tx.ride.updateMany({
        where: {
          id: rideId,
          driverId: driver.id,
          status: "ACCEPTED",
          arrivedAt: { not: null },
        },
        data: { status: "IN_PROGRESS", startedAt: new Date() },
      });

      if (started.count === 0) {
        throw new DomainException(
          409,
          "INVALID_RIDE_STATUS",
          "This ride cannot be started",
        );
      }

      return tx.ride.findUniqueOrThrow({
        where: { id: rideId },
        include: driverRideInclude,
      });
    });

    return mapRide(ride);
  }

  async completeRide(
    userId: string,
    rideId: string,
    dto: CompleteRideInput,
  ): Promise<RideCompletionResponse> {
    return this.prisma.$transaction(async (tx) => {
      const driver = await this.requireDriverId(tx, userId);
      const existing = await tx.ride.findUnique({
        where: { id: rideId },
        select: {
          id: true,
          riderId: true,
          driverId: true,
          status: true,
          currency: true,
          paymentMethod: true,
          estimatedFare: true,
        },
      });

      if (!existing) {
        throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
      }

      if (
        existing.status !== "IN_PROGRESS" ||
        existing.driverId !== driver.id
      ) {
        throw new DomainException(
          409,
          "INVALID_RIDE_STATUS",
          "This ride cannot be completed",
        );
      }

      // The accepted offer is the agreed fare. Actual distance and duration are
      // retained for reporting, but do not silently change the rider's price.
      const finalFare = existing.estimatedFare;
      const commission = finalFare
        .mul(readCommissionRate(this.config))
        .toDecimalPlaces(2);
      const driverEarnings = finalFare.minus(commission);

      const completed = await tx.ride.updateMany({
        where: {
          id: rideId,
          driverId: driver.id,
          status: "IN_PROGRESS",
        },
        data: {
          status: "COMPLETED",
          actualDistance: dto.actualDistance,
          actualDuration: dto.actualDuration,
          finalFare,
          completedAt: new Date(),
        },
      });

      if (completed.count === 0) {
        throw new DomainException(
          409,
          "INVALID_RIDE_STATUS",
          "This ride cannot be completed",
        );
      }

      const payment = await tx.payment.create({
        data: {
          rideId,
          riderId: existing.riderId,
          driverId: driver.id,
          amount: finalFare,
          currency: existing.currency,
          commission,
          driverEarnings,
          method: existing.paymentMethod,
          status: "PENDING",
        },
      });

      await tx.driver.update({
        where: { id: driver.id },
        data: {
          totalRides: { increment: 1 },
          isAvailable: driver.isOnline,
        },
      });

      const ride = await tx.ride.findUniqueOrThrow({
        where: { id: rideId },
        include: driverRideInclude,
      });

      return { ride: mapRide(ride), payment: mapPayment(payment) };
    });
  }

  async getActiveRide(user: AuthUser): Promise<ActiveRideResponse> {
    let where: Prisma.RideWhereInput;

    if (user.role === "RIDER") {
      await this.expireStaleRequests(this.prisma, user.id);
      const completedSince = new Date(Date.now() - COMPLETED_RIDE_VISIBLE_MS);
      where = {
        riderId: user.id,
        OR: [
          { status: { in: [...ACTIVE_RIDE_STATUSES] } },
          { status: "COMPLETED", completedAt: { gte: completedSince } },
        ],
      };
    } else {
      const driver = await this.prisma.driver.findUnique({
        where: { userId: user.id },
        select: { id: true },
      });

      if (!driver) {
        return { ride: null };
      }

      where = {
        driverId: driver.id,
        status: { in: [...ACTIVE_RIDE_STATUSES] },
      };
    }

    const ride = await this.prisma.ride.findFirst({
      where,
      orderBy: { requestedAt: "desc" },
      include: driverRideInclude,
    });

    return { ride: ride ? mapRide(ride) : null };
  }

  async getDriverLocation(
    userId: string,
    rideId: string,
  ): Promise<DriverLocationResponse> {
    const ride = await this.prisma.ride.findFirst({
      where: {
        id: rideId,
        riderId: userId,
        status: { in: ["ACCEPTED", "IN_PROGRESS"] },
      },
      select: {
        driver: {
          select: {
            currentLatitude: true,
            currentLongitude: true,
            lastLocationUpdate: true,
          },
        },
      },
    });

    if (!ride) {
      throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
    }

    const driver = ride.driver;

    if (
      !driver ||
      driver.currentLatitude === null ||
      driver.currentLongitude === null ||
      driver.lastLocationUpdate === null
    ) {
      return { location: null };
    }

    return {
      location: {
        latitude: driver.currentLatitude.toNumber(),
        longitude: driver.currentLongitude.toNumber(),
        updatedAt: driver.lastLocationUpdate.toISOString(),
      },
    };
  }

  private async requireDriverId(
    client: Pick<Prisma.TransactionClient, "driver">,
    userId: string,
  ) {
    const driver = await client.driver.findUnique({
      where: { userId },
      select: { id: true, isOnline: true },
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

  private async requireAvailableDriver(
    client: Pick<Prisma.TransactionClient, "driver">,
    userId: string,
  ) {
    const driver = await client.driver.findUnique({
      where: { userId },
      select: {
        id: true,
        isOnline: true,
        isAvailable: true,
        vehicle: { select: { approvalStatus: true } },
      },
    });

    if (!driver) {
      throw new DomainException(
        404,
        "DRIVER_PROFILE_NOT_FOUND",
        "Driver profile not found",
      );
    }

    if (
      !driver.isOnline ||
      !driver.isAvailable ||
      driver.vehicle?.approvalStatus !== "APPROVED"
    ) {
      throw new DomainException(
        409,
        "DRIVER_NOT_AVAILABLE",
        "Driver is not available to accept a ride",
      );
    }

    return driver;
  }

  private async expireStaleRequests(
    client: RideClient,
    riderId?: string,
  ): Promise<void> {
    const ttlSeconds = this.readRequestTtlSeconds();
    const cutoff = new Date(Date.now() - ttlSeconds * 1000);

    await client.ride.updateMany({
      where: {
        status: "REQUESTED",
        requestedAt: { lt: cutoff },
        ...(riderId ? { riderId } : {}),
      },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancellationReason: "NO_DRIVER_FOUND",
      },
    });
  }

  private readRequestTtlSeconds(): number {
    const raw = this.config.get<string | number>("RIDE_REQUEST_TTL_SECONDS");

    if (
      raw === undefined ||
      raw === null ||
      (typeof raw === "string" && raw.trim() === "")
    ) {
      return 300;
    }

    const value = Number(raw);

    return Number.isFinite(value) && value >= 0 ? value : 300;
  }
}
