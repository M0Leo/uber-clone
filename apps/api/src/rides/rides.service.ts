import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { AuthUser } from "../auth/types/auth-user.type";
import { CityService } from "../cities/city.service";
import { DomainException } from "../common/exceptions/domain.exception";
import { haversineKm } from "../common/geo";
import { DispatchService } from "../dispatch/dispatch.service";
import { PresenceService } from "../dispatch/presence.service";
import { mapPayment, mapRide } from "../drivers/driver.mapper";
import {
  driverRideInclude,
  type DriverRideRow,
} from "../drivers/driver.select";
import type { Paginated, Ride } from "../drivers/drivers.types";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import type {
  CompleteRideInput,
  CreateRideInput,
  DeclineRideOfferInput,
  EstimateRideInput,
  RideHistoryQuery,
  UpdateRideFareInput,
} from "./dto/ride.schemas";
import {
  calculateFare,
  readCommissionRate,
  readPricingConfig,
} from "./pricing";
import type {
  ActiveRideResponse,
  DriverLocationResponse,
  FareEstimate,
  NearbyDriversResponse,
  RideCompletionResponse,
  RideOfferWindow,
} from "./rides.types";
import { RoutingService } from "./routing.service";

const ACTIVE_RIDE_STATUSES = ["REQUESTED", "ACCEPTED", "IN_PROGRESS"] as const;
const RIDE_HISTORY_STATUSES = ["COMPLETED", "CANCELLED"] as const;
const COMPLETED_RIDE_VISIBLE_MS = 60 * 1000;
const RIDE_OFFER_WINDOW_MS = 15_000;
const NEARBY_DRIVER_RADIUS_KM = 3;
const NEARBY_DRIVER_LIMIT = 20;
const DRIVER_LOCATION_STALE_MS = 2 * 60 * 1000;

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

function rideHistoryPageMeta(
  page: number,
  limit: number,
  total: number,
): Paginated<Ride>["meta"] {
  return {
    page,
    limit,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

function rideHistoryDateRange(
  from?: string,
  to?: string,
): { gte?: Date; lte?: Date } | null {
  if (!from && !to) {
    return null;
  }

  return {
    ...(from ? { gte: new Date(from) } : {}),
    ...(to ? { lte: new Date(to) } : {}),
  };
}

function parseRideHistorySort(
  sort: string,
): Prisma.RideOrderByWithRelationInput {
  const [rawField, rawDirection] = sort.split(":");
  const field =
    rawField === "createdAt" || rawField === "status"
      ? rawField
      : "requestedAt";
  const direction = rawDirection === "asc" ? "asc" : "desc";

  return { [field]: direction } as Prisma.RideOrderByWithRelationInput;
}

function stringifyPrismaMeta(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => String(item)).join(",");
  }

  if (value === undefined || value === null) {
    return "";
  }

  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return String(value);
  }
}

/**
 * The partial unique indexes are the final guard against two accepts claiming
 * the same driver or ride. They should be unreachable behind the conditional
 * updates, but when Postgres wins the race we surface a conflict rather than a
 * 500. Unrelated unique violations are rethrown untouched.
 */
function mapAcceptUniqueConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    const meta = error.meta as
      | { target?: unknown; constraint?: unknown }
      | undefined;
    const identifiers = `${stringifyPrismaMeta(
      meta?.constraint,
    )} ${stringifyPrismaMeta(meta?.target)}`;

    // Check explicit index names first so the ride index is not mistaken for
    // the driver index by the field-name fallback.
    if (identifiers.includes("RideOffer_one_active_per_ride")) {
      throw new DomainException(
        409,
        "RIDE_NOT_AVAILABLE",
        "This ride is no longer available",
      );
    }

    if (
      identifiers.includes("Ride_one_active_per_driver") ||
      identifiers.includes("RideOffer_one_active_per_driver") ||
      identifiers.includes("driverId")
    ) {
      throw new DomainException(
        409,
        "DRIVER_NOT_AVAILABLE",
        "Driver is not available to accept a ride",
      );
    }

    if (identifiers.includes("rideId")) {
      throw new DomainException(
        409,
        "RIDE_NOT_AVAILABLE",
        "This ride is no longer available",
      );
    }
  }

  throw error;
}

@Injectable()
export class RidesService {
  private readonly logger = new Logger(RidesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly routing: RoutingService,
    private readonly cities: CityService,
    private readonly dispatch: DispatchService,
    private readonly presence: PresenceService,
    private readonly realtime: RealtimeGateway,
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
    const city = await this.cities.require(
      dto.pickup.latitude,
      dto.pickup.longitude,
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
          cityId: city.id,
          status: "REQUESTED",
          paymentMethod: dto.paymentMethod,
          currency: estimate.currency,
          pickupLatitude: dto.pickup.latitude,
          pickupLongitude: dto.pickup.longitude,
          pickupAddress: dto.pickup.address,
          dropoffLatitude: dto.dropoff.latitude,
          dropoffLongitude: dto.dropoff.longitude,
          dropoffAddress: dto.dropoff.address,
          routeGeometry: route?.geometry as Prisma.InputJsonValue | undefined,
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

    void this.dispatch.dispatchRide(ride.id).catch((error) => {
      this.logger.error(`Initial dispatch failed for ride ${ride.id}`, error);
    });

    return mapRide(ride);
  }

  async updateFare(
    userId: string,
    rideId: string,
    dto: UpdateRideFareInput,
  ): Promise<Ride> {
    const result = await this.prisma.$transaction(async (tx) => {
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
        data: { estimatedFare: dto.fare.toFixed(2), dispatchExhaustedAt: null },
      });

      if (updated.count === 0) {
        throw new DomainException(
          409,
          "INVALID_RIDE_STATUS",
          "The fare can no longer be changed",
        );
      }

      const offer = await tx.rideOffer.findFirst({
        where: { rideId, resolution: null },
        select: { id: true, driverId: true },
      });

      let releasedOfferDriverId: string | null = null;

      if (offer) {
        const resolved = await tx.rideOffer.updateMany({
          where: { id: offer.id, resolution: null },
          data: { resolution: "EXPIRED", resolvedAt: new Date() },
        });

        if (resolved.count > 0) {
          releasedOfferDriverId = offer.driverId;
        }
      }

      const ride = await tx.ride.findUniqueOrThrow({
        where: { id: rideId },
        include: driverRideInclude,
      });

      return { ride, offerDriverId: releasedOfferDriverId };
    });

    if (result.offerDriverId) {
      try {
        await this.presence.releaseOffer(result.offerDriverId, rideId);
      } catch (error) {
        this.logger.error(
          `Offer release failed after changing fare for ride ${rideId}`,
          error,
        );
      }

      this.realtime.emitOfferClosed(result.offerDriverId, {
        rideId,
        reason: "FARE_CHANGED",
      });
    }

    void this.dispatch.dispatchRide(rideId).catch((error) => {
      this.logger.error(
        `Dispatch after fare change failed for ride ${rideId}`,
        error,
      );
    });

    return mapRide(result.ride);
  }

  async cancelRide(userId: string, rideId: string): Promise<Ride> {
    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.ride.findFirst({
        where: { id: rideId, riderId: userId },
        select: { status: true, driverId: true },
      });

      if (!existing) {
        throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
      }

      if (existing.status !== "REQUESTED" && existing.status !== "ACCEPTED") {
        throw new DomainException(
          409,
          "INVALID_RIDE_STATUS",
          "This ride can no longer be cancelled",
        );
      }

      let assignedDriverId: string | null = null;
      let driver: {
        isOnline: boolean;
        cityId: string | null;
        currentLatitude: Prisma.Decimal | null;
        currentLongitude: Prisma.Decimal | null;
      } | null = null;

      if (existing.status === "ACCEPTED" && existing.driverId) {
        assignedDriverId = existing.driverId;
        driver = await tx.driver.findUnique({
          where: { id: existing.driverId },
          select: {
            isOnline: true,
            cityId: true,
            currentLatitude: true,
            currentLongitude: true,
          },
        });
      }

      const offer = await tx.rideOffer.findFirst({
        where: { rideId, resolution: null },
        select: { id: true, driverId: true },
      });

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

      let releasedOfferDriverId: string | null = null;

      if (offer) {
        const resolved = await tx.rideOffer.updateMany({
          where: { id: offer.id, resolution: null },
          data: { resolution: "EXPIRED", resolvedAt: new Date() },
        });

        if (resolved.count > 0) {
          releasedOfferDriverId = offer.driverId;
        }
      }

      if (assignedDriverId && driver?.isOnline) {
        await tx.driver.update({
          where: { id: assignedDriverId },
          data: { status: "IDLE", isOnline: true, isAvailable: true },
        });
      }

      const ride = await tx.ride.findUniqueOrThrow({
        where: { id: rideId },
        include: driverRideInclude,
      });

      return {
        ride,
        offerDriverId: releasedOfferDriverId,
        idleDriver:
          assignedDriverId && driver?.isOnline
            ? {
                id: assignedDriverId,
                cityId: driver.cityId,
                currentLatitude: driver.currentLatitude,
                currentLongitude: driver.currentLongitude,
              }
            : null,
      };
    });

    if (result.offerDriverId) {
      try {
        await this.presence.releaseOffer(result.offerDriverId, rideId);
      } catch (error) {
        this.logger.error(
          `Offer release failed after cancelling ride ${rideId}`,
          error,
        );
      }
    }

    if (
      result.idleDriver &&
      result.idleDriver.cityId &&
      result.idleDriver.currentLatitude !== null &&
      result.idleDriver.currentLongitude !== null
    ) {
      try {
        await this.presence.setIdle(
          result.idleDriver.id,
          result.idleDriver.cityId,
          result.idleDriver.currentLatitude.toNumber(),
          result.idleDriver.currentLongitude.toNumber(),
        );
      } catch (error) {
        this.logger.error(
          `Presence cleanup failed after cancelling ride ${rideId} for driver ${result.idleDriver.id}`,
          error,
        );
      }
    }

    if (result.offerDriverId) {
      this.realtime.emitOfferClosed(result.offerDriverId, {
        rideId,
        reason: "RIDE_CANCELLED",
      });
    }

    this.realtime.emitRideUpdated(
      result.ride.riderId,
      result.ride.driverId,
      { rideId, status: "CANCELLED" },
    );

    return mapRide(result.ride);
  }

  async acceptRide(
    userId: string,
    rideId: string,
    expectedFare?: number,
  ): Promise<Ride> {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      select: {
        id: true,
        status: true,
        cityId: true,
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
      driver.status !== "IDLE" ||
      driver.vehicle?.approvalStatus !== "APPROVED"
    ) {
      throw new DomainException(
        409,
        "DRIVER_NOT_AVAILABLE",
        "Driver is not available to accept a ride",
      );
    }

    let ride: DriverRideRow;

    try {
      // Postgres is the final authority. The conditional updates reserve the
      // driver, ride, and offer atomically; the partial unique indexes back
      // them up if two accepts still reach Postgres at the same time.
      ride = await this.prisma.$transaction(async (tx) => {
        const requestedRide = await tx.ride.findUnique({
          where: { id: rideId },
          select: {
            id: true,
            status: true,
            driverId: true,
            estimatedFare: true,
            cityId: true,
            riderId: true,
          },
        });

        if (!requestedRide) {
          throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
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

        const offer = await tx.rideOffer.findUnique({
          where: { rideId_driverId: { rideId, driverId: driver.id } },
        });

        if (!offer) {
          throw new DomainException(
            409,
            "RIDE_OFFER_NOT_FOUND",
            "Ride offer not found",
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

        const reservedDriver = await tx.driver.updateMany({
          where: { id: driver.id, status: "IDLE" },
          data: { status: "BUSY", isOnline: true, isAvailable: false },
        });

        if (reservedDriver.count === 0) {
          throw new DomainException(
            409,
            "DRIVER_NOT_AVAILABLE",
            "Driver is not available to accept a ride",
          );
        }

        const reservedRide = await tx.ride.updateMany({
          where: { id: rideId, status: "REQUESTED", driverId: null },
          data: {
            driverId: driver.id,
            status: "ACCEPTED",
            acceptedAt: new Date(),
            dispatchExhaustedAt: null,
          },
        });

        if (reservedRide.count === 0) {
          throw new DomainException(
            409,
            "RIDE_NOT_AVAILABLE",
            "This ride is no longer available",
          );
        }

        const resolved = await tx.rideOffer.updateMany({
          where: { id: offer.id, resolution: null },
          data: { resolution: "ACCEPTED", resolvedAt: new Date() },
        });

        if (resolved.count === 0) {
          throw new DomainException(
            409,
            "RIDE_OFFER_UNAVAILABLE",
            "This ride offer is no longer available",
          );
        }

        return tx.ride.findUniqueOrThrow({
          where: { id: rideId },
          include: driverRideInclude,
        });
      });
    } catch (error) {
      throw mapAcceptUniqueConflict(error);
    }

    try {
      await this.presence.acceptOffer(driver.id, rideId);
      if (driver.cityId) {
        await this.presence.removeFromGeo(driver.cityId, driver.id);
      }
    } catch (error) {
      // Postgres is authoritative. A Redis outage must not turn a committed
      // acceptance into a client-visible failure; the scheduler reconciles it.
      this.logger.error(
        `Presence cleanup failed after accepting ride ${rideId} for driver ${driver.id}`,
        error,
      );
    }

    this.realtime.emitRideUpdated(ride.riderId, driver.id, {
      rideId,
      status: "ACCEPTED",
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
    const driver = await this.requireDriverId(this.prisma, userId);
    const offer = await this.prisma.rideOffer.findUnique({
      where: { rideId_driverId: { rideId, driverId: driver.id } },
      select: { id: true, resolution: true },
    });

    if (!offer) {
      throw new DomainException(
        404,
        "RIDE_OFFER_NOT_FOUND",
        "Ride offer not found",
      );
    }

    const resolved = await this.dispatch.resolveOffer(offer.id, reason);
    if (!resolved) {
      return;
    }

    void this.dispatch.dispatchRide(rideId).catch((error) => {
      this.logger.error(`Dispatch after decline failed for ride ${rideId}`, error);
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

      if (existing.status !== "ACCEPTED" || existing.driverId !== driver.id) {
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

      if (existing.status !== "ACCEPTED" || existing.driverId !== driver.id) {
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
    const result = await this.prisma.$transaction(async (tx) => {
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
      const completedAt = new Date();
      const cashCollected = existing.paymentMethod === "CASH";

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
          completedAt,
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
          status: cashCollected ? "SUCCEEDED" : "PENDING",
          processedAt: cashCollected ? completedAt : null,
        },
      });

      await tx.driver.update({
        where: { id: driver.id },
        data: {
          totalRides: { increment: 1 },
          ...(driver.isOnline
            ? { status: "IDLE", isOnline: true, isAvailable: true }
            : { status: "OFFLINE", isOnline: false, isAvailable: false }),
        },
      });

      const ride = await tx.ride.findUniqueOrThrow({
        where: { id: rideId },
        include: driverRideInclude,
      });

      return { ride, payment, driver };
    });

    if (
      result.driver.isOnline &&
      result.driver.cityId &&
      result.driver.currentLatitude !== null &&
      result.driver.currentLongitude !== null
    ) {
      try {
        await this.presence.setIdle(
          result.driver.id,
          result.driver.cityId,
          result.driver.currentLatitude.toNumber(),
          result.driver.currentLongitude.toNumber(),
        );
      } catch (error) {
        this.logger.error(
          `Presence cleanup failed after completing ride ${rideId} for driver ${result.driver.id}`,
          error,
        );
      }
    }

    this.realtime.emitRideUpdated(
      result.ride.riderId,
      result.driver.id,
      { rideId, status: "COMPLETED" },
    );

    return { ride: mapRide(result.ride), payment: mapPayment(result.payment) };
  }

  async getRideHistory(
    userId: string,
    query: RideHistoryQuery,
  ): Promise<Paginated<Ride>> {
    const where: Prisma.RideWhereInput = {
      riderId: userId,
      status: query.status ?? { in: [...RIDE_HISTORY_STATUSES] },
    };
    const dateRange = rideHistoryDateRange(query.from, query.to);

    if (dateRange) {
      where.requestedAt = dateRange;
    }

    const [rides, total] = await Promise.all([
      this.prisma.ride.findMany({
        where,
        include: driverRideInclude,
        orderBy: parseRideHistorySort(query.sort ?? "requestedAt:desc"),
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.ride.count({ where }),
    ]);

    return {
      data: rides.map(mapRide),
      meta: rideHistoryPageMeta(query.page, query.limit, total),
    };
  }

  async retryDispatch(
    userId: string,
    rideId: string,
  ): Promise<ActiveRideResponse> {
    const updated = await this.prisma.ride.updateMany({
      where: { id: rideId, riderId: userId, status: "REQUESTED" },
      data: { dispatchExhaustedAt: null },
    });

    if (updated.count === 0) {
      throw new DomainException(
        409,
        "INVALID_RIDE_STATUS",
        "This ride is no longer searching",
      );
    }

    const ride = await this.prisma.ride.findUniqueOrThrow({
      where: { id: rideId },
      include: driverRideInclude,
    });

    this.realtime.emitRideSearching(ride.riderId, { rideId });

    void this.dispatch.dispatchRide(rideId).catch((error) => {
      this.logger.error(`Retry dispatch failed for ride ${rideId}`, error);
    });

    return { ride: mapRide(ride), dispatchState: "SEARCHING" };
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
        return { ride: null, dispatchState: null };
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

    const dispatchState =
      ride?.status === "REQUESTED"
        ? ride.dispatchExhaustedAt
          ? "NO_DRIVERS"
          : "SEARCHING"
        : null;

    return { ride: ride ? mapRide(ride) : null, dispatchState };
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

  async getNearbyDrivers(
    userId: string,
    rideId: string,
  ): Promise<NearbyDriversResponse> {
    const ride = await this.prisma.ride.findFirst({
      where: {
        id: rideId,
        riderId: userId,
        status: "REQUESTED",
      },
      select: {
        pickupLatitude: true,
        pickupLongitude: true,
      },
    });

    if (!ride) {
      throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
    }

    const latitude = ride.pickupLatitude.toNumber();
    const longitude = ride.pickupLongitude.toNumber();
    const latitudeDelta = NEARBY_DRIVER_RADIUS_KM / 111.32;
    const longitudeDelta =
      NEARBY_DRIVER_RADIUS_KM /
      (111.32 * Math.max(Math.cos((latitude * Math.PI) / 180), 0.0001));
    const staleBefore = new Date(Date.now() - DRIVER_LOCATION_STALE_MS);

    const drivers = await this.prisma.driver.findMany({
      where: {
        isOnline: true,
        isAvailable: true,
        currentLatitude: {
          not: null,
          gte: latitude - latitudeDelta,
          lte: latitude + latitudeDelta,
        },
        currentLongitude: {
          not: null,
          gte: longitude - longitudeDelta,
          lte: longitude + longitudeDelta,
        },
        lastLocationUpdate: { gte: staleBefore },
      },
      select: {
        id: true,
        currentLatitude: true,
        currentLongitude: true,
        lastLocationUpdate: true,
      },
    });

    const nearby = drivers.flatMap((driver) => {
      if (
        driver.currentLatitude === null ||
        driver.currentLongitude === null ||
        driver.lastLocationUpdate === null ||
        driver.lastLocationUpdate < staleBefore
      ) {
        return [];
      }

      const driverLatitude = driver.currentLatitude.toNumber();
      const driverLongitude = driver.currentLongitude.toNumber();
      const distanceKm = haversineKm(
        latitude,
        longitude,
        driverLatitude,
        driverLongitude,
      );

      if (distanceKm > NEARBY_DRIVER_RADIUS_KM + 0.001) {
        return [];
      }

      return [
        {
          driverId: driver.id,
          latitude: driverLatitude,
          longitude: driverLongitude,
          updatedAt: driver.lastLocationUpdate.toISOString(),
          distanceKm,
        },
      ];
    });

    return {
      drivers: nearby
        .sort((left, right) => left.distanceKm - right.distanceKm)
        .slice(0, NEARBY_DRIVER_LIMIT)
        .map(({ driverId, latitude, longitude, updatedAt }) => ({
          driverId,
          latitude,
          longitude,
          updatedAt,
        })),
    };
  }

  private async requireDriverId(
    client: Pick<Prisma.TransactionClient, "driver">,
    userId: string,
  ) {
    const driver = await client.driver.findUnique({
      where: { userId },
      select: {
        id: true,
        isOnline: true,
        cityId: true,
        currentLatitude: true,
        currentLongitude: true,
      },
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
