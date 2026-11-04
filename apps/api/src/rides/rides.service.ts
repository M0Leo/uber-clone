import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { AuthUser } from "../auth/types/auth-user.type";
import { DomainException } from "../common/exceptions/domain.exception";
import { mapRide } from "../drivers/driver.mapper";
import { driverRideInclude } from "../drivers/driver.select";
import type { Ride } from "../drivers/drivers.types";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type {
  CreateRideInput,
  EstimateRideInput,
} from "./dto/ride.schemas";
import { calculateFare, readPricingConfig } from "./pricing";
import type { ActiveRideResponse, FareEstimate } from "./rides.types";
import { RoutingService } from "./routing.service";

const ACTIVE_RIDE_STATUSES = ["REQUESTED", "ACCEPTED", "IN_PROGRESS"] as const;

type RideClient = Pick<Prisma.TransactionClient, "ride">;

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

  async getActiveRide(user: AuthUser): Promise<ActiveRideResponse> {
    let where: Prisma.RideWhereInput;

    if (user.role === "RIDER") {
      await this.expireStaleRequests(this.prisma, user.id);
      where = {
        riderId: user.id,
        status: { in: [...ACTIVE_RIDE_STATUSES] },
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
