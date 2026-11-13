import { Injectable, Logger } from "@nestjs/common";
import { CityService } from "../cities/city.service";
import { haversineKm } from "../common/geo";
import { DomainException } from "../common/exceptions/domain.exception";
import { DispatchService } from "../dispatch/dispatch.service";
import { PresenceService } from "../dispatch/presence.service";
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

type PendingOffer = { id: string; rideId: string };

type UpdateStatusResult =
  | {
      offline: true;
      updated: DriverProfileRow;
      oldCityId: string | null;
      openOffer: PendingOffer | null;
    }
  | {
      offline: false;
      updated: DriverProfileRow;
      oldCityId: string | null;
      cityId: string;
      latitude: number;
      longitude: number;
      nextStatus: "IDLE" | "BUSY";
    };

@Injectable()
export class DriversService {
  private readonly logger = new Logger(DriversService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cities: CityService,
    private readonly presence: PresenceService,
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
            select: { id: true, rideId: true },
          });

          const updated = await tx.driver.update({
            where: { userId },
            data: {
              status: "OFFLINE",
              isOnline: false,
              isAvailable: false,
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
            oldCityId: driver.cityId,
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

        const city = await this.cities.resolve(latitude, longitude);

        if (!city) {
          throw new DomainException(
            422,
            "CITY_NOT_SUPPORTED",
            "This location is outside our service areas",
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
            cityId: city.id,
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
          oldCityId: driver.cityId,
          cityId: city.id,
          latitude,
          longitude,
          nextStatus,
        };
      },
    );

    if (result.offline) {
      await this.bestEffort(
        `Failed to clean up presence for driver ${result.updated.id} going offline`,
        () => this.presence.setOffline(result.updated.id, result.oldCityId),
      );

      if (result.openOffer) {
        const { openOffer } = result;
        await this.bestEffort(
          `Failed to resolve open offer ${openOffer.id} for driver ${result.updated.id}`,
          () => this.dispatch.resolveOffer(openOffer.id, "DRIVER_OFFLINE"),
        );
        await this.bestEffort(
          `Failed to dispatch ride ${openOffer.rideId} after driver ${result.updated.id} went offline`,
          () => this.dispatch.dispatchRide(openOffer.rideId),
        );
      }

      return mapDriverProfile(result.updated);
    }

    const redisStatus = await this.readPresenceStatus(result.updated.id);

    if (redisStatus !== "OFFERED") {
      if (result.nextStatus === "IDLE") {
        await this.bestEffort(
          `Failed to sync idle presence for driver ${result.updated.id}`,
          () =>
            this.presence.setIdle(
              result.updated.id,
              result.cityId,
              result.latitude,
              result.longitude,
            ),
        );
      } else {
        await this.bestEffort(
          `Failed to sync busy presence for driver ${result.updated.id}`,
          () => this.presence.setBusy(result.updated.id, result.cityId),
        );
      }
    }

    if (result.oldCityId && result.oldCityId !== result.cityId) {
      const oldCityId = result.oldCityId;
      await this.bestEffort(
        `Failed to remove driver ${result.updated.id} from city ${oldCityId} geo`,
        () => this.presence.removeFromGeo(oldCityId, result.updated.id),
      );
    }

    return mapDriverProfile(result.updated);
  }

  async updateLocation(
    userId: string,
    dto: UpdateDriverLocationInput,
  ): Promise<DriverLocation> {
    const current = await this.requireDriver(userId);
    const city = await this.cities.resolve(dto.latitude, dto.longitude);
    const redisStatus = await this.readPresenceStatus(current.id);

    const result = await this.withLockedDriver(userId, async (tx, driver) => {
      const activeRides = await tx.ride.count({
        where: {
          driverId: driver.id,
          status: { in: ["ACCEPTED", "IN_PROGRESS"] },
        },
      });
      const hasActiveRide = activeRides > 0;
      const status = redisStatus ?? driver.status;

      let nextStatus: "IDLE" | "BUSY" | "OFFLINE";
      let nextOnline: boolean;
      let nextAvailable: boolean;

      if (!city) {
        nextStatus = hasActiveRide ? "BUSY" : "OFFLINE";
        nextOnline = hasActiveRide;
        nextAvailable = false;
      } else if (hasActiveRide) {
        nextStatus = "BUSY";
        nextOnline = true;
        nextAvailable = false;
      } else if (status === "OFFERED") {
        nextStatus = "IDLE";
        nextOnline = true;
        nextAvailable = true;
      } else if (status === "BUSY") {
        nextStatus = "BUSY";
        nextOnline = true;
        nextAvailable = false;
      } else if (status === "OFFLINE") {
        nextStatus = "OFFLINE";
        nextOnline = false;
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
          cityId: city?.id ?? null,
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
        oldCityId: driver.cityId,
        status,
        hasActiveRide,
      };
    });

    if (!city) {
      if (result.hasActiveRide) {
        await this.bestEffort(
          `Failed to remove driver ${result.driverId} from city ${result.oldCityId} geo`,
          () =>
            result.oldCityId
              ? this.presence.removeFromGeo(result.oldCityId, result.driverId)
              : Promise.resolve(),
        );
      } else {
        await this.bestEffort(
          `Failed to clean up presence for driver ${result.driverId} outside every city`,
          () => this.presence.setOffline(result.driverId, result.oldCityId),
        );
      }
    } else if (
      result.status === "OFFERED" ||
      result.status === "BUSY" ||
      result.hasActiveRide
    ) {
      await this.bestEffort(
        `Failed to remove driver ${result.driverId} from city ${result.oldCityId} geo`,
        () =>
          result.oldCityId
            ? this.presence.removeFromGeo(result.oldCityId, result.driverId)
            : Promise.resolve(),
      );
    } else if (result.status === "OFFLINE") {
      await this.bestEffort(
        `Failed to remove driver ${result.driverId} from city ${result.oldCityId} geo`,
        () =>
          result.oldCityId
            ? this.presence.removeFromGeo(result.oldCityId, result.driverId)
            : Promise.resolve(),
      );
      await this.bestEffort(
        `Failed to clean up presence for offline driver ${result.driverId}`,
        () => this.presence.setOffline(result.driverId, result.oldCityId),
      );
    } else {
      if (result.oldCityId && result.oldCityId !== city.id) {
        const oldCityId = result.oldCityId;
        await this.bestEffort(
          `Failed to remove driver ${result.driverId} from city ${oldCityId} geo`,
          () => this.presence.removeFromGeo(oldCityId, result.driverId),
        );
      }
      await this.bestEffort(
        `Failed to add driver ${result.driverId} to city ${city.id} geo`,
        () =>
          this.presence.addToGeo(
            city.id,
            result.driverId,
            dto.latitude,
            dto.longitude,
          ),
      );
    }

    return {
      latitude: result.updated.currentLatitude?.toNumber() ?? dto.latitude,
      longitude: result.updated.currentLongitude?.toNumber() ?? dto.longitude,
      updatedAt: (
        result.updated.lastLocationUpdate ?? new Date()
      ).toISOString(),
    };
  }

  async heartbeat(userId: string): Promise<{ status: string }> {
    const driver = await this.requireDriver(userId);
    if (driver.status === "OFFLINE") {
      return { status: "OFFLINE" };
    }

    const current = await this.presence.heartbeat(driver.id, driver.status);
    if (
      current === "IDLE" &&
      driver.cityId &&
      driver.currentLatitude !== null &&
      driver.currentLongitude !== null
    ) {
      await this.presence.addToGeo(
        driver.cityId,
        driver.id,
        driver.currentLatitude.toNumber(),
        driver.currentLongitude.toNumber(),
      );
    } else if (driver.cityId) {
      await this.presence.removeFromGeo(driver.cityId, driver.id);
    }

    return { status: current ?? driver.status };
  }

  async getRideRequests(
    userId: string,
    query: RideRequestsQuery,
  ): Promise<Paginated<RideRequestSummary>> {
    const driver = await this.requireDriver(userId);

    if (!driver.isOnline || !driver.isAvailable) {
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

  private async readPresenceStatus(driverId: string): Promise<string | null> {
    try {
      return await this.presence.currentStatus(driverId);
    } catch (error) {
      this.logger.error(
        `Failed to read presence status for driver ${driverId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  private async bestEffort(
    step: string,
    run: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await run();
    } catch (error) {
      this.logger.error(
        `${step}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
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
