import { Logger } from "@nestjs/common";
import {
  DISPATCH_LOCK_TTL_MS,
  DISPATCH_TICK_MS,
  DRIVER_STATUS_TTL_MS,
  driverOfferKey,
  driverStatusKey,
  PRESENCE_SWEEP_EVERY_TICKS,
} from "../../src/dispatch/dispatch.constants";
import { DispatchScheduler } from "../../src/dispatch/dispatch.scheduler";
import { Prisma } from "../../src/generated/prisma/client";

jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

jest.mock("../../src/dispatch/presence.service", () => ({
  PresenceService: class PresenceService {},
}));

jest.mock("../../src/redis/redis.service", () => ({
  RedisService: class RedisService {},
}));

jest.mock("../../src/dispatch/dispatch.service", () => ({
  DispatchService: class DispatchService {},
}));

const now = new Date("2026-11-12T10:00:00.000Z");
const defaultCutoff = new Date(now.getTime() - 300_000);
const driverId = "driver-1";
const cityId = "city-1";

function offerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "offer-1",
    rideId: "ride-1",
    ride: { status: "REQUESTED", driverId: null },
    ...overrides,
  };
}

function driverRow(overrides: Record<string, unknown> = {}) {
  return {
    id: driverId,
    status: "IDLE",
    cityId,
    currentLatitude: new Prisma.Decimal("30.04441960"),
    currentLongitude: new Prisma.Decimal("31.23571160"),
    rides: [],
    ...overrides,
  };
}

function createPrismaMock() {
  return {
    ride: {
      findMany: jest.fn(),
    },
    rideOffer: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
    driver: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  };
}

function createPresenceMock() {
  return {
    currentStatus: jest.fn(),
    releaseOffer: jest.fn(),
    setBusy: jest.fn(),
    setOffline: jest.fn(),
    addToGeo: jest.fn(),
    removeFromGeo: jest.fn(),
  };
}

function createRedisMock() {
  return {
    client: {
      scan: jest.fn(),
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      keys: jest.fn(),
    },
    tryLock: jest.fn(),
    unlock: jest.fn(),
  };
}

function createDispatchMock() {
  return {
    resolveOffer: jest.fn(),
    dispatchRide: jest.fn(),
  };
}

type Mocks = {
  prisma: ReturnType<typeof createPrismaMock>;
  presence: ReturnType<typeof createPresenceMock>;
  redis: ReturnType<typeof createRedisMock>;
  dispatch: ReturnType<typeof createDispatchMock>;
  config: { get: jest.Mock };
  scheduler: DispatchScheduler;
};

function createScheduler(
  options: { rideRequestTtlSeconds?: string | number } = {},
): Mocks {
  const prisma = createPrismaMock();
  const presence = createPresenceMock();
  const redis = createRedisMock();
  const dispatch = createDispatchMock();
  const config = { get: jest.fn() };

  config.get.mockImplementation((key: string) =>
    key === "RIDE_REQUEST_TTL_SECONDS"
      ? options.rideRequestTtlSeconds
      : undefined,
  );

  prisma.ride.findMany.mockResolvedValue([]);
  prisma.rideOffer.findMany.mockResolvedValue([]);
  prisma.rideOffer.findFirst.mockResolvedValue(null);
  prisma.driver.findMany.mockResolvedValue([]);
  prisma.driver.findUnique.mockResolvedValue(null);
  prisma.driver.update.mockResolvedValue({});
  prisma.driver.updateMany.mockResolvedValue({ count: 1 });

  presence.currentStatus.mockResolvedValue(null);
  presence.releaseOffer.mockResolvedValue(true);
  presence.setBusy.mockResolvedValue(undefined);
  presence.setOffline.mockResolvedValue(undefined);
  presence.addToGeo.mockResolvedValue(undefined);
  presence.removeFromGeo.mockResolvedValue(undefined);

  redis.client.scan.mockResolvedValue(["0", []]);
  redis.client.get.mockResolvedValue(null);
  redis.client.set.mockResolvedValue("OK");
  redis.client.del.mockResolvedValue(1);
  redis.client.keys.mockResolvedValue([]);
  redis.tryLock.mockImplementation(async (key: string) => `token:${key}`);
  redis.unlock.mockResolvedValue(undefined);

  dispatch.resolveOffer.mockResolvedValue(true);
  dispatch.dispatchRide.mockResolvedValue(undefined);

  const scheduler = new DispatchScheduler(
    prisma as never,
    presence as never,
    redis as never,
    dispatch as never,
    config as never,
  );

  return { prisma, presence, redis, dispatch, config, scheduler };
}

function setTick(scheduler: DispatchScheduler, tick: number): void {
  (scheduler as unknown as { tick: number }).tick = tick;
}

function configureOffers(
  prisma: ReturnType<typeof createPrismaMock>,
  state: {
    expired?: unknown[];
    closed?: unknown[];
    unresolvedForRides?: unknown[];
  } = {},
): void {
  prisma.rideOffer.findMany.mockImplementation(async (args: unknown) => {
    const where =
      (args as { where?: Record<string, unknown> } | undefined)?.where ?? {};

    if (
      (where.expiresAt as { lte?: unknown } | undefined)?.lte !== undefined
    ) {
      return state.expired ?? [];
    }

    if (where.ride !== undefined) {
      return state.closed ?? [];
    }

    if (where.rideId !== undefined) {
      return state.unresolvedForRides ?? [];
    }

    return [];
  });
}

function configureOfferLookup(
  prisma: ReturnType<typeof createPrismaMock>,
  state: {
    orphan?: { expiresAt: Date } | null;
    driverUnresolved?: { id: string } | null;
  } = {},
): void {
  prisma.rideOffer.findFirst.mockImplementation(async (args: unknown) => {
    const where =
      (args as { where?: Record<string, unknown> } | undefined)?.where ?? {};

    if ("rideId" in where) {
      return state.orphan ?? null;
    }

    return state.driverUnresolved ?? null;
  });
}

async function sweepPresence(
  mocks: Mocks,
  drivers: unknown[],
  statuses: Record<string, string | null>,
  freshDrivers: unknown[] = drivers,
): Promise<void> {
  mocks.prisma.driver.findMany.mockResolvedValue(drivers);
  mocks.prisma.driver.findUnique.mockImplementation(
    async (args: { where: { id: string } }) =>
      freshDrivers.find(
        (driver) => (driver as { id: string }).id === args.where.id,
      ) ?? null,
  );
  mocks.presence.currentStatus.mockImplementation(
    async (id: string) => statuses[id] ?? null,
  );
  setTick(mocks.scheduler, PRESENCE_SWEEP_EVERY_TICKS - 1);

  await mocks.scheduler.sweepOnce();
}

describe("DispatchScheduler", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(now);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("overdue offer expiry", () => {
    it("resolves an overdue offer then dispatches the still-searching ride", async () => {
      const mocks = createScheduler();
      configureOffers(mocks.prisma, {
        expired: [offerRow({ id: "offer-1", rideId: "ride-1" })],
      });

      await mocks.scheduler.sweepOnce();

      expect(mocks.prisma.rideOffer.findMany).toHaveBeenCalledWith({
        where: { resolution: null, expiresAt: { lte: new Date(now) } },
        take: 100,
        select: {
          id: true,
          rideId: true,
          ride: { select: { status: true, driverId: true } },
        },
      });
      expect(mocks.dispatch.resolveOffer).toHaveBeenCalledWith(
        "offer-1",
        "EXPIRED",
      );
      expect(mocks.dispatch.dispatchRide).toHaveBeenCalledWith("ride-1");
      expect(
        mocks.dispatch.resolveOffer.mock.invocationCallOrder[0],
      ).toBeLessThan(mocks.dispatch.dispatchRide.mock.invocationCallOrder[0]);
    });

    it("does not dispatch when resolveOffer reports the offer was already gone", async () => {
      const mocks = createScheduler();
      configureOffers(mocks.prisma, {
        expired: [offerRow({ id: "offer-1", rideId: "ride-1" })],
      });
      mocks.dispatch.resolveOffer.mockResolvedValue(false);

      await mocks.scheduler.sweepOnce();

      expect(mocks.dispatch.resolveOffer).toHaveBeenCalledWith(
        "offer-1",
        "EXPIRED",
      );
      expect(mocks.dispatch.dispatchRide).not.toHaveBeenCalled();
    });

    it.each([
      ["ACCEPTED", null],
      ["REQUESTED", driverId],
    ])(
      "does not dispatch a ride whose status is %s and driver is %s",
      async (status, rideDriverId) => {
        const mocks = createScheduler();
        configureOffers(mocks.prisma, {
          expired: [
            offerRow({
              id: "offer-1",
              rideId: "ride-1",
              ride: { status, driverId: rideDriverId },
            }),
          ],
        });

        await mocks.scheduler.sweepOnce();

        expect(mocks.dispatch.resolveOffer).toHaveBeenCalledWith(
          "offer-1",
          "EXPIRED",
        );
        expect(mocks.dispatch.dispatchRide).not.toHaveBeenCalled();
      },
    );
  });

  describe("offers for rides that stopped searching", () => {
    it("resolves every unresolved offer whose ride is closed or assigned", async () => {
      const mocks = createScheduler();
      configureOffers(mocks.prisma, {
        closed: [{ id: "offer-2" }, { id: "offer-3" }],
      });

      await mocks.scheduler.sweepOnce();

      expect(mocks.prisma.rideOffer.findMany).toHaveBeenCalledWith({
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
      expect(mocks.dispatch.resolveOffer.mock.calls).toEqual([
        ["offer-2", "EXPIRED"],
        ["offer-3", "EXPIRED"],
      ]);
      expect(mocks.dispatch.dispatchRide).not.toHaveBeenCalled();
    });

    it("keeps resolving the remaining offers when one resolution throws", async () => {
      const warn = jest
        .spyOn(Logger.prototype, "warn")
        .mockImplementation(() => undefined);
      const mocks = createScheduler();
      configureOffers(mocks.prisma, {
        closed: [{ id: "offer-2" }, { id: "offer-3" }],
      });
      mocks.dispatch.resolveOffer
        .mockRejectedValueOnce(new Error("offer lookup failed"))
        .mockResolvedValueOnce(true);

      await mocks.scheduler.sweepOnce();

      expect(mocks.dispatch.resolveOffer.mock.calls).toEqual([
        ["offer-2", "EXPIRED"],
        ["offer-3", "EXPIRED"],
      ]);
      expect(warn).toHaveBeenCalled();
    });
  });

  describe("orphan offer keys", () => {
    it("scans with MATCH/COUNT and never calls KEYS", async () => {
      const mocks = createScheduler();
      mocks.redis.client.scan.mockResolvedValue(["0", []]);

      await mocks.scheduler.sweepOnce();

      expect(mocks.redis.client.scan).toHaveBeenCalledWith(
        "0",
        "MATCH",
        "driver:*:offer",
        "COUNT",
        100,
      );
      expect(mocks.redis.client.keys).not.toHaveBeenCalled();
    });

    it("cleans an orphan key with no DB row and releases the driver lock", async () => {
      const mocks = createScheduler();
      mocks.redis.client.scan.mockResolvedValueOnce([
        "0",
        ["driver:driver-1:offer"],
      ]);
      mocks.redis.client.get.mockResolvedValue("ride-1");
      configureOfferLookup(mocks.prisma, { orphan: null });

      await mocks.scheduler.sweepOnce();

      expect(mocks.redis.client.get).toHaveBeenCalledWith(
        "driver:driver-1:offer",
      );
      expect(mocks.prisma.rideOffer.findFirst).toHaveBeenCalledWith({
        where: { driverId: "driver-1", rideId: "ride-1", resolution: null },
        select: { expiresAt: true },
      });
      expect(mocks.redis.tryLock).toHaveBeenCalledWith(
        "lock:driver:driver-1",
        DISPATCH_LOCK_TTL_MS,
      );
      expect(mocks.presence.releaseOffer).toHaveBeenCalledWith(
        "driver-1",
        "ride-1",
      );
      expect(mocks.redis.unlock).toHaveBeenCalledWith(
        "lock:driver:driver-1",
        "token:lock:driver:driver-1",
      );
    });

    it("leaves an unexpired unresolved offer alone", async () => {
      const mocks = createScheduler();
      mocks.redis.client.scan.mockResolvedValueOnce([
        "0",
        ["driver:driver-1:offer"],
      ]);
      mocks.redis.client.get.mockResolvedValue("ride-1");
      configureOfferLookup(mocks.prisma, {
        orphan: { expiresAt: new Date(now.getTime() + 5_000) },
      });

      await mocks.scheduler.sweepOnce();

      expect(mocks.redis.tryLock).not.toHaveBeenCalled();
      expect(mocks.presence.releaseOffer).not.toHaveBeenCalled();
    });

    it("cleans an orphan key whose DB offer has expired", async () => {
      const mocks = createScheduler();
      mocks.redis.client.scan.mockResolvedValueOnce([
        "0",
        ["driver:driver-1:offer"],
      ]);
      mocks.redis.client.get.mockResolvedValue("ride-1");
      configureOfferLookup(mocks.prisma, {
        orphan: { expiresAt: new Date(now.getTime() - 1) },
      });

      await mocks.scheduler.sweepOnce();

      expect(mocks.presence.releaseOffer).toHaveBeenCalledWith(
        "driver-1",
        "ride-1",
      );
      expect(mocks.redis.unlock).toHaveBeenCalledWith(
        "lock:driver:driver-1",
        "token:lock:driver:driver-1",
      );
    });

    it("revalidates the DB offer under the lock before releasing", async () => {
      const mocks = createScheduler();
      mocks.redis.client.scan.mockResolvedValueOnce([
        "0",
        ["driver:driver-1:offer"],
      ]);
      mocks.redis.client.get.mockResolvedValue("ride-1");
      mocks.prisma.rideOffer.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          expiresAt: new Date(now.getTime() + 5_000),
        });

      await mocks.scheduler.sweepOnce();

      expect(mocks.prisma.rideOffer.findFirst).toHaveBeenCalledTimes(2);
      expect(mocks.redis.tryLock).toHaveBeenCalledWith(
        "lock:driver:driver-1",
        DISPATCH_LOCK_TTL_MS,
      );
      expect(
        mocks.prisma.rideOffer.findFirst.mock.invocationCallOrder[1],
      ).toBeGreaterThan(mocks.redis.tryLock.mock.invocationCallOrder[0]);
      expect(mocks.presence.releaseOffer).not.toHaveBeenCalled();
      expect(mocks.redis.unlock).toHaveBeenCalledWith(
        "lock:driver:driver-1",
        "token:lock:driver:driver-1",
      );
    });

    it("skips cleanup when the driver lock is held", async () => {
      const mocks = createScheduler();
      mocks.redis.client.scan.mockResolvedValueOnce([
        "0",
        ["driver:driver-1:offer"],
      ]);
      mocks.redis.client.get.mockResolvedValue("ride-1");
      configureOfferLookup(mocks.prisma, { orphan: null });
      mocks.redis.tryLock.mockResolvedValue(null);

      await mocks.scheduler.sweepOnce();

      expect(mocks.presence.releaseOffer).not.toHaveBeenCalled();
      expect(mocks.redis.unlock).not.toHaveBeenCalled();
    });

    it("skips malformed keys and keys with no ride id", async () => {
      const mocks = createScheduler();
      mocks.redis.client.scan.mockResolvedValueOnce([
        "0",
        ["driver:not-an-offer", "driver::offer", "driver:driver-2:offer"],
      ]);
      mocks.redis.client.get.mockResolvedValue(null);

      await mocks.scheduler.sweepOnce();

      expect(mocks.redis.client.get).toHaveBeenCalledTimes(1);
      expect(mocks.redis.client.get).toHaveBeenCalledWith(
        "driver:driver-2:offer",
      );
      expect(mocks.presence.releaseOffer).not.toHaveBeenCalled();
    });
  });

  describe("interrupted dispatch recovery", () => {
    it("recovers a searching ride with no unexpired offer using the default cutoff", async () => {
      const mocks = createScheduler();
      mocks.prisma.ride.findMany.mockResolvedValue([{ id: "ride-1" }]);
      configureOffers(mocks.prisma, { unresolvedForRides: [] });

      await mocks.scheduler.sweepOnce();

      expect(mocks.prisma.ride.findMany).toHaveBeenCalledWith({
        where: {
          status: "REQUESTED",
          driverId: null,
          dispatchExhaustedAt: null,
          requestedAt: { gte: defaultCutoff },
        },
        select: { id: true },
        take: 25,
      });
      expect(mocks.prisma.rideOffer.findMany).toHaveBeenCalledWith({
        where: {
          rideId: { in: ["ride-1"] },
          resolution: null,
          expiresAt: { gt: new Date(now) },
        },
        select: { rideId: true },
      });
      expect(mocks.dispatch.dispatchRide).toHaveBeenCalledWith("ride-1");
    });

    it("uses RIDE_REQUEST_TTL_SECONDS for the recovery cutoff", async () => {
      const mocks = createScheduler({ rideRequestTtlSeconds: 60 });
      mocks.prisma.ride.findMany.mockResolvedValue([{ id: "ride-1" }]);

      await mocks.scheduler.sweepOnce();

      expect(mocks.prisma.ride.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            requestedAt: { gte: new Date(now.getTime() - 60_000) },
          }),
        }),
      );
    });

    it("does not recover a ride that still has an unexpired offer", async () => {
      const mocks = createScheduler();
      mocks.prisma.ride.findMany.mockResolvedValue([
        { id: "ride-1" },
        { id: "ride-2" },
      ]);
      configureOffers(mocks.prisma, {
        unresolvedForRides: [{ rideId: "ride-1" }],
      });

      await mocks.scheduler.sweepOnce();

      expect(mocks.dispatch.dispatchRide).toHaveBeenCalledTimes(1);
      expect(mocks.dispatch.dispatchRide).toHaveBeenCalledWith("ride-2");
    });

    it("only queries rides without dispatch exhaustion", async () => {
      const mocks = createScheduler();

      await mocks.scheduler.sweepOnce();

      expect(mocks.prisma.ride.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ dispatchExhaustedAt: null }),
        }),
      );
    });

    it("continues recovering after one dispatch throws", async () => {
      const warn = jest
        .spyOn(Logger.prototype, "warn")
        .mockImplementation(() => undefined);
      const mocks = createScheduler();
      mocks.prisma.ride.findMany.mockResolvedValue([
        { id: "ride-1" },
        { id: "ride-2" },
      ]);
      mocks.dispatch.dispatchRide
        .mockRejectedValueOnce(new Error("dispatch failed"))
        .mockResolvedValueOnce(undefined);

      await mocks.scheduler.sweepOnce();

      expect(mocks.dispatch.dispatchRide.mock.calls).toEqual([
        ["ride-1"],
        ["ride-2"],
      ]);
      expect(warn).toHaveBeenCalled();
    });
  });

  describe("presence reconciliation", () => {
    it("runs the presence sweep on the tenth tick only", async () => {
      const mocks = createScheduler();
      mocks.prisma.driver.findMany.mockResolvedValue([]);

      await mocks.scheduler.sweepOnce();
      expect(mocks.presence.currentStatus).not.toHaveBeenCalled();

      setTick(mocks.scheduler, PRESENCE_SWEEP_EVERY_TICKS - 2);
      await mocks.scheduler.sweepOnce();
      expect(mocks.presence.currentStatus).not.toHaveBeenCalled();

      setTick(mocks.scheduler, PRESENCE_SWEEP_EVERY_TICKS - 1);
      await mocks.scheduler.sweepOnce();
      expect(mocks.presence.currentStatus).toHaveBeenCalledTimes(0);

      mocks.prisma.driver.findMany.mockResolvedValue([driverRow()]);
      mocks.prisma.driver.findUnique.mockResolvedValue(driverRow());
      setTick(mocks.scheduler, PRESENCE_SWEEP_EVERY_TICKS - 1);
      await mocks.scheduler.sweepOnce();
      expect(mocks.presence.currentStatus).toHaveBeenCalledWith(driverId);
    });

    it("queries drivers with a city or a non-offline status", async () => {
      const mocks = createScheduler();

      await sweepPresence(mocks, [], {});

      expect(mocks.prisma.driver.findMany).toHaveBeenCalledWith({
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
    });

    it("re-fetches driver state and Redis status under the lock before branching", async () => {
      const mocks = createScheduler();
      const stale = driverRow({ status: "IDLE", rides: [] });
      const fresh = driverRow({
        status: "BUSY",
        rides: [{ id: "ride-1" }],
      });

      await sweepPresence(
        mocks,
        [stale],
        { [driverId]: "BUSY" },
        [fresh],
      );

      expect(mocks.redis.tryLock).toHaveBeenCalledWith(
        `lock:driver:${driverId}`,
        DISPATCH_LOCK_TTL_MS,
      );
      expect(mocks.prisma.driver.findUnique).toHaveBeenCalledWith({
        where: { id: driverId },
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
      expect(
        mocks.prisma.driver.findUnique.mock.invocationCallOrder[0],
      ).toBeGreaterThan(mocks.redis.tryLock.mock.invocationCallOrder[0]);
      expect(
        mocks.presence.currentStatus.mock.invocationCallOrder[0],
      ).toBeGreaterThan(mocks.redis.tryLock.mock.invocationCallOrder[0]);
      expect(mocks.redis.client.set).not.toHaveBeenCalled();
      expect(mocks.presence.addToGeo).not.toHaveBeenCalled();
      expect(mocks.presence.setBusy).not.toHaveBeenCalled();
      expect(mocks.presence.setOffline).not.toHaveBeenCalled();
      expect(mocks.prisma.driver.update).not.toHaveBeenCalled();
      expect(mocks.redis.unlock).toHaveBeenCalledWith(
        `lock:driver:${driverId}`,
        `token:lock:driver:${driverId}`,
      );
    });

    it("marks a stale idle driver offline and removes them from GEO", async () => {
      const mocks = createScheduler();

      await sweepPresence(
        mocks,
        [driverRow({ status: "IDLE", rides: [] })],
        { [driverId]: null },
      );

      expect(mocks.prisma.driver.update).toHaveBeenCalledWith({
        where: { id: driverId },
        data: { status: "OFFLINE", isOnline: false, isAvailable: false },
      });
      expect(mocks.presence.setOffline).toHaveBeenCalledWith(driverId, cityId);
      expect(mocks.redis.client.del).toHaveBeenCalledWith(
        driverOfferKey(driverId),
      );
      expect(mocks.redis.unlock).toHaveBeenCalledWith(
        `lock:driver:${driverId}`,
        `token:lock:driver:${driverId}`,
      );
    });

    it("repairs an already-offline driver whose Redis key survived", async () => {
      const mocks = createScheduler();

      await sweepPresence(
        mocks,
        [driverRow({ status: "OFFLINE", rides: [] })],
        { [driverId]: "IDLE" },
      );

      expect(mocks.presence.setOffline).toHaveBeenCalledWith(driverId, cityId);
      expect(mocks.redis.client.del).toHaveBeenCalledWith(
        driverOfferKey(driverId),
      );
      expect(mocks.prisma.driver.update).not.toHaveBeenCalled();
    });

    it("sets an active-ride driver with a missing key BUSY instead of offline", async () => {
      const mocks = createScheduler();

      await sweepPresence(
        mocks,
        [driverRow({ status: "IDLE", rides: [{ id: "ride-1" }] })],
        { [driverId]: null },
      );

      expect(mocks.prisma.driver.update).toHaveBeenCalledWith({
        where: { id: driverId },
        data: { status: "BUSY", isOnline: true, isAvailable: false },
      });
      expect(mocks.presence.setBusy).toHaveBeenCalledWith(driverId, cityId);
      expect(mocks.presence.setOffline).not.toHaveBeenCalled();
    });

    it("promotes an IDLE driver with an active ride to BUSY", async () => {
      const mocks = createScheduler();

      await sweepPresence(
        mocks,
        [driverRow({ status: "IDLE", rides: [{ id: "ride-1" }] })],
        { [driverId]: "IDLE" },
      );

      expect(mocks.prisma.driver.update).toHaveBeenCalledWith({
        where: { id: driverId },
        data: { status: "BUSY", isOnline: true, isAvailable: false },
      });
      expect(mocks.presence.setBusy).toHaveBeenCalledWith(driverId, cityId);
    });

    it("repairs a BUSY driver with no active ride back to IDLE", async () => {
      const mocks = createScheduler();

      await sweepPresence(
        mocks,
        [driverRow({ status: "BUSY", rides: [] })],
        { [driverId]: "BUSY" },
      );

      expect(mocks.prisma.driver.updateMany).toHaveBeenCalledWith({
        where: { id: driverId, status: "BUSY" },
        data: { status: "IDLE", isOnline: true, isAvailable: true },
      });
      expect(mocks.redis.client.set).toHaveBeenCalledWith(
        driverStatusKey(driverId),
        "IDLE",
        "PX",
        DRIVER_STATUS_TTL_MS,
      );
      expect(mocks.presence.addToGeo).toHaveBeenCalledWith(
        cityId,
        driverId,
        30.0444196,
        31.2357116,
      );
      expect(mocks.presence.setBusy).not.toHaveBeenCalled();
    });

    it("does not resurrect a driver made offline during stale BUSY repair", async () => {
      const mocks = createScheduler();
      mocks.prisma.driver.updateMany.mockResolvedValue({ count: 0 });

      await sweepPresence(
        mocks,
        [driverRow({ status: "BUSY", rides: [] })],
        { [driverId]: "BUSY" },
      );

      expect(mocks.prisma.driver.updateMany).toHaveBeenCalledWith({
        where: { id: driverId, status: "BUSY" },
        data: { status: "IDLE", isOnline: true, isAvailable: true },
      });
      expect(mocks.redis.client.set).not.toHaveBeenCalled();
      expect(mocks.presence.addToGeo).not.toHaveBeenCalled();
      expect(mocks.presence.setBusy).not.toHaveBeenCalled();
    });

    it("clears the offer key when the DB is BUSY but Redis is OFFERED", async () => {
      const mocks = createScheduler();

      await sweepPresence(
        mocks,
        [driverRow({ status: "BUSY", rides: [{ id: "ride-1" }] })],
        { [driverId]: "OFFERED" },
      );

      expect(mocks.presence.setBusy).toHaveBeenCalledWith(driverId, cityId);
      expect(mocks.redis.client.del).toHaveBeenCalledWith(
        driverOfferKey(driverId),
      );
    });

    it("sets Redis BUSY when the DB is BUSY but Redis is IDLE", async () => {
      const mocks = createScheduler();

      await sweepPresence(
        mocks,
        [driverRow({ status: "BUSY", rides: [{ id: "ride-1" }] })],
        { [driverId]: "IDLE" },
      );

      expect(mocks.presence.setBusy).toHaveBeenCalledWith(driverId, cityId);
      expect(mocks.redis.client.del).not.toHaveBeenCalled();
    });

    it("restores IDLE and GEO after a failed completion cleanup", async () => {
      const mocks = createScheduler();

      await sweepPresence(
        mocks,
        [driverRow({ status: "IDLE", rides: [] })],
        { [driverId]: "BUSY" },
      );

      expect(mocks.redis.client.set).toHaveBeenCalledWith(
        driverStatusKey(driverId),
        "IDLE",
        "PX",
        DRIVER_STATUS_TTL_MS,
      );
      expect(mocks.presence.addToGeo).toHaveBeenCalledWith(
        cityId,
        driverId,
        30.0444196,
        31.2357116,
      );
      expect(mocks.prisma.driver.update).not.toHaveBeenCalled();
    });

    it("marks a DB IDLE driver without a city OFFLINE", async () => {
      const mocks = createScheduler();

      await sweepPresence(
        mocks,
        [driverRow({ status: "IDLE", cityId: null, rides: [] })],
        { [driverId]: "IDLE" },
      );

      expect(mocks.prisma.driver.update).toHaveBeenCalledWith({
        where: { id: driverId },
        data: { status: "OFFLINE", isOnline: false, isAvailable: false },
      });
      expect(mocks.presence.setOffline).toHaveBeenCalledWith(driverId, null);
      expect(mocks.redis.client.del).toHaveBeenCalledWith(
        driverOfferKey(driverId),
      );
    });

    it("clears a stuck OFFERED status when the DB has no unresolved offer", async () => {
      const mocks = createScheduler();
      configureOfferLookup(mocks.prisma, { driverUnresolved: null });

      await sweepPresence(
        mocks,
        [driverRow({ status: "IDLE", rides: [] })],
        { [driverId]: "OFFERED" },
      );

      expect(mocks.prisma.rideOffer.findFirst).toHaveBeenCalledWith({
        where: { driverId, resolution: null },
        select: { id: true },
      });
      expect(mocks.redis.client.del).toHaveBeenCalledWith(
        driverOfferKey(driverId),
      );
      expect(mocks.redis.client.set).toHaveBeenCalledWith(
        driverStatusKey(driverId),
        "IDLE",
        "PX",
        DRIVER_STATUS_TTL_MS,
      );
      expect(mocks.presence.addToGeo).toHaveBeenCalledWith(
        cityId,
        driverId,
        30.0444196,
        31.2357116,
      );
    });

    it("leaves a legitimate OFFERED status with an unresolved DB offer untouched", async () => {
      const mocks = createScheduler();
      configureOfferLookup(mocks.prisma, {
        driverUnresolved: { id: "offer-1" },
      });

      await sweepPresence(
        mocks,
        [driverRow({ status: "IDLE", rides: [] })],
        { [driverId]: "OFFERED" },
      );

      expect(mocks.redis.client.del).not.toHaveBeenCalled();
      expect(mocks.redis.client.set).not.toHaveBeenCalled();
      expect(mocks.presence.addToGeo).not.toHaveBeenCalled();
      expect(mocks.presence.setBusy).not.toHaveBeenCalled();
      expect(mocks.presence.setOffline).not.toHaveBeenCalled();
    });

    it("does not write presence state when the driver lock is held", async () => {
      const mocks = createScheduler();
      mocks.redis.tryLock.mockResolvedValue(null);

      await sweepPresence(
        mocks,
        [driverRow({ status: "IDLE", rides: [] })],
        { [driverId]: null },
      );

      expect(mocks.prisma.driver.update).not.toHaveBeenCalled();
      expect(mocks.presence.setOffline).not.toHaveBeenCalled();
      expect(mocks.presence.setBusy).not.toHaveBeenCalled();
      expect(mocks.redis.unlock).not.toHaveBeenCalled();
    });

    it("does not start a second sweep while one is still running", async () => {
      const mocks = createScheduler();
      let releaseFind!: (rows: unknown[]) => void;
      mocks.prisma.rideOffer.findMany.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseFind = resolve;
          }),
      );

      const first = mocks.scheduler.sweepOnce();
      const second = mocks.scheduler.sweepOnce();

      await second;
      expect(mocks.prisma.rideOffer.findMany).toHaveBeenCalledTimes(1);

      releaseFind([]);
      await first;
    });
  });

  describe("dependency metadata", () => {
    it("declares ConfigService as a runtime dependency for Nest DI", () => {
      const parameterTypes = Reflect.getMetadata(
        "design:paramtypes",
        DispatchScheduler,
      ) as unknown[];

      expect((parameterTypes[4] as { name: string }).name).toBe(
        "ConfigService",
      );
    });
  });

  describe("lifecycle", () => {
    it("starts a one-second interval, unrefs it, and clears it on destroy", () => {
      jest.useRealTimers();
      const fakeTimer = { unref: jest.fn() } as unknown as ReturnType<
        typeof setInterval
      >;
      const setIntervalSpy = jest
        .spyOn(global, "setInterval")
        .mockReturnValue(fakeTimer as never);
      const clearIntervalSpy = jest
        .spyOn(global, "clearInterval")
        .mockImplementation(() => undefined);
      const { scheduler } = createScheduler();

      scheduler.onModuleInit();

      expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 1000);
      expect(DISPATCH_TICK_MS).toBe(1000);
      expect(fakeTimer.unref).toHaveBeenCalledTimes(1);

      scheduler.onModuleDestroy();

      expect(clearIntervalSpy).toHaveBeenCalledWith(fakeTimer);
    });
  });
});
