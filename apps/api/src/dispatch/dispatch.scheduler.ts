import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import {
  DISPATCH_LOCK_TTL_MS,
  DISPATCH_TICK_MS,
  DRIVER_STATUS_TTL_MS,
  driverLockKey,
  driverOfferKey,
  driverStatusKey,
  PRESENCE_SWEEP_EVERY_TICKS,
} from "./dispatch.constants";
import { DispatchService } from "./dispatch.service";
import { PresenceService } from "./presence.service";

const DEFAULT_RIDE_REQUEST_TTL_SECONDS = 300;
const EXPIRED_OFFER_LIMIT = 100;
const RECOVERY_RIDE_LIMIT = 25;
const ORPHAN_OFFER_PATTERN = "driver:*:offer";
const ORPHAN_SCAN_COUNT = 100;
const OFFER_KEY_PATTERN = /^driver:(.+):offer$/;

type PresenceDriver = {
  id: string;
  status: "OFFLINE" | "IDLE" | "BUSY";
  cityId: string | null;
  currentLatitude: unknown;
  currentLongitude: unknown;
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
    private readonly presence: PresenceService,
    private readonly redis: RedisService,
    private readonly dispatch: DispatchService,
    private readonly config: ConfigService,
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
      await this.runStep("reconcile orphan offer keys", () =>
        this.reconcileOrphanOfferKeys(now),
      );
      await this.runStep("recover interrupted dispatch", () =>
        this.recoverInterruptedDispatch(now),
      );

      if (this.tick % PRESENCE_SWEEP_EVERY_TICKS === 0) {
        await this.runStep("sweep presence", () => this.sweepPresence());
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
        ride: { select: { status: true, driverId: true } },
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

  private async reconcileOrphanOfferKeys(now: Date): Promise<void> {
    let cursor = "0";

    do {
      const [nextCursor, keys] = await this.redis.client.scan(
        cursor,
        "MATCH",
        ORPHAN_OFFER_PATTERN,
        "COUNT",
        ORPHAN_SCAN_COUNT,
      );
      cursor = nextCursor;

      for (const key of keys) {
        try {
          await this.reconcileOrphanOfferKey(key, now);
        } catch (error) {
          this.logFailure(`reconcile orphan offer key ${key}`, error);
        }
      }
    } while (cursor !== "0");
  }

  private async reconcileOrphanOfferKey(
    key: string,
    now: Date,
  ): Promise<void> {
    const driverId = this.parseDriverId(key);

    if (!driverId) {
      return;
    }

    const rideId = await this.redis.client.get(key);

    if (!rideId) {
      return;
    }

    const offer = await this.prisma.rideOffer.findFirst({
      where: { driverId, rideId, resolution: null },
      select: { expiresAt: true },
    });

    if (offer && offer.expiresAt.getTime() > now.getTime()) {
      return;
    }

    const lockKey = driverLockKey(driverId);
    const lockToken = await this.redis.tryLock(lockKey, DISPATCH_LOCK_TTL_MS);

    if (!lockToken) {
      return;
    }

    try {
      const freshOffer = await this.prisma.rideOffer.findFirst({
        where: { driverId, rideId, resolution: null },
        select: { expiresAt: true },
      });

      if (freshOffer && freshOffer.expiresAt.getTime() > now.getTime()) {
        return;
      }

      await this.presence.releaseOffer(driverId, rideId);
    } catch (error) {
      this.logFailure(
        `release orphan offer for driver ${driverId} on ride ${rideId}`,
        error,
      );
    } finally {
      await this.unlockBestEffort(lockKey, lockToken);
    }
  }

  private parseDriverId(key: string): string | null {
    const match = OFFER_KEY_PATTERN.exec(key);

    return match?.[1] ?? null;
  }

  private async recoverInterruptedDispatch(now: Date): Promise<void> {
    const cutoff = new Date(now.getTime() - this.rideRequestTtlMs);
    const rides = await this.prisma.ride.findMany({
      where: {
        status: "REQUESTED",
        driverId: null,
        dispatchExhaustedAt: null,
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

  private async sweepPresence(): Promise<void> {
    const drivers = await this.prisma.driver.findMany({
      where: {
        OR: [{ cityId: { not: null } }, { status: { not: "OFFLINE" } }],
      },
      select: {
        id: true,
        status: true,
        cityId: true,
        currentLatitude: true,
        currentLongitude: true,
        rides: {
          where: { status: { in: ["ACCEPTED", "IN_PROGRESS"] } },
          select: { id: true },
          take: 1,
        },
      },
    });

    for (const driver of drivers) {
      try {
        await this.reconcileDriverPresence(driver);
      } catch (error) {
        this.logFailure(`reconcile presence for driver ${driver.id}`, error);
      }
    }
  }

  private async reconcileDriverPresence(driver: PresenceDriver): Promise<void> {
    await this.withDriverLock(driver.id, async () => {
      const freshDriver = await this.prisma.driver.findUnique({
        where: { id: driver.id },
        select: {
          id: true,
          status: true,
          cityId: true,
          currentLatitude: true,
          currentLongitude: true,
          rides: {
            where: { status: { in: ["ACCEPTED", "IN_PROGRESS"] } },
            select: { id: true },
            take: 1,
          },
        },
      });

      if (!freshDriver) {
        return;
      }

      const redisStatus = await this.presence.currentStatus(freshDriver.id);

      await this.applyPresenceReconciliation(freshDriver, redisStatus);
    });
  }

  private async applyPresenceReconciliation(
    driver: PresenceDriver,
    redisStatus: string | null,
  ): Promise<void> {
    if (redisStatus === null) {
      if (driver.rides.length > 0) {
        await this.markDriverBusy(driver);
        return;
      }

      await this.prisma.driver.update({
        where: { id: driver.id },
        data: { status: "OFFLINE", isOnline: false, isAvailable: false },
      });
      await this.presence.setOffline(driver.id, driver.cityId);
      await this.redis.client.del(driverOfferKey(driver.id));
      return;
    }

    if (driver.rides.length > 0) {
      if (driver.status !== "BUSY") {
        await this.markDriverBusy(driver);

        if (redisStatus === "OFFERED") {
          await this.redis.client.del(driverOfferKey(driver.id));
        }

        return;
      }

      if (redisStatus === "OFFERED") {
        await this.presence.setBusy(driver.id, driver.cityId);
        await this.redis.client.del(driverOfferKey(driver.id));
      } else if (redisStatus === "IDLE") {
        await this.presence.setBusy(driver.id, driver.cityId);
      }

      return;
    }

    if (driver.status === "OFFLINE") {
      await this.presence.setOffline(driver.id, driver.cityId);
      await this.redis.client.del(driverOfferKey(driver.id));
      return;
    }

    if (driver.status === "BUSY") {
      if (redisStatus === "OFFERED") {
        const unresolvedOffer = await this.prisma.rideOffer.findFirst({
          where: { driverId: driver.id, resolution: null },
          select: { id: true },
        });

        if (unresolvedOffer) {
          await this.presence.setBusy(driver.id, driver.cityId);
          await this.redis.client.del(driverOfferKey(driver.id));
          return;
        }
      }

      if (!driver.cityId) {
        const repaired = await this.prisma.driver.updateMany({
          where: { id: driver.id, status: "BUSY" },
          data: { status: "OFFLINE", isOnline: false, isAvailable: false },
        });

        if (repaired.count === 0) {
          return;
        }

        await this.presence.setOffline(driver.id, null);
        await this.redis.client.del(driverOfferKey(driver.id));
        return;
      }

      const repaired = await this.prisma.driver.updateMany({
        where: { id: driver.id, status: "BUSY" },
        data: { status: "IDLE", isOnline: true, isAvailable: true },
      });

      if (repaired.count === 0) {
        return;
      }

      await this.setIdlePresence(driver);

      if (redisStatus === "OFFERED") {
        await this.redis.client.del(driverOfferKey(driver.id));
      }

      return;
    }

    if (!driver.cityId) {
      await this.prisma.driver.update({
        where: { id: driver.id },
        data: { status: "OFFLINE", isOnline: false, isAvailable: false },
      });
      await this.presence.setOffline(driver.id, null);
      await this.redis.client.del(driverOfferKey(driver.id));
      return;
    }

    if (redisStatus === "BUSY") {
      await this.setIdlePresence(driver);
      return;
    }

    if (redisStatus === "OFFERED") {
      const unresolvedOffer = await this.prisma.rideOffer.findFirst({
        where: { driverId: driver.id, resolution: null },
        select: { id: true },
      });

      if (unresolvedOffer) {
        return;
      }

      await this.redis.client.del(driverOfferKey(driver.id));
      await this.setIdlePresence(driver);
    }
  }

  private async markDriverBusy(driver: PresenceDriver): Promise<void> {
    if (driver.status !== "BUSY") {
      await this.prisma.driver.update({
        where: { id: driver.id },
        data: { status: "BUSY", isOnline: true, isAvailable: false },
      });
    }

    await this.presence.setBusy(driver.id, driver.cityId);
  }

  private async setIdlePresence(driver: PresenceDriver): Promise<void> {
    await this.redis.client.set(
      driverStatusKey(driver.id),
      "IDLE",
      "PX",
      DRIVER_STATUS_TTL_MS,
    );

    if (
      !driver.cityId ||
      driver.currentLatitude === null ||
      driver.currentLatitude === undefined ||
      driver.currentLongitude === null ||
      driver.currentLongitude === undefined
    ) {
      return;
    }

    await this.presence.addToGeo(
      driver.cityId,
      driver.id,
      Number(driver.currentLatitude),
      Number(driver.currentLongitude),
    );
  }

  private async withDriverLock(
    driverId: string,
    action: () => Promise<void>,
  ): Promise<void> {
    const lockKey = driverLockKey(driverId);
    const lockToken = await this.redis.tryLock(lockKey, DISPATCH_LOCK_TTL_MS);

    if (!lockToken) {
      return;
    }

    try {
      await action();
    } finally {
      await this.unlockBestEffort(lockKey, lockToken);
    }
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

  private async unlockBestEffort(
    key: string,
    token: string,
  ): Promise<void> {
    try {
      await this.redis.unlock(key, token);
    } catch (error) {
      this.logFailure(`release dispatch lock ${key}`, error);
    }
  }

  private logFailure(action: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);

    this.logger.warn(`Dispatch scheduler failed to ${action}: ${message}`);
  }
}
