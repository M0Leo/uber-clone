import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { AuthUser } from "../auth/types/auth-user.type";
import { DomainException } from "../common/exceptions/domain.exception";
import { DispatchService } from "../dispatch/dispatch.service";
import { DRIVER_HEARTBEAT_STALE_MS } from "../dispatch/dispatch.constants";
import { DriverLocationService } from "../dispatch/driver-location.service";
import { mapPayment, mapRide } from "../drivers/driver.mapper";
import {
  driverRideInclude,
  type DriverRideRow,
} from "../drivers/driver.select";
import type { Paginated, Rating, Ride } from "../drivers/drivers.types";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import type {
  CompleteRideInput,
  CreateRideInput,
  DeclineRideOfferInput,
  EstimateRideInput,
  RateRideInput,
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
  ArrivalRouteResponse,
  DriverLocationResponse,
  FareEstimate,
  MapCoordinates,
  NearbyDriversResponse,
  RideCompletionResponse,
} from "./rides.types";
import { RoutingService } from "./routing.service";

const ACTIVE_RIDE_STATUSES = ["REQUESTED", "ACCEPTED", "IN_PROGRESS"] as const;
const RIDE_HISTORY_STATUSES = ["COMPLETED", "CANCELLED"] as const;
const COMPLETED_RIDE_VISIBLE_MS = 60 * 1000;
const NEARBY_DRIVER_RADIUS_KM = 3;
const NEARBY_DRIVER_LIMIT = 20;

type RideClient = Pick<Prisma.TransactionClient, "ride">;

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
    private readonly dispatch: DispatchService,
    private readonly locations: DriverLocationService,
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

    const { ride, expiredRides } = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;

      const expiredRides = await this.expireStaleRequests(tx, userId);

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

      const ride = await tx.ride.create({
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

      return { ride, expiredRides };
    });

    this.emitRideCancelled(expiredRides);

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
      this.realtime.emitOfferClosed(result.offerDriverId, {
        rideId,
        reason: "FARE_CHANGED",
      });
    }

    this.realtime.emitRideUpdated(result.ride.riderId, null, {
      rideId,
      status: "REQUESTED",
    });
    this.realtime.emitRideSearching(result.ride.riderId, { rideId });

    void this.dispatch.dispatchRide(rideId).catch((error) => {
      this.logger.error(
        `Dispatch after fare change failed for ride ${rideId}`,
        error,
      );
    });

    return mapRide(result.ride);
  }

  async cancelRide(user: AuthUser, rideId: string): Promise<Ride> {
    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.ride.findFirst({
        where: { id: rideId },
        select: {
          status: true,
          riderId: true,
          driverId: true,
          driver: { select: { userId: true } },
        },
      });

      if (!existing) {
        throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
      }

      const isRider = existing.riderId === user.id;
      const isAssignedDriver =
        existing.driver?.userId === user.id ||
        (user.role === "DRIVER" && existing.driverId !== null);

      let actorIsDriver = false;
      if (isRider) {
        actorIsDriver = false;
      } else if (user.role === "DRIVER") {
        const driver = await tx.driver.findUnique({
          where: { userId: user.id },
          select: { id: true },
        });
        actorIsDriver = driver?.id === existing.driverId;
      }

      if (!isRider && !actorIsDriver) {
        throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
      }

      const allowedStatuses: readonly ("REQUESTED" | "ACCEPTED")[] =
        actorIsDriver ? ["ACCEPTED"] : ["REQUESTED", "ACCEPTED"];

      if (!allowedStatuses.includes(existing.status as "REQUESTED" | "ACCEPTED")) {
        throw new DomainException(
          409,
          "INVALID_RIDE_STATUS",
          "This ride can no longer be cancelled",
        );
      }

      let assignedDriverId: string | null = null;
      let driver: {
        status: "OFFLINE" | "IDLE" | "BUSY";
        currentLatitude: Prisma.Decimal | null;
        currentLongitude: Prisma.Decimal | null;
      } | null = null;

      if (existing.status === "ACCEPTED" && existing.driverId) {
        assignedDriverId = existing.driverId;
        driver = await tx.driver.findUnique({
          where: { id: existing.driverId },
          select: {
            status: true,
            currentLatitude: true,
            currentLongitude: true,
          },
        });
      }

      const offer = await tx.rideOffer.findFirst({
        where: { rideId, resolution: null },
        select: { id: true, driverId: true },
      });

      const cancellationReason = actorIsDriver
        ? "DRIVER_CANCELLED"
        : "RIDER_CANCELLED";

      const updated = await tx.ride.updateMany({
        where: {
          id: rideId,
          riderId: existing.riderId,
          status: existing.status,
          driverId: existing.driverId,
        },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancellationReason,
          cancelledById: user.id,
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

      if (assignedDriverId && driver?.status !== "OFFLINE") {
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
          assignedDriverId && driver && driver.status !== "OFFLINE"
            ? {
                id: assignedDriverId,
                currentLatitude: driver.currentLatitude,
                currentLongitude: driver.currentLongitude,
              }
            : null,
      };
    });

    if (
      result.idleDriver &&
      result.idleDriver.currentLatitude !== null &&
      result.idleDriver.currentLongitude !== null
    ) {
      try {
        await this.locations.upsert(
          result.idleDriver.id,
          result.idleDriver.currentLatitude.toNumber(),
          result.idleDriver.currentLongitude.toNumber(),
        );
      } catch (error) {
        this.logger.error(
          `Location index update failed after cancelling ride ${rideId} for driver ${result.idleDriver.id}`,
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
          where: {
            id: driver.id,
            status: "IDLE",
            lastHeartbeatAt: {
              gte: new Date(Date.now() - DRIVER_HEARTBEAT_STALE_MS),
            },
          },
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
      await this.locations.remove(driver.id);
    } catch (error) {
      // Postgres is authoritative. A Redis outage must not turn a committed
      // acceptance into a client-visible failure; the scheduler reconciles it.
      this.logger.error(
        `Location index cleanup failed after accepting ride ${rideId} for driver ${driver.id}`,
        error,
      );
    }

    this.realtime.emitRideUpdated(ride.riderId, driver.id, {
      rideId,
      status: "ACCEPTED",
    });

    return mapRide(ride);
  }

  async declineOffer(
    userId: string,
    rideId: string,
    reason: DeclineRideOfferInput["reason"],
  ): Promise<void> {
    const driver = await this.requireDriverId(this.prisma, userId);
    const offer = await this.prisma.rideOffer.findUnique({
      where: { rideId_driverId: { rideId, driverId: driver.id } },
      select: { id: true, resolution: true, ride: { select: { riderId: true } } },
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

    this.realtime.emitRideSearching(offer.ride.riderId, { rideId });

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
          riderId: true,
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

    this.realtime.emitRideUpdated(ride.riderId, ride.driverId, {
      rideId,
      status: "ACCEPTED",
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
          riderId: true,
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

    this.realtime.emitRideUpdated(ride.riderId, ride.driverId, {
      rideId,
      status: "IN_PROGRESS",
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

      if (existing.paymentMethod === "STRIPE") {
        await tx.outboxEvent.create({
          data: {
            eventKey: `payment:${payment.id}:charge`,
            type: "payment.charge",
            payload: { paymentId: payment.id, rideId },
          },
        });
      }

      await tx.driver.update({
        where: { id: driver.id },
        data: {
          totalRides: { increment: 1 },
          ...(driver.status !== "OFFLINE"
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
      result.driver.status !== "OFFLINE" &&
      result.driver.currentLatitude !== null &&
      result.driver.currentLongitude !== null
    ) {
      try {
        await this.locations.upsert(
          result.driver.id,
          result.driver.currentLatitude.toNumber(),
          result.driver.currentLongitude.toNumber(),
        );
      } catch (error) {
        this.logger.error(
          `Location index update failed after completing ride ${rideId} for driver ${result.driver.id}`,
          error,
        );
      }
    }

    this.realtime.emitRideUpdated(
      result.ride.riderId,
      result.driver.id,
      { rideId, status: "COMPLETED" },
    );

    this.realtime.emitPaymentUpdated(
      result.ride.riderId,
      result.driver.id,
      {
        paymentId: result.payment.id,
        rideId,
        status: result.payment.status,
      },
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
      const expiredRides = await this.expireStaleRequests(this.prisma, user.id);
      this.emitRideCancelled(expiredRides);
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

    const dispatchState = ride?.status === "REQUESTED" ? "SEARCHING" : null;

    return { ride: ride ? mapRide(ride) : null, dispatchState };
  }

  async getRide(user: AuthUser, rideId: string): Promise<Ride> {
    const where: Prisma.RideWhereInput =
      user.role === "ADMIN"
        ? { id: rideId }
        : {
            id: rideId,
            OR: [
              { riderId: user.id },
              { driver: { userId: user.id } },
            ],
          };

    const ride = await this.prisma.ride.findFirst({
      where,
      include: driverRideInclude,
    });

    if (!ride) {
      throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
    }

    return mapRide(ride);
  }

  async rateRide(
    userId: string,
    rideId: string,
    dto: RateRideInput,
  ): Promise<Rating> {
    try {
      const rating = await this.prisma.$transaction(async (tx) => {
        const ride = await tx.ride.findFirst({
          where: { id: rideId, riderId: userId },
          select: { id: true, status: true, driverId: true },
        });

        if (!ride) {
          throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
        }

        if (ride.status !== "COMPLETED" || !ride.driverId) {
          throw new DomainException(
            409,
            "INVALID_RIDE_STATUS",
            "This ride cannot be rated",
          );
        }

        const feedback = dto.feedback?.trim() || null;
        const created = await tx.ratings.create({
          data: {
            rideId: ride.id,
            riderId: userId,
            driverId: ride.driverId,
            rating: dto.rating,
            feedback,
          },
        });

        const average = await tx.ratings.aggregate({
          where: { driverId: ride.driverId },
          _avg: { rating: true },
        });

        await tx.driver.update({
          where: { id: ride.driverId },
          data: {
            rating: average._avg.rating ?? new Prisma.Decimal(0),
          },
        });

        await tx.ride.update({
          where: { id: ride.id },
          data: { rating: dto.rating, feedback },
        });

        return created;
      });

      return mapRating(rating);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new DomainException(
          409,
          "DUPLICATE_RATING",
          "This ride has already been rated",
        );
      }

      throw error;
    }
  }

  async getRideRating(user: AuthUser, rideId: string): Promise<Rating> {
    const where: Prisma.ratingsWhereInput =
      user.role === "ADMIN"
        ? { rideId }
        : {
            rideId,
            ride: {
              OR: [
                { riderId: user.id },
                { driver: { userId: user.id } },
              ],
            },
          };

    const rating = await this.prisma.ratings.findFirst({ where });

    if (!rating) {
      throw new DomainException(404, "RATING_NOT_FOUND", "Rating not found");
    }

    return mapRating(rating);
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

  async getArrivalRoute(
    userId: string,
    rideId: string,
    location: MapCoordinates,
  ): Promise<ArrivalRouteResponse> {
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

    const ride = await this.prisma.ride.findFirst({
      where: { id: rideId, driverId: driver.id },
      select: {
        status: true,
        arrivedAt: true,
        pickupLatitude: true,
        pickupLongitude: true,
        pickupAddress: true,
      },
    });

    if (!ride) {
      throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
    }

    if (ride.status !== "ACCEPTED" || ride.arrivedAt) {
      return { route: null };
    }

    const route = await this.routing.route(
      {
        latitude: location.latitude,
        longitude: location.longitude,
        address: "Driver location",
      },
      {
        latitude: ride.pickupLatitude.toNumber(),
        longitude: ride.pickupLongitude.toNumber(),
        address: ride.pickupAddress,
      },
    );

    return { route: route?.geometry ?? null };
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
    const candidates = await this.locations.nearby(
      latitude,
      longitude,
      NEARBY_DRIVER_LIMIT,
      NEARBY_DRIVER_RADIUS_KM,
    );

    if (candidates.length === 0) {
      return { drivers: [] };
    }

    const staleBefore = new Date(Date.now() - DRIVER_HEARTBEAT_STALE_MS);
    const drivers = await this.prisma.driver.findMany({
      where: {
        id: { in: candidates.map((candidate) => candidate.driverId) },
        status: "IDLE",
        isOnline: true,
        isAvailable: true,
        lastHeartbeatAt: { gte: staleBefore },
        currentLatitude: { not: null },
        currentLongitude: { not: null },
        vehicle: { is: { approvalStatus: "APPROVED" } },
        offers: { none: { resolution: null } },
      },
      select: {
        id: true,
        currentLatitude: true,
        currentLongitude: true,
        lastLocationUpdate: true,
      },
    });
    const driversById = new Map(drivers.map((driver) => [driver.id, driver]));

    const nearby = candidates.flatMap((candidate) => {
      const driver = driversById.get(candidate.driverId);

      if (
        !driver ||
        driver.currentLatitude === null ||
        driver.currentLongitude === null ||
        driver.lastLocationUpdate === null ||
        candidate.distanceKm > NEARBY_DRIVER_RADIUS_KM + 0.001
      ) {
        return [];
      }

      return [
        {
          driverId: driver.id,
          latitude: driver.currentLatitude.toNumber(),
          longitude: driver.currentLongitude.toNumber(),
          updatedAt: driver.lastLocationUpdate.toISOString(),
          distanceKm: candidate.distanceKm,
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
        status: true,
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

  private async expireStaleRequests(
    client: RideClient,
    riderId?: string,
  ): Promise<Array<{ id: string; riderId: string }>> {
    const ttlSeconds = this.readRequestTtlSeconds();
    const cutoff = new Date(Date.now() - ttlSeconds * 1000);
    const where = {
      status: "REQUESTED" as const,
      requestedAt: { lt: cutoff },
      ...(riderId ? { riderId } : {}),
    };

    const staleRides = await client.ride.findMany({
      where,
      select: { id: true, riderId: true },
    });

    if (staleRides.length === 0) {
      return [];
    }

    await client.ride.updateMany({
      where: { id: { in: staleRides.map((ride) => ride.id) } },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancellationReason: "NO_DRIVER_FOUND",
      },
    });

    return staleRides;
  }

  private emitRideCancelled(
    rides: Array<{ id: string; riderId: string }>,
  ): void {
    for (const ride of rides) {
      this.realtime.emitRideUpdated(ride.riderId, null, {
        rideId: ride.id,
        status: "CANCELLED",
      });
    }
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

type RatingRow = {
  id: string;
  rideId: string;
  riderId: string;
  driverId: string;
  rating: Prisma.Decimal;
  feedback: string | null;
  createdAt: Date;
};

function mapRating(rating: RatingRow): Rating {
  return {
    id: rating.id,
    rideId: rating.rideId,
    riderId: rating.riderId,
    driverId: rating.driverId,
    rating: rating.rating.toFixed(2),
    feedback: rating.feedback,
    createdAt: rating.createdAt.toISOString(),
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}
