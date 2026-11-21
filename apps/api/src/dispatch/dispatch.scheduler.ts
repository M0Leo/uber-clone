import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import {
  DISPATCH_RETRY_MS,
  DISPATCH_TICK_MS,
  DRIVER_HEARTBEAT_STALE_MS,
  PRESENCE_SWEEP_EVERY_TICKS,
} from "./dispatch.constants";
import { DispatchService } from "./dispatch.service";
import { DriverLocationService } from "./driver-location.service";

const DEFAULT_RIDE_REQUEST_TTL_SECONDS = 300;
const EXPIRED_OFFER_LIMIT = 100;
const RECOVERY_RIDE_LIMIT = 25;

type SweepDriver = {
  id: string;
  status: "OFFLINE" | "IDLE" | "BUSY";
  currentLatitude: unknown;
  currentLongitude: unknown;
  lastHeartbeatAt: Date | null;
  rides: Array<{ id: string }>;
};

@Injectable()
export class DispatchScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DispatchScheduler.name);
  private readonly rideRequestTtlMs: number;
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private tick = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly locations: DriverLocationService,
    private readonly dispatch: DispatchService,
    private readonly config: ConfigService,
    private readonly realtime: RealtimeGateway,
  ) {
    this.rideRequestTtlMs = this.readRideRequestTtlMs();
  }

  async sweepOnce(): Promise<void> {
    if (this.running) {
      return;
    }

    this.running = true;

    try {
      this.tick += 1;
      const now = new Date();

      await this.runStep("expire overdue offers", () =>
        this.expireOverdueOffers(now),
      );
      await this.runStep("expire offers for rides that stopped searching", () =>
        this.expireOffersForClosedRides(),
      );
      await this.runStep("recover interrupted dispatch", () =>
        this.recoverInterruptedDispatch(now),
      );

      if (this.tick % PRESENCE_SWEEP_EVERY_TICKS === 0) {
        await this.runStep("sweep drivers", () => this.sweepDrivers(now));
      }
    } finally {
      this.running = false;
    }
  }

  onModuleInit(): void {
    this.timer = setInterval(() => void this.sweepOnce(), DISPATCH_TICK_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  private readRideRequestTtlMs(): number {
    const raw = this.config.get<string | number>("RIDE_REQUEST_TTL_SECONDS");
    const seconds =
      raw === undefined ||
      raw === null ||
      (typeof raw === "string" && raw.trim() === "")
        ? DEFAULT_RIDE_REQUEST_TTL_SECONDS
        : Number(raw);

    return (
      (Number.isFinite(seconds) && seconds >= 0
        ? seconds
        : DEFAULT_RIDE_REQUEST_TTL_SECONDS) * 1_000
    );
  }

  private async expireOverdueOffers(now: Date): Promise<void> {
    const offers = await this.prisma.rideOffer.findMany({
      where: { resolution: null, expiresAt: { lte: now } },
      take: EXPIRED_OFFER_LIMIT,
      select: {
        id: true,
        rideId: true,
        ride: { select: { riderId: true, status: true, driverId: true } },
      },
    });

    for (const offer of offers) {
      try {
        const resolved = await this.dispatch.resolveOffer(offer.id, "EXPIRED");

        if (
          resolved &&
          offer.ride.status === "REQUESTED" &&
          offer.ride.driverId === null
        ) {
          this.realtime.emitRideSearching(offer.ride.riderId, {
            rideId: offer.rideId,
          });
          await this.dispatch.dispatchRide(offer.rideId);
        }
      } catch (error) {
        this.logFailure(`expire offer ${offer.id}`, error);
      }
    }
  }

  private async expireOffersForClosedRides(): Promise<void> {
    const offers = await this.prisma.rideOffer.findMany({
      where: {
        resolution: null,
        ride: {
          is: {
            OR: [
              { status: { not: "REQUESTED" } },
              { driverId: { not: null } },
            ],
          },
        },
      },
      select: { id: true },
    });

    for (const offer of offers) {
      try {
        await this.dispatch.resolveOffer(offer.id, "EXPIRED");
      } catch (error) {
        this.logFailure(`expire stale offer ${offer.id}`, error);
      }
    }
  }

  private async recoverInterruptedDispatch(now: Date): Promise<void> {
    const cutoff = new Date(now.getTime() - this.rideRequestTtlMs);
    const retryBefore = new Date(now.getTime() - DISPATCH_RETRY_MS);
    const rides = await this.prisma.ride.findMany({
      where: {
        status: "REQUESTED",
        driverId: null,
        OR: [
          { dispatchExhaustedAt: null },
          { dispatchExhaustedAt: { lte: retryBefore } },
        ],
        requestedAt: { gte: cutoff },
      },
      select: { id: true },
      take: RECOVERY_RIDE_LIMIT,
    });

    if (rides.length === 0) {
      return;
    }

    const blockingOffers = await this.prisma.rideOffer.findMany({
      where: {
        rideId: { in: rides.map((ride) => ride.id) },
        resolution: null,
        expiresAt: { gt: now },
      },
      select: { rideId: true },
    });
    const blockedRideIds = new Set(
      blockingOffers.map((offer) => offer.rideId),
    );

    for (const ride of rides) {
      if (blockedRideIds.has(ride.id)) {
        continue;
      }

      try {
        await this.dispatch.dispatchRide(ride.id);
      } catch (error) {
        this.logFailure(`recover dispatch for ride ${ride.id}`, error);
      }
    }
  }

  private async sweepDrivers(now: Date): Promise<void> {
    const staleBefore = new Date(now.getTime() - DRIVER_HEARTBEAT_STALE_MS);
    const drivers = await this.prisma.driver.findMany({
      where: { status: { not: "OFFLINE" } },
      select: {
        id: true,
        status: true,
        currentLatitude: true,
        currentLongitude: true,
        lastHeartbeatAt: true,
        rides: {
          where: { status: { in: ["ACCEPTED", "IN_PROGRESS"] } },
          select: { id: true },
          take: 1,
        },
      },
    });

    for (const driver of drivers) {
      try {
        await this.reconcileDriver(driver, staleBefore);
      } catch (error) {
        this.logFailure(`reconcile driver ${driver.id}`, error);
      }
    }
  }

  private async reconcileDriver(
    driver: SweepDriver,
    staleBefore: Date,
  ): Promise<void> {
    const hasCoordinates =
      driver.currentLatitude !== null &&
      driver.currentLatitude !== undefined &&
      driver.currentLongitude !== null &&
      driver.currentLongitude !== undefined;
    const freshHeartbeat =
      driver.lastHeartbeatAt !== null &&
      driver.lastHeartbeatAt.getTime() >= staleBefore.getTime();

    if (driver.rides.length > 0) {
      await this.prisma.driver.updateMany({
        where: {
          id: driver.id,
          OR: [
            { status: { not: "BUSY" } },
            { isOnline: false },
            { isAvailable: true },
          ],
        },
        data: { status: "BUSY", isOnline: true, isAvailable: false },
      });
      await this.locations.remove(driver.id);
      return;
    }

    if (!freshHeartbeat || !hasCoordinates) {
      await this.markOffline(driver.id);
      return;
    }

    if (driver.status === "BUSY") {
      await this.prisma.driver.updateMany({
        where: { id: driver.id, status: "BUSY" },
        data: { status: "IDLE", isOnline: true, isAvailable: true },
      });
      await this.addToLocationIndex(driver);
      return;
    }

    if (driver.status === "IDLE") {
      await this.prisma.driver.updateMany({
        where: {
          id: driver.id,
          OR: [{ isOnline: false }, { isAvailable: false }],
        },
        data: { isOnline: true, isAvailable: true },
      });
      await this.addToLocationIndex(driver);
    }
  }

  private async markOffline(driverId: string): Promise<void> {
    const updated = await this.prisma.driver.updateMany({
      where: { id: driverId, status: { not: "OFFLINE" } },
      data: { status: "OFFLINE", isOnline: false, isAvailable: false },
    });

    await this.locations.remove(driverId);

    if (updated.count === 0) {
      return;
    }

    const offers = await this.prisma.rideOffer.findMany({
      where: { driverId, resolution: null },
      select: {
        id: true,
        rideId: true,
        ride: { select: { riderId: true, status: true, driverId: true } },
      },
    });

    for (const offer of offers) {
      try {
        const resolved = await this.dispatch.resolveOffer(
          offer.id,
          "DRIVER_OFFLINE",
        );

        if (
          resolved &&
          offer.ride.status === "REQUESTED" &&
          offer.ride.driverId === null
        ) {
          this.realtime.emitRideSearching(offer.ride.riderId, {
            rideId: offer.rideId,
          });
          await this.dispatch.dispatchRide(offer.rideId);
        }
      } catch (error) {
        this.logFailure(
          `resolve offer ${offer.id} for offline driver ${driverId}`,
          error,
        );
      }
    }
  }

  private async addToLocationIndex(driver: SweepDriver): Promise<void> {
    if (driver.currentLatitude === null || driver.currentLongitude === null) {
      return;
    }

    await this.locations.upsert(
      driver.id,
      Number(driver.currentLatitude),
      Number(driver.currentLongitude),
    );
  }

  private async runStep(
    description: string,
    step: () => Promise<void>,
  ): Promise<void> {
    try {
      await step();
    } catch (error) {
      this.logFailure(description, error);
    }
  }

  private logFailure(action: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.warn(`Dispatch scheduler failed to ${action}: ${message}`);
  }
}
