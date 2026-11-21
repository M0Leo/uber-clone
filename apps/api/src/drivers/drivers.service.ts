import { Injectable, Logger } from "@nestjs/common";
import { haversineKm } from "../common/geo";
import { DomainException } from "../common/exceptions/domain.exception";
import { DispatchService } from "../dispatch/dispatch.service";
import { DriverLocationService } from "../dispatch/driver-location.service";
import { Prisma } from "../generated/prisma/client";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import type { PaymentStatus, RideStatus } from "../generated/prisma/enums";
import { PrismaService } from "../prisma/prisma.service";
import {
  mapDriverPublicProfile,
  mapPlace,
  mapPublicUser,
  mapRide,
} from "./driver.mapper";
import {
  driverProfileInclude,
  driverPublicInclude,
  driverRideInclude,
  type DriverProfileRow,
} from "./driver.select";
import type { CreateDriverInput } from "./dto/create-driver.schema";
import type {
  DriverRidesQuery,
  EarningsQuery,
  PaginationQuery,
  RideRequestsQuery,
} from "./dto/driver-query.schemas";
import type { UpdateDriverLocationInput } from "./dto/update-location.schema";
import type { UpdateDriverStatusInput } from "./dto/update-status.schema";
import type { UpdateDriverInput } from "./dto/update-driver.schema";
import type {
  ApiVehicle,
  DriverLocation,
  DriverOfferResponse,
  DriverProfile,
  DriverPublicProfile,
  EarningsPeriod,
  EarningsSummary,
  PageMeta,
  Paginated,
  Rating,
  Ride,
  RideRequestSummary,
} from "./drivers.types";

type RatingRow = {
  id: string;
  rideId: string;
  riderId: string;
  driverId: string;
  rating: Prisma.Decimal;
  feedback: string | null;
  createdAt: Date;
};

type EarningsPayment = {
  rideId: string;
  amount: Prisma.Decimal;
  commission: Prisma.Decimal;
  driverEarnings: Prisma.Decimal;
  currency: string;
  processedAt: Date | null;
  createdAt: Date;
};

type RideRequestRow = {
  id: string;
  pickupLatitude: Prisma.Decimal;
  pickupLongitude: Prisma.Decimal;
  pickupAddress: string;
  dropoffLatitude: Prisma.Decimal;
  dropoffLongitude: Prisma.Decimal;
  dropoffAddress: string;
  estimatedDistance: Prisma.Decimal;
  estimatedDuration: number;
  estimatedFare: Prisma.Decimal;
  requestedAt: Date;
};

type PendingOffer = {
  id: string;
  rideId: string;
  ride: { riderId: string; status: RideStatus; driverId: string | null };
};

type UpdateStatusResult =
  | {
      offline: true;
      updated: DriverProfileRow;
      openOffer: PendingOffer | null;
    }
  | {
      offline: false;
      updated: DriverProfileRow;
      latitude: number;
      longitude: number;
      nextStatus: "IDLE" | "BUSY";
    };

@Injectable()
export class DriversService {
  private readonly logger = new Logger(DriversService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly locations: DriverLocationService,
    private readonly realtime: RealtimeGateway,
    private readonly dispatch: DispatchService,
  ) {}

  async createProfile(
    userId: string,
    dto: CreateDriverInput,
  ): Promise<DriverProfile> {
    const existing = await this.prisma.driver.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (existing) {
      throw new DomainException(
        409,
        "DRIVER_PROFILE_EXISTS",
        "Driver profile already exists",
      );
    }

    try {
      const driver = await this.prisma.driver.create({
        data: {
          userId,
          licenseNumber: dto.licenseNumber,
        },
        include: driverProfileInclude,
      });

      return mapDriverProfile(driver);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new DomainException(
          409,
          "DRIVER_PROFILE_EXISTS",
          "Driver profile already exists",
        );
      }

      throw error;
    }
  }

  async getMyProfile(userId: string): Promise<DriverProfile> {
    return mapDriverProfile(await this.requireDriver(userId));
  }

  async updateProfile(
    userId: string,
    dto: UpdateDriverInput,
  ): Promise<DriverProfile> {
    await this.requireDriver(userId);

    const driver = await this.prisma.driver.update({
      where: { userId },
      data:
        dto.licenseNumber !== undefined
          ? { licenseNumber: dto.licenseNumber }
          : {},
      include: driverProfileInclude,
    });

    return mapDriverProfile(driver);
  }

  async updateStatus(
    userId: string,
    dto: UpdateDriverStatusInput,
  ): Promise<DriverProfile> {
    if (dto.isAvailable === true && dto.isOnline === false) {
      throw new DomainException(
        409,
        "DRIVER_NOT_AVAILABLE",
        "Driver must be online to be available",
      );
    }

    const result = await this.withLockedDriver<UpdateStatusResult>(
      userId,
      async (tx, driver) => {
        const nextOnline = dto.isOnline ?? (driver.status !== "OFFLINE");

        if (nextOnline && driver.vehicle?.approvalStatus !== "APPROVED") {
          throw new DomainException(
            409,
            "VEHICLE_NOT_APPROVED",
            "Driver cannot go online without an approved vehicle",
          );
        }

        const activeRides = await tx.ride.count({
          where: {
            driverId: driver.id,
            status: { in: ["ACCEPTED", "IN_PROGRESS"] },
          },
        });

        if (!nextOnline) {
          if (activeRides > 0) {
            throw new DomainException(
              409,
              "DRIVER_HAS_ACTIVE_RIDE",
              "Driver has an active ride",
            );
          }

          const openOffer = await tx.rideOffer.findFirst({
            where: { driverId: driver.id, resolution: null },
            select: {
              id: true,
              rideId: true,
              ride: { select: { riderId: true, status: true, driverId: true } },
            },
          });

          const updated = await tx.driver.update({
            where: { userId },
            data: {
              status: "OFFLINE",
              isOnline: false,
              isAvailable: false,
              lastHeartbeatAt: new Date(),
              ...(hasSuppliedCoordinates(dto)
                ? {
                    currentLatitude: dto.latitude,
                    currentLongitude: dto.longitude,
                    lastLocationUpdate: new Date(),
                  }
                : {}),
            },
            include: driverProfileInclude,
          });

          return {
            offline: true,
            updated,
            openOffer,
          };
        }

        const latitude = hasSuppliedCoordinates(dto)
          ? (dto.latitude as number)
          : (driver.currentLatitude?.toNumber() ?? null);
        const longitude = hasSuppliedCoordinates(dto)
          ? (dto.longitude as number)
          : (driver.currentLongitude?.toNumber() ?? null);

        if (latitude === null || longitude === null) {
          throw new DomainException(
            409,
            "LOCATION_REQUIRED",
            "Driver location is required to be online",
          );
        }

        const goingOnline =
          dto.isOnline === true && driver.status === "OFFLINE";
        let nextAvailable =
          dto.isAvailable !== undefined
            ? dto.isAvailable
            : goingOnline
              ? true
              : driver.status === "IDLE";
        let nextStatus: "IDLE" | "BUSY" = "BUSY";

        if (activeRides > 0) {
          nextAvailable = false;
        } else if (nextAvailable) {
          nextStatus = "IDLE";
        }

        const updated = await tx.driver.update({
          where: { userId },
          data: {
            isOnline: true,
            isAvailable: nextAvailable,
            status: nextStatus,
            lastHeartbeatAt: new Date(),
            ...(hasSuppliedCoordinates(dto)
              ? {
                  currentLatitude: dto.latitude,
                  currentLongitude: dto.longitude,
                  lastLocationUpdate: new Date(),
                }
              : {}),
          },
          include: driverProfileInclude,
        });

        return {
          offline: false,
          updated,
          latitude,
          longitude,
          nextStatus,
        };
      },
    );

    if (result.offline) {
      await this.bestEffort(
        `Failed to remove driver ${result.updated.id} from the location index`,
        () => this.locations.remove(result.updated.id),
      );

      if (result.openOffer) {
        const { openOffer } = result;
        const resolved = await this.bestEffort(
          `Failed to resolve open offer ${openOffer.id} for driver ${result.updated.id}`,
          () => this.dispatch.resolveOffer(openOffer.id, "DRIVER_OFFLINE"),
        );

        if (
          resolved === true &&
          openOffer.ride.status === "REQUESTED" &&
          openOffer.ride.driverId === null
        ) {
          this.realtime.emitRideSearching(openOffer.ride.riderId, {
            rideId: openOffer.rideId,
          });
        }

        await this.bestEffort(
          `Failed to dispatch ride ${openOffer.rideId} after driver ${result.updated.id} went offline`,
          () => this.dispatch.dispatchRide(openOffer.rideId),
        );
      }

      return mapDriverProfile(result.updated);
    }

    if (result.nextStatus === "IDLE") {
      await this.bestEffort(
        `Failed to add driver ${result.updated.id} to the location index`,
        () =>
          this.locations.upsert(
            result.updated.id,
            result.latitude,
            result.longitude,
          ),
      );
    } else {
      await this.bestEffort(
        `Failed to remove busy driver ${result.updated.id} from the location index`,
        () => this.locations.remove(result.updated.id),
      );
    }

    return mapDriverProfile(result.updated);
  }

  async updateLocation(
    userId: string,
    dto: UpdateDriverLocationInput,
  ): Promise<DriverLocation> {
    const result = await this.withLockedDriver(userId, async (tx, driver) => {
      const activeRides = await tx.ride.count({
        where: {
          driverId: driver.id,
          status: { in: ["ACCEPTED", "IN_PROGRESS"] },
        },
      });
      const hasActiveRide = activeRides > 0;

      let nextStatus: "IDLE" | "BUSY" | "OFFLINE";
      let nextOnline: boolean;
      let nextAvailable: boolean;

      if (hasActiveRide) {
        nextStatus = "BUSY";
        nextOnline = true;
        nextAvailable = false;
      } else if (driver.status === "OFFLINE") {
        nextStatus = "OFFLINE";
        nextOnline = false;
        nextAvailable = false;
      } else if (driver.status === "BUSY") {
        nextStatus = "BUSY";
        nextOnline = true;
        nextAvailable = false;
      } else {
        nextStatus = "IDLE";
        nextOnline = true;
        nextAvailable = true;
      }

      const updated = await tx.driver.update({
        where: { userId },
        data: {
          currentLatitude: dto.latitude,
          currentLongitude: dto.longitude,
          lastLocationUpdate: new Date(),
          lastHeartbeatAt: new Date(),
          status: nextStatus,
          isOnline: nextOnline,
          isAvailable: nextAvailable,
        },
        select: {
          currentLatitude: true,
          currentLongitude: true,
          lastLocationUpdate: true,
        },
      });

      return {
        updated,
        driverId: driver.id,
        nextStatus,
      };
    });

    if (result.nextStatus === "IDLE") {
      await this.bestEffort(
        `Failed to add driver ${result.driverId} to the location index`,
        () =>
          this.locations.upsert(
            result.driverId,
            dto.latitude,
            dto.longitude,
          ),
      );
    } else {
      await this.bestEffort(
        `Failed to remove driver ${result.driverId} from the location index`,
        () => this.locations.remove(result.driverId),
      );
    }

    const latitude =
      result.updated.currentLatitude?.toNumber() ?? dto.latitude;
    const longitude =
      result.updated.currentLongitude?.toNumber() ?? dto.longitude;
    const updatedAt = (
      result.updated.lastLocationUpdate ?? new Date()
    ).toISOString();

    this.realtime.emitDriverLocation({
      driverId: result.driverId,
      latitude,
      longitude,
      updatedAt,
      available: result.nextStatus === "IDLE",
    });

    return { latitude, longitude, updatedAt };
  }

  async heartbeat(userId: string): Promise<{ status: string }> {
    const driver = await this.requireDriver(userId);
    if (driver.status === "OFFLINE") {
      await this.bestEffort(
        `Failed to remove offline driver ${driver.id} from the location index`,
        () => this.locations.remove(driver.id),
      );
      return { status: "OFFLINE" };
    }

    await this.prisma.driver.update({
      where: { id: driver.id },
      data: { lastHeartbeatAt: new Date() },
    });

    if (
      driver.status === "IDLE" &&
      driver.currentLatitude !== null &&
      driver.currentLongitude !== null
    ) {
      const latitude = driver.currentLatitude.toNumber();
      const longitude = driver.currentLongitude.toNumber();
      await this.bestEffort(
        `Failed to refresh location for driver ${driver.id}`,
        () => this.locations.upsert(driver.id, latitude, longitude),
      );
    } else {
      await this.bestEffort(
        `Failed to remove driver ${driver.id} from the location index`,
        () => this.locations.remove(driver.id),
      );
    }

    return { status: driver.status };
  }

  async getRideRequests(
    userId: string,
    query: RideRequestsQuery,
  ): Promise<Paginated<RideRequestSummary>> {
    const driver = await this.requireDriver(userId);

    if (driver.status !== "IDLE") {
      throw new DomainException(
        409,
        "DRIVER_NOT_AVAILABLE",
        "Driver is not available to receive ride requests",
      );
    }

    if (driver.vehicle?.approvalStatus !== "APPROVED") {
      throw new DomainException(
        409,
        "DRIVER_NOT_AVAILABLE",
        "Driver is not available without an approved vehicle",
      );
    }

    const { latitude, longitude, radiusKm, limit } = query;
    const latitudeDelta = radiusKm / 111.32;
    const longitudeDelta =
      radiusKm /
      (111.32 * Math.max(Math.cos((latitude * Math.PI) / 180), 0.0001));

    const rides = await this.prisma.ride.findMany({
      where: {
        status: "REQUESTED",
        driverId: null,
        pickupLatitude: {
          gte: latitude - latitudeDelta,
          lte: latitude + latitudeDelta,
        },
        pickupLongitude: {
          gte: longitude - longitudeDelta,
          lte: longitude + longitudeDelta,
        },
      },
      orderBy: { requestedAt: "asc" },
    });

    const offerRows =
      rides.length === 0
        ? []
        : await this.prisma.rideOffer.findMany({
            where: {
              driverId: driver.id,
              rideId: { in: rides.map((ride) => ride.id) },
            },
            select: { rideId: true, fareAtOffer: true },
          });
    const offersByRide = new Map(
      offerRows.map((offer) => [offer.rideId, offer.fareAtOffer]),
    );
    const visibleRides = rides.filter((ride) => {
      const offeredFare = offersByRide.get(ride.id);

      return !offeredFare || !offeredFare.equals(ride.estimatedFare);
    });

    const nearby = visibleRides
      .map((ride) => ({
        ride,
        distanceKm: haversineKm(
          latitude,
          longitude,
          ride.pickupLatitude.toNumber(),
          ride.pickupLongitude.toNumber(),
        ),
      }))
      .filter(({ distanceKm }) => distanceKm <= radiusKm + 0.001)
      .sort((left, right) => left.distanceKm - right.distanceKm);

    return {
      data: nearby.slice(0, limit).map(({ ride, distanceKm }) => ({
        ...mapRideRequest(ride),
        distanceToPickupKm: Number(distanceKm.toFixed(2)),
      })),
      meta: pageMeta(1, limit, nearby.length),
    };
  }

  async getMyRides(
    userId: string,
    query: DriverRidesQuery,
  ): Promise<Paginated<Ride>> {
    const driver = await this.requireDriver(userId);
    const where: Prisma.RideWhereInput = { driverId: driver.id };

    if (query.status) {
      where.status = query.status as RideStatus;
    }

    const requestedAt = buildDateRange(query.from, query.to);

    if (requestedAt) {
      where.requestedAt = requestedAt;
    }

    const [rides, total] = await Promise.all([
      this.prisma.ride.findMany({
        where,
        include: driverRideInclude,
        orderBy: parseRideSort(query.sort),
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.ride.count({ where }),
    ]);

    return {
      data: rides.map(mapRide),
      meta: pageMeta(query.page, query.limit, total),
    };
  }

  async getEarnings(
    userId: string,
    query: EarningsQuery,
  ): Promise<EarningsSummary> {
    const driver = await this.requireDriver(userId);
    const status = (query.status ?? "SUCCEEDED") as PaymentStatus;
    const dateRange = buildDateRange(query.from, query.to);

    const payments = await this.prisma.payment.findMany({
      where: {
        driverId: driver.id,
        status,
        ...(dateRange
          ? {
              OR: [
                { processedAt: dateRange },
                { processedAt: null, createdAt: dateRange },
              ],
            }
          : {}),
      },
      select: {
        rideId: true,
        amount: true,
        commission: true,
        driverEarnings: true,
        currency: true,
        processedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: "asc" },
    });

    return buildEarningsSummary(payments, query.granularity);
  }

  async getMyRatings(
    userId: string,
    query: PaginationQuery,
  ): Promise<Paginated<Rating>> {
    const driver = await this.requireDriver(userId);

    return this.getRatingsPage(driver.id, query);
  }

  async getCurrentOffer(userId: string): Promise<DriverOfferResponse> {
    const driver = await this.requireDriver(userId);
    const offer = await this.prisma.rideOffer.findFirst({
      where: {
        driverId: driver.id,
        resolution: null,
        expiresAt: { gt: new Date() },
        ride: { status: "REQUESTED", driverId: null },
      },
      orderBy: { shownAt: "desc" },
      include: { ride: true },
    });

    if (!offer) {
      return { offer: null };
    }

    return {
      offer: {
        rideId: offer.rideId,
        fare: offer.fareAtOffer.toFixed(2),
        pickup: mapPlace(
          offer.ride.pickupLatitude,
          offer.ride.pickupLongitude,
          offer.ride.pickupAddress,
        ),
        dropoff: mapPlace(
          offer.ride.dropoffLatitude,
          offer.ride.dropoffLongitude,
          offer.ride.dropoffAddress,
        ),
        estimatedDistance: offer.ride.estimatedDistance.toFixed(2),
        estimatedDuration: offer.ride.estimatedDuration,
        distanceToPickupKm: this.distanceFromDriver(driver, offer.ride),
        requestedAt: offer.ride.requestedAt.toISOString(),
        shownAt: offer.shownAt.toISOString(),
        expiresAt: offer.expiresAt.toISOString(),
      },
    };
  }

  async getPublicProfile(driverId: string): Promise<DriverPublicProfile> {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      include: driverPublicInclude,
    });

    if (!driver) {
      throw new DomainException(
        404,
        "DRIVER_PROFILE_NOT_FOUND",
        "Driver profile not found",
      );
    }

    return mapDriverPublicProfile(driver);
  }

  async getDriverRatings(
    driverId: string,
    query: PaginationQuery,
  ): Promise<Paginated<Rating>> {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: { id: true },
    });

    if (!driver) {
      throw new DomainException(
        404,
        "DRIVER_PROFILE_NOT_FOUND",
        "Driver profile not found",
      );
    }

    return this.getRatingsPage(driver.id, query);
  }

  private async bestEffort<T>(
    step: string,
    run: () => Promise<T>,
  ): Promise<T | undefined> {
    try {
      return await run();
    } catch (error) {
      this.logger.error(
        `${step}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return undefined;
    }
  }

  private async requireDriver(userId: string): Promise<DriverProfileRow> {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      include: driverProfileInclude,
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

  private async withLockedDriver<T>(
    userId: string,
    action: (
      tx: Prisma.TransactionClient,
      driver: DriverProfileRow,
    ) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id"
        FROM "Driver"
        WHERE "userId" = ${userId}
        FOR UPDATE
      `;

      const driver = await tx.driver.findUnique({
        where: { userId },
        include: driverProfileInclude,
      });

      if (!driver) {
        throw new DomainException(
          404,
          "DRIVER_PROFILE_NOT_FOUND",
          "Driver profile not found",
        );
      }

      return action(tx, driver);
    });
  }

  private distanceFromDriver(
    driver: DriverProfileRow,
    ride: {
      pickupLatitude: Prisma.Decimal;
      pickupLongitude: Prisma.Decimal;
    },
  ): number {
    if (driver.currentLatitude === null || driver.currentLongitude === null) {
      return 0;
    }

    return Number(
      haversineKm(
        driver.currentLatitude.toNumber(),
        driver.currentLongitude.toNumber(),
        ride.pickupLatitude.toNumber(),
        ride.pickupLongitude.toNumber(),
      ).toFixed(2),
    );
  }

  private async getRatingsPage(
    driverId: string,
    query: PaginationQuery,
  ): Promise<Paginated<Rating>> {
    const where: Prisma.ratingsWhereInput = { driverId };

    const [ratings, total] = await Promise.all([
      this.prisma.ratings.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.ratings.count({ where }),
    ]);

    return {
      data: ratings.map(mapRating),
      meta: pageMeta(query.page, query.limit, total),
    };
  }
}

function hasSuppliedCoordinates(
  dto: UpdateDriverStatusInput,
): dto is UpdateDriverStatusInput & {
  latitude: number;
  longitude: number;
} {
  return dto.latitude !== undefined && dto.longitude !== undefined;
}

function mapDriverProfile(driver: DriverProfileRow): DriverProfile {
  return {
    id: driver.id,
    userId: driver.userId,
    licenseNumber: driver.licenseNumber,
    status: driver.status,
    isOnline: driver.status !== "OFFLINE",
    isAvailable: driver.status === "IDLE",
    rating: driver.rating.toFixed(2),
    totalRides: driver.totalRides,
    currentLocation: mapLocation(driver),
    vehicle: mapVehicle(driver.vehicle),
    user: mapPublicUser(driver.user),
  };
}

function mapVehicle(vehicle: DriverProfileRow["vehicle"]): ApiVehicle | null {
  if (!vehicle) {
    return null;
  }

  return {
    id: vehicle.id,
    driverId: vehicle.driverId,
    make: vehicle.make,
    model: vehicle.model,
    color: vehicle.color,
    plateNumber: vehicle.plateNumber,
    approvalStatus: vehicle.approvalStatus,
    createdAt: vehicle.createdAt.toISOString(),
    updatedAt: vehicle.updatedAt.toISOString(),
  };
}

function mapLocation(driver: DriverProfileRow): DriverLocation | null {
  if (
    driver.currentLatitude === null ||
    driver.currentLongitude === null ||
    driver.lastLocationUpdate === null
  ) {
    return null;
  }

  return {
    latitude: driver.currentLatitude.toNumber(),
    longitude: driver.currentLongitude.toNumber(),
    updatedAt: driver.lastLocationUpdate.toISOString(),
  };
}

function mapRideRequest(
  ride: RideRequestRow,
): Omit<RideRequestSummary, "distanceToPickupKm"> {
  return {
    rideId: ride.id,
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
    estimatedFare: ride.estimatedFare.toFixed(2),
    requestedAt: ride.requestedAt.toISOString(),
  };
}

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

function pageMeta(page: number, limit: number, total: number): PageMeta {
  return {
    page,
    limit,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

function buildDateRange(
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

function parseRideSort(sort: string): Prisma.RideOrderByWithRelationInput {
  const [rawField, rawDirection] = sort.split(":");
  const field =
    rawField === "createdAt" || rawField === "status"
      ? rawField
      : "requestedAt";
  const direction = rawDirection === "asc" ? "asc" : "desc";

  return { [field]: direction } as Prisma.RideOrderByWithRelationInput;
}

function buildEarningsSummary(
  payments: EarningsPayment[],
  granularity: "day" | "week" | "month",
): EarningsSummary {
  const totals = createEarningsBucket(new Date(0));
  const buckets = new Map<string, ReturnType<typeof createEarningsBucket>>();

  for (const payment of payments) {
    const occurredAt = payment.processedAt ?? payment.createdAt;
    const periodStart = startOfPeriod(occurredAt, granularity);
    const key = periodStart.toISOString();
    const bucket =
      buckets.get(key) ?? createEarningsBucket(periodStart);

    addPaymentToBucket(bucket, payment);
    addPaymentToBucket(totals, payment);
    buckets.set(key, bucket);
  }

  return {
    currency: payments[0]?.currency ?? "EGP",
    totals: serializeEarningsBucket(totals),
    series: Array.from(buckets.values())
      .sort(
        (left, right) => left.periodStart.getTime() - right.periodStart.getTime(),
      )
      .map((bucket) => ({
        periodStart: bucket.periodStart.toISOString(),
        ...serializeEarningsBucket(bucket),
      })),
  };
}

function createEarningsBucket(periodStart: Date) {
  return {
    periodStart,
    gross: new Prisma.Decimal(0),
    commission: new Prisma.Decimal(0),
    net: new Prisma.Decimal(0),
    rideIds: new Set<string>(),
  };
}

function addPaymentToBucket(
  bucket: ReturnType<typeof createEarningsBucket>,
  payment: EarningsPayment,
): void {
  bucket.gross = bucket.gross.plus(payment.amount);
  bucket.commission = bucket.commission.plus(payment.commission);
  bucket.net = bucket.net.plus(payment.driverEarnings);
  bucket.rideIds.add(payment.rideId);
}

function serializeEarningsBucket(
  bucket: ReturnType<typeof createEarningsBucket>,
): Omit<EarningsPeriod, "periodStart"> {
  return {
    gross: bucket.gross.toFixed(2),
    commission: bucket.commission.toFixed(2),
    net: bucket.net.toFixed(2),
    rides: bucket.rideIds.size,
  };
}

function startOfPeriod(
  date: Date,
  granularity: "day" | "week" | "month",
): Date {
  const start = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );

  if (granularity === "week") {
    const daysSinceMonday = (start.getUTCDay() + 6) % 7;
    start.setUTCDate(start.getUTCDate() - daysSinceMonday);
  } else if (granularity === "month") {
    start.setUTCDate(1);
  }

  return start;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}
