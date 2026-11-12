import { Logger } from "@nestjs/common";
import type { OfferClosedReason } from "@repo/shared";
import {
  DISPATCH_LOCK_TTL_MS,
  MAX_DISPATCH_CANDIDATES,
  OFFER_TTL_MS,
} from "../../src/dispatch/dispatch.constants";
import { DispatchService } from "../../src/dispatch/dispatch.service";
import { Prisma } from "../../src/generated/prisma/client";

// The service only needs these Nest providers for metadata at runtime.
jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

jest.mock("../../src/cities/city.service", () => ({
  CityService: class CityService {},
}));

jest.mock("../../src/dispatch/presence.service", () => ({
  PresenceService: class PresenceService {},
}));

jest.mock("../../src/redis/redis.service", () => ({
  RedisService: class RedisService {},
}));

jest.mock("../../src/realtime/realtime.gateway", () => ({
  RealtimeGateway: class RealtimeGateway {},
}));

const now = new Date("2026-11-12T10:00:00.000Z");
const rideId = "ride-1";
const riderId = "rider-1";
const cityId = "city-1";
const rideLockToken = "ride-lock-token";

function driverLockToken(driverId: string): string {
  return `driver-lock-token:${driverId}`;
}

function rideRow(overrides: Record<string, unknown> = {}) {
  return {
    id: rideId,
    riderId,
    cityId,
    status: "REQUESTED",
    driverId: null,
    pickupLatitude: new Prisma.Decimal("30.04441960"),
    pickupLongitude: new Prisma.Decimal("31.23571160"),
    pickupAddress: "Tahrir Square",
    dropoffLatitude: new Prisma.Decimal("30.06263000"),
    dropoffLongitude: new Prisma.Decimal("31.24967000"),
    dropoffAddress: "Ramses Station",
    estimatedDistance: new Prisma.Decimal("5.50"),
    estimatedDuration: 900,
    estimatedFare: new Prisma.Decimal("42.50"),
    requestedAt: new Date("2026-11-12T09:59:50.000Z"),
    dispatchExhaustedAt: null,
    ...overrides,
  };
}

function offerRow(overrides: Record<string, unknown> = {}) {
  const shownAt = new Date(now);
  return {
    id: "offer-1",
    rideId,
    driverId: "driver-1",
    fareAtOffer: new Prisma.Decimal("42.50"),
    shownAt,
    expiresAt: new Date(shownAt.getTime() + OFFER_TTL_MS),
    resolution: null,
    resolvedAt: null,
    ...overrides,
  };
}

function createPrismaMock() {
  return {
    ride: {
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    rideOffer: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
    driver: {
      findMany: jest.fn(),
    },
  };
}

function createPresenceMock() {
  return {
    candidates: jest.fn(),
    claimOffer: jest.fn(),
    releaseOffer: jest.fn(),
  };
}

function createRedisMock() {
  return {
    tryLock: jest.fn(),
    unlock: jest.fn(),
  };
}

function createRealtimeMock() {
  return {
    emitRideOffer: jest.fn(),
    emitOfferClosed: jest.fn(),
    emitRideNoDrivers: jest.fn(),
  };
}

function createCitiesMock() {
  return {
    resolve: jest.fn(),
  };
}

type Mocks = {
  prisma: ReturnType<typeof createPrismaMock>;
  presence: ReturnType<typeof createPresenceMock>;
  redis: ReturnType<typeof createRedisMock>;
  realtime: ReturnType<typeof createRealtimeMock>;
  cities: ReturnType<typeof createCitiesMock>;
  service: DispatchService;
};

function createService(): Mocks {
  const prisma = createPrismaMock();
  const presence = createPresenceMock();
  const redis = createRedisMock();
  const realtime = createRealtimeMock();
  const cities = createCitiesMock();

  redis.tryLock.mockImplementation(async (key: string) =>
    key.startsWith("lock:ride:")
      ? rideLockToken
      : driverLockToken(key.replace("lock:driver:", "")),
  );
  redis.unlock.mockResolvedValue(undefined);

  presence.candidates.mockResolvedValue([]);
  presence.claimOffer.mockResolvedValue(true);
  presence.releaseOffer.mockResolvedValue(true);

  prisma.ride.findUnique.mockResolvedValue(rideRow());
  prisma.ride.update.mockResolvedValue(rideRow());
  prisma.ride.updateMany.mockResolvedValue({ count: 1 });
  prisma.rideOffer.findFirst.mockResolvedValue(null);
  prisma.rideOffer.findMany.mockResolvedValue([]);
  prisma.rideOffer.findUnique.mockResolvedValue(null);
  prisma.rideOffer.create.mockResolvedValue(offerRow());
  prisma.rideOffer.updateMany.mockResolvedValue({ count: 1 });
  prisma.driver.findMany.mockResolvedValue([]);

  const service = new DispatchService(
    prisma as never,
    cities as never,
    presence as never,
    redis as never,
    realtime as never,
  );

  return { prisma, presence, redis, realtime, cities, service };
}

function candidate(driverId: string, distanceKm: number) {
  return { driverId, distanceKm };
}

describe("DispatchService", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(now);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("dispatchRide", () => {
    it("offers the ride to the nearest eligible driver with a 15-second window", async () => {
      const { prisma, presence, redis, realtime, service } = createService();
      const shownAt = new Date(now);
      const expiresAt = new Date(now.getTime() + OFFER_TTL_MS);

      presence.candidates.mockResolvedValue([
        candidate("driver-1", 1.234),
        candidate("driver-2", 2.5),
      ]);
      prisma.driver.findMany.mockResolvedValue([{ id: "driver-1" }]);
      prisma.rideOffer.create.mockResolvedValue(
        offerRow({ driverId: "driver-1", shownAt, expiresAt }),
      );

      await service.dispatchRide(rideId);

      expect(presence.candidates).toHaveBeenCalledWith(
        cityId,
        30.0444196,
        31.2357116,
        MAX_DISPATCH_CANDIDATES,
      );
      expect(
        prisma.rideOffer.findFirst.mock.invocationCallOrder[0],
      ).toBeLessThan(presence.candidates.mock.invocationCallOrder[0]);
      expect(prisma.rideOffer.create).toHaveBeenCalledTimes(1);
      expect(prisma.rideOffer.create).toHaveBeenCalledWith({
        data: {
          rideId,
          driverId: "driver-1",
          fareAtOffer: new Prisma.Decimal("42.50"),
          shownAt,
          expiresAt,
        },
      });

      const created = prisma.rideOffer.create.mock.calls[0][0].data;
      expect(created.fareAtOffer.toFixed(2)).toBe("42.50");
      expect(created.expiresAt.getTime() - created.shownAt.getTime()).toBe(
        OFFER_TTL_MS,
      );

      expect(realtime.emitRideOffer).toHaveBeenCalledTimes(1);
      expect(realtime.emitRideOffer).toHaveBeenCalledWith("driver-1", {
        rideId,
        fare: "42.50",
        pickup: {
          latitude: 30.0444196,
          longitude: 31.2357116,
          address: "Tahrir Square",
        },
        dropoff: {
          latitude: 30.06263,
          longitude: 31.24967,
          address: "Ramses Station",
        },
        estimatedDistance: "5.50",
        estimatedDuration: 900,
        distanceToPickupKm: 1.23,
        requestedAt: "2026-11-12T09:59:50.000Z",
        shownAt: shownAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
      });

      expect(presence.claimOffer).toHaveBeenCalledTimes(1);
      expect(presence.claimOffer).toHaveBeenCalledWith(
        "driver-1",
        cityId,
        rideId,
      );
      expect(presence.claimOffer).not.toHaveBeenCalledWith(
        "driver-2",
        cityId,
        rideId,
      );
      expect(redis.tryLock).toHaveBeenCalledWith(
        "lock:driver:driver-1",
        DISPATCH_LOCK_TTL_MS,
      );
      expect(redis.unlock).toHaveBeenCalledWith(
        "lock:driver:driver-1",
        driverLockToken("driver-1"),
      );
      expect(redis.unlock).toHaveBeenCalledWith(
        "lock:ride:ride-1",
        rideLockToken,
      );
      expect(prisma.ride.updateMany).not.toHaveBeenCalled();
      expect(realtime.emitRideNoDrivers).not.toHaveBeenCalled();
    });

    it("falls through to the next candidate when the Redis claim fails", async () => {
      const { prisma, presence, redis, realtime, service } = createService();

      presence.candidates.mockResolvedValue([
        candidate("driver-1", 1),
        candidate("driver-2", 2),
      ]);
      prisma.driver.findMany.mockResolvedValue([
        { id: "driver-1" },
        { id: "driver-2" },
      ]);
      presence.claimOffer
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true);

      await service.dispatchRide(rideId);

      expect(presence.claimOffer.mock.calls).toEqual([
        ["driver-1", cityId, rideId],
        ["driver-2", cityId, rideId],
      ]);
      expect(prisma.rideOffer.create).toHaveBeenCalledTimes(1);
      expect(prisma.rideOffer.create.mock.calls[0][0].data.driverId).toBe(
        "driver-2",
      );
      expect(realtime.emitRideOffer).toHaveBeenCalledWith(
        "driver-2",
        expect.objectContaining({ rideId }),
      );
      expect(realtime.emitRideOffer).not.toHaveBeenCalledWith(
        "driver-1",
        expect.anything(),
      );
      expect(presence.releaseOffer).not.toHaveBeenCalled();
      expect(redis.unlock).toHaveBeenCalledWith(
        "lock:driver:driver-1",
        driverLockToken("driver-1"),
      );
      expect(redis.unlock).toHaveBeenCalledWith(
        "lock:driver:driver-2",
        driverLockToken("driver-2"),
      );
    });

    it("queries only the ride city and approved, idle, available drivers", async () => {
      const { prisma, presence, realtime, service } = createService();

      presence.candidates.mockResolvedValue([
        candidate("driver-1", 1),
        candidate("driver-2", 2),
      ]);
      prisma.driver.findMany.mockResolvedValue([{ id: "driver-1" }]);

      await service.dispatchRide(rideId);

      expect(presence.candidates).toHaveBeenCalledWith(
        cityId,
        30.0444196,
        31.2357116,
        MAX_DISPATCH_CANDIDATES,
      );
      expect(prisma.driver.findMany).toHaveBeenCalledWith({
        where: {
          id: { in: ["driver-1", "driver-2"] },
          status: "IDLE",
          isAvailable: true,
          cityId,
          vehicle: { is: { approvalStatus: "APPROVED" } },
        },
        select: { id: true },
      });
      expect(prisma.rideOffer.create).toHaveBeenCalledTimes(1);
      expect(prisma.rideOffer.create.mock.calls[0][0].data.driverId).toBe(
        "driver-1",
      );
      expect(realtime.emitRideOffer).toHaveBeenCalledTimes(1);
    });

    it("excludes a driver with any prior offer for the ride even at an older fare", async () => {
      const { prisma, presence, realtime, service } = createService();

      presence.candidates.mockResolvedValue([
        candidate("driver-1", 1),
        candidate("driver-2", 2),
      ]);
      prisma.rideOffer.findMany.mockResolvedValue([{ driverId: "driver-1" }]);
      prisma.driver.findMany.mockResolvedValue([
        { id: "driver-1" },
        { id: "driver-2" },
      ]);

      await service.dispatchRide(rideId);

      expect(prisma.rideOffer.findMany).toHaveBeenCalledWith({
        where: { rideId },
        select: { driverId: true },
      });
      expect(presence.claimOffer).toHaveBeenCalledTimes(1);
      expect(presence.claimOffer).toHaveBeenCalledWith(
        "driver-2",
        cityId,
        rideId,
      );
      expect(presence.claimOffer).not.toHaveBeenCalledWith(
        "driver-1",
        cityId,
        rideId,
      );
      expect(prisma.rideOffer.create).toHaveBeenCalledTimes(1);
      expect(prisma.rideOffer.create.mock.calls[0][0].data.driverId).toBe(
        "driver-2",
      );
      expect(realtime.emitRideOffer).toHaveBeenCalledWith(
        "driver-2",
        expect.objectContaining({ rideId }),
      );
    });

    it("does not offer to a candidate that fails the idle/available query", async () => {
      const { prisma, presence, realtime, service } = createService();

      presence.candidates.mockResolvedValue([candidate("driver-1", 1)]);
      prisma.driver.findMany.mockResolvedValue([]);

      await service.dispatchRide(rideId);

      expect(prisma.driver.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: "IDLE",
            isAvailable: true,
          }),
        }),
      );
      expect(presence.claimOffer).not.toHaveBeenCalled();
      expect(prisma.rideOffer.create).not.toHaveBeenCalled();
      expect(realtime.emitRideOffer).not.toHaveBeenCalled();
    });

    it("does not offer to a candidate without an approved vehicle", async () => {
      const { prisma, presence, realtime, service } = createService();

      presence.candidates.mockResolvedValue([candidate("driver-1", 1)]);
      prisma.driver.findMany.mockResolvedValue([]);

      await service.dispatchRide(rideId);

      expect(prisma.driver.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            vehicle: { is: { approvalStatus: "APPROVED" } },
          }),
        }),
      );
      expect(presence.claimOffer).not.toHaveBeenCalled();
      expect(prisma.rideOffer.create).not.toHaveBeenCalled();
      expect(realtime.emitRideOffer).not.toHaveBeenCalled();
    });

    it("marks dispatch exhausted when candidates exist but none are eligible", async () => {
      const { prisma, presence, realtime, service } = createService();

      presence.candidates.mockResolvedValue([candidate("driver-1", 1)]);
      prisma.driver.findMany.mockResolvedValue([]);

      await service.dispatchRide(rideId);

      expect(presence.claimOffer).not.toHaveBeenCalled();
      expect(prisma.rideOffer.create).not.toHaveBeenCalled();
      expect(realtime.emitRideOffer).not.toHaveBeenCalled();
      expect(prisma.ride.updateMany).toHaveBeenCalledWith({
        where: {
          id: rideId,
          status: "REQUESTED",
          driverId: null,
          dispatchExhaustedAt: null,
        },
        data: { dispatchExhaustedAt: new Date(now) },
      });
      expect(realtime.emitRideNoDrivers).toHaveBeenCalledWith(riderId, {
        rideId,
      });
    });

    it("returns without dispatching when an unresolved offer is still active", async () => {
      const { prisma, presence, redis, realtime, service } = createService();

      prisma.rideOffer.findFirst.mockResolvedValue({
        id: "offer-1",
        expiresAt: new Date(now.getTime() + 5_000),
      });

      await service.dispatchRide(rideId);

      expect(prisma.rideOffer.findFirst).toHaveBeenCalledWith({
        where: { rideId, resolution: null },
        select: { id: true, expiresAt: true },
      });
      expect(presence.candidates).not.toHaveBeenCalled();
      expect(prisma.driver.findMany).not.toHaveBeenCalled();
      expect(prisma.rideOffer.create).not.toHaveBeenCalled();
      expect(prisma.ride.updateMany).not.toHaveBeenCalled();
      expect(realtime.emitRideOffer).not.toHaveBeenCalled();
      expect(realtime.emitRideNoDrivers).not.toHaveBeenCalled();
      expect(redis.unlock).toHaveBeenCalledWith(
        "lock:ride:ride-1",
        rideLockToken,
      );
    });

    it("expires an overdue offer and does not dispatch in the same tick", async () => {
      const { prisma, presence, realtime, service } = createService();

      prisma.rideOffer.findFirst.mockResolvedValue({
        id: "offer-1",
        expiresAt: new Date(now.getTime() - 1_000),
      });
      prisma.rideOffer.findUnique.mockResolvedValue({
        id: "offer-1",
        rideId,
        driverId: "driver-1",
      });

      await service.dispatchRide(rideId);

      expect(prisma.rideOffer.updateMany).toHaveBeenCalledWith({
        where: { id: "offer-1", resolution: null },
        data: { resolution: "EXPIRED", resolvedAt: new Date(now) },
      });
      expect(presence.releaseOffer).toHaveBeenCalledWith("driver-1", rideId);
      expect(realtime.emitOfferClosed).toHaveBeenCalledWith("driver-1", {
        rideId,
        reason: "EXPIRED",
      });
      expect(presence.candidates).not.toHaveBeenCalled();
      expect(prisma.rideOffer.create).not.toHaveBeenCalled();
      expect(prisma.ride.updateMany).not.toHaveBeenCalled();
      expect(realtime.emitRideOffer).not.toHaveBeenCalled();
      expect(realtime.emitRideNoDrivers).not.toHaveBeenCalled();
    });

    it("marks dispatch exhausted and notifies the rider when no candidates exist", async () => {
      const { prisma, presence, realtime, service } = createService();

      presence.candidates.mockResolvedValue([]);

      await service.dispatchRide(rideId);

      expect(prisma.ride.updateMany).toHaveBeenCalledTimes(1);
      expect(prisma.ride.updateMany).toHaveBeenCalledWith({
        where: {
          id: rideId,
          status: "REQUESTED",
          driverId: null,
          dispatchExhaustedAt: null,
        },
        data: { dispatchExhaustedAt: new Date(now) },
      });
      expect(realtime.emitRideNoDrivers).toHaveBeenCalledWith(riderId, {
        rideId,
      });
      expect(prisma.rideOffer.create).not.toHaveBeenCalled();
      expect(realtime.emitRideOffer).not.toHaveBeenCalled();
    });

    it.each(["ACCEPTED", "CANCELLED", "IN_PROGRESS", "COMPLETED"] as const)(
      "does not dispatch a %s ride",
      async (status) => {
        const { prisma, presence, realtime, service } = createService();
        prisma.ride.findUnique.mockResolvedValue(rideRow({ status }));

        await service.dispatchRide(rideId);

        expect(presence.candidates).not.toHaveBeenCalled();
        expect(prisma.rideOffer.create).not.toHaveBeenCalled();
        expect(prisma.ride.updateMany).not.toHaveBeenCalled();
        expect(realtime.emitRideOffer).not.toHaveBeenCalled();
        expect(realtime.emitRideNoDrivers).not.toHaveBeenCalled();
      },
    );

    it("does not dispatch when the ride already has a driver", async () => {
      const { prisma, presence, realtime, service } = createService();
      prisma.ride.findUnique.mockResolvedValue(
        rideRow({ driverId: "driver-9" }),
      );

      await service.dispatchRide(rideId);

      expect(presence.candidates).not.toHaveBeenCalled();
      expect(prisma.rideOffer.create).not.toHaveBeenCalled();
      expect(realtime.emitRideOffer).not.toHaveBeenCalled();
      expect(realtime.emitRideNoDrivers).not.toHaveBeenCalled();
    });

    it("does not dispatch when dispatch exhaustion is already recorded", async () => {
      const { prisma, presence, realtime, service } = createService();
      prisma.ride.findUnique.mockResolvedValue(
        rideRow({ dispatchExhaustedAt: new Date(now.getTime() - 1_000) }),
      );

      await service.dispatchRide(rideId);

      expect(presence.candidates).not.toHaveBeenCalled();
      expect(prisma.rideOffer.create).not.toHaveBeenCalled();
      expect(realtime.emitRideOffer).not.toHaveBeenCalled();
      expect(realtime.emitRideNoDrivers).not.toHaveBeenCalled();
    });

    it("releases the ride lock and rethrows when offer creation fails", async () => {
      const { prisma, presence, redis, realtime, service } = createService();

      presence.candidates.mockResolvedValue([candidate("driver-1", 1)]);
      prisma.driver.findMany.mockResolvedValue([{ id: "driver-1" }]);
      prisma.rideOffer.create.mockRejectedValue(new Error("insert failed"));

      await expect(service.dispatchRide(rideId)).rejects.toThrow(
        "insert failed",
      );

      expect(presence.releaseOffer).toHaveBeenCalledWith("driver-1", rideId);
      expect(redis.unlock).toHaveBeenCalledWith(
        "lock:driver:driver-1",
        driverLockToken("driver-1"),
      );
      expect(redis.unlock).toHaveBeenCalledWith(
        "lock:ride:ride-1",
        rideLockToken,
      );
      expect(realtime.emitRideOffer).not.toHaveBeenCalled();
      expect(prisma.ride.updateMany).not.toHaveBeenCalled();
    });

    it("does not fail a successful dispatch when lock cleanup fails", async () => {
      const warn = jest
        .spyOn(Logger.prototype, "warn")
        .mockImplementation(() => undefined);
      const { prisma, presence, redis, realtime, service } = createService();

      presence.candidates.mockResolvedValue([candidate("driver-1", 1)]);
      prisma.driver.findMany.mockResolvedValue([{ id: "driver-1" }]);
      redis.unlock.mockRejectedValue(new Error("unlock failed"));

      await expect(service.dispatchRide(rideId)).resolves.toBeUndefined();

      expect(prisma.rideOffer.create).toHaveBeenCalledTimes(1);
      expect(realtime.emitRideOffer).toHaveBeenCalledWith(
        "driver-1",
        expect.objectContaining({ rideId }),
      );
      expect(warn).toHaveBeenCalled();
    });

    it("releases the claim and tries the next candidate on a P2002 conflict", async () => {
      const { prisma, presence, redis, realtime, service } = createService();

      presence.candidates.mockResolvedValue([
        candidate("driver-1", 1),
        candidate("driver-2", 2),
      ]);
      prisma.driver.findMany.mockResolvedValue([
        { id: "driver-1" },
        { id: "driver-2" },
      ]);
      prisma.rideOffer.create
        .mockRejectedValueOnce({ code: "P2002" })
        .mockResolvedValueOnce(offerRow({ driverId: "driver-2" }));

      await service.dispatchRide(rideId);

      expect(prisma.rideOffer.create).toHaveBeenCalledTimes(2);
      expect(presence.releaseOffer).toHaveBeenCalledTimes(1);
      expect(presence.releaseOffer).toHaveBeenCalledWith("driver-1", rideId);
      expect(redis.unlock).toHaveBeenCalledWith(
        "lock:driver:driver-1",
        driverLockToken("driver-1"),
      );
      expect(realtime.emitRideOffer).toHaveBeenCalledWith(
        "driver-2",
        expect.objectContaining({ rideId }),
      );
    });

    it("resolves and persists a missing ride city before dispatching", async () => {
      const { prisma, presence, cities, realtime, service } = createService();

      prisma.ride.findUnique.mockResolvedValue(rideRow({ cityId: null }));
      cities.resolve.mockResolvedValue({
        id: "city-2",
        slug: "giza",
        name: "Giza",
      });
      presence.candidates.mockResolvedValue([candidate("driver-1", 1)]);
      prisma.driver.findMany.mockResolvedValue([{ id: "driver-1" }]);

      await service.dispatchRide(rideId);

      expect(cities.resolve).toHaveBeenCalledWith(30.0444196, 31.2357116);
      expect(prisma.ride.update).toHaveBeenCalledWith({
        where: { id: rideId },
        data: { cityId: "city-2" },
      });
      expect(presence.candidates).toHaveBeenCalledWith(
        "city-2",
        30.0444196,
        31.2357116,
        MAX_DISPATCH_CANDIDATES,
      );
      expect(prisma.driver.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ cityId: "city-2" }),
        }),
      );
      expect(prisma.rideOffer.create).toHaveBeenCalledTimes(1);
      expect(realtime.emitRideOffer).toHaveBeenCalledTimes(1);
    });

    it("returns without dispatch when the pickup city is unsupported", async () => {
      const { prisma, presence, cities, realtime, service } = createService();

      prisma.ride.findUnique.mockResolvedValue(rideRow({ cityId: null }));
      cities.resolve.mockResolvedValue(null);

      await service.dispatchRide(rideId);

      expect(prisma.ride.update).not.toHaveBeenCalled();
      expect(presence.candidates).not.toHaveBeenCalled();
      expect(prisma.driver.findMany).not.toHaveBeenCalled();
      expect(prisma.rideOffer.create).not.toHaveBeenCalled();
      expect(prisma.ride.updateMany).not.toHaveBeenCalled();
      expect(realtime.emitRideOffer).not.toHaveBeenCalled();
      expect(realtime.emitRideNoDrivers).not.toHaveBeenCalled();
    });

    it("releases the ride lock when the ride is missing", async () => {
      const { prisma, presence, redis, realtime, service } = createService();
      prisma.ride.findUnique.mockResolvedValue(null);

      await service.dispatchRide(rideId);

      expect(redis.tryLock).toHaveBeenCalledWith(
        "lock:ride:ride-1",
        DISPATCH_LOCK_TTL_MS,
      );
      expect(redis.unlock).toHaveBeenCalledWith(
        "lock:ride:ride-1",
        rideLockToken,
      );
      expect(presence.candidates).not.toHaveBeenCalled();
      expect(prisma.rideOffer.create).not.toHaveBeenCalled();
      expect(realtime.emitRideOffer).not.toHaveBeenCalled();
      expect(realtime.emitRideNoDrivers).not.toHaveBeenCalled();
    });

    it("returns without touching the ride when the ride lock is held", async () => {
      const { prisma, presence, redis, service } = createService();
      redis.tryLock.mockResolvedValue(null);

      await service.dispatchRide(rideId);

      expect(prisma.ride.findUnique).not.toHaveBeenCalled();
      expect(presence.candidates).not.toHaveBeenCalled();
      expect(redis.unlock).not.toHaveBeenCalled();
    });
  });

  describe("resolveOffer", () => {
    it.each([
      ["REJECTED", "REJECTED"],
      ["EXPIRED", "EXPIRED"],
      ["FARE_CHANGED", "EXPIRED"],
      ["RIDE_CANCELLED", "EXPIRED"],
      ["DRIVER_OFFLINE", "EXPIRED"],
    ] as const)(
      "maps %s to %s, releases the driver, and emits the original reason",
      async (reason, mappedResolution) => {
        const { prisma, presence, realtime, service } = createService();
        prisma.rideOffer.findUnique.mockResolvedValue({
          id: "offer-1",
          rideId,
          driverId: "driver-1",
        });

        await expect(
          service.resolveOffer("offer-1", reason as OfferClosedReason),
        ).resolves.toBe(true);

        expect(prisma.rideOffer.findUnique).toHaveBeenCalledWith({
          where: { id: "offer-1" },
          select: { id: true, rideId: true, driverId: true },
        });
        expect(prisma.rideOffer.updateMany).toHaveBeenCalledWith({
          where: { id: "offer-1", resolution: null },
          data: {
            resolution: mappedResolution,
            resolvedAt: new Date(now),
          },
        });
        expect(presence.releaseOffer).toHaveBeenCalledWith("driver-1", rideId);
        expect(realtime.emitOfferClosed).toHaveBeenCalledWith("driver-1", {
          rideId,
          reason,
        });
      },
    );

    it("returns false without cleanup when the offer is missing", async () => {
      const { prisma, presence, realtime, service } = createService();
      prisma.rideOffer.findUnique.mockResolvedValue(null);

      await expect(service.resolveOffer("offer-1", "EXPIRED")).resolves.toBe(
        false,
      );

      expect(prisma.rideOffer.updateMany).not.toHaveBeenCalled();
      expect(presence.releaseOffer).not.toHaveBeenCalled();
      expect(realtime.emitOfferClosed).not.toHaveBeenCalled();
    });

    it("returns false without cleanup when the offer is already resolved", async () => {
      const { prisma, presence, realtime, service } = createService();
      prisma.rideOffer.findUnique.mockResolvedValue({
        id: "offer-1",
        rideId,
        driverId: "driver-1",
      });
      prisma.rideOffer.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.resolveOffer("offer-1", "REJECTED")).resolves.toBe(
        false,
      );

      expect(presence.releaseOffer).not.toHaveBeenCalled();
      expect(realtime.emitOfferClosed).not.toHaveBeenCalled();
    });

    it("still emits and returns true when post-commit Redis release fails", async () => {
      const warn = jest
        .spyOn(Logger.prototype, "warn")
        .mockImplementation(() => undefined);
      const { prisma, presence, realtime, service } = createService();
      prisma.rideOffer.findUnique.mockResolvedValue({
        id: "offer-1",
        rideId,
        driverId: "driver-1",
      });
      presence.releaseOffer.mockRejectedValue(new Error("redis down"));

      await expect(service.resolveOffer("offer-1", "REJECTED")).resolves.toBe(
        true,
      );

      expect(presence.releaseOffer).toHaveBeenCalledWith("driver-1", rideId);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(realtime.emitOfferClosed).toHaveBeenCalledWith("driver-1", {
        rideId,
        reason: "REJECTED",
      });
    });
  });
});
