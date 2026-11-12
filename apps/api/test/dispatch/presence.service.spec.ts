import { Prisma } from "../../src/generated/prisma/client";
import {
  DISPATCH_RADIUS_KM,
  DRIVER_STATUS_TTL_MS,
  OFFER_TTL_MS,
} from "../../src/dispatch/dispatch.constants";
import {
  ACCEPT_OFFER_SCRIPT,
  CLAIM_OFFER_SCRIPT,
  HEARTBEAT_SCRIPT,
  RELEASE_OFFER_SCRIPT,
} from "../../src/dispatch/dispatch.scripts";
import { PresenceService } from "../../src/dispatch/presence.service";

// The service only needs the PrismaService type at runtime for Nest metadata.
jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

// @nestjs/config ships ESM-only, which Jest cannot require here. The service
// under test never resolves ConfigService directly.
jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

function createRedisClientMock() {
  const pipeline = {
    get: jest.fn(),
    exists: jest.fn(),
    exec: jest.fn(),
  };
  pipeline.get.mockReturnValue(pipeline);
  pipeline.exists.mockReturnValue(pipeline);

  return {
    eval: jest.fn(),
    call: jest.fn(),
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
    geoadd: jest.fn(),
    zrem: jest.fn(),
    pipeline: jest.fn().mockReturnValue(pipeline),
    pipelineMock: pipeline,
  };
}

function createPrismaMock() {
  return {
    driver: {
      findUnique: jest.fn(),
    },
  };
}

function createService() {
  const redis = createRedisClientMock();
  const prisma = createPrismaMock();
  const service = new PresenceService(
    { client: redis } as never,
    prisma as never,
  );

  return { redis, prisma, service };
}

const idleLongitude = new Prisma.Decimal("31.23571160").toString();
const idleLatitude = new Prisma.Decimal("30.04441960").toString();

function releaseDriverRow(overrides: Record<string, unknown> = {}) {
  return {
    status: "IDLE",
    cityId: "city-1",
    currentLatitude: new Prisma.Decimal("30.04441960"),
    currentLongitude: new Prisma.Decimal("31.23571160"),
    ...overrides,
  };
}

describe("PresenceService", () => {
  describe("claimOffer", () => {
    it("claims a driver only when the status is IDLE", async () => {
      const { redis, service } = createService();
      redis.eval.mockResolvedValue(1);

      const claimed = await service.claimOffer("driver-1", "city-1", "ride-1");

      expect(claimed).toBe(true);
      expect(redis.eval).toHaveBeenCalledWith(
        CLAIM_OFFER_SCRIPT,
        3,
        "driver:driver-1:status",
        "driver:driver-1:offer",
        "geo:city-1",
        String(DRIVER_STATUS_TTL_MS),
        "ride-1",
        String(OFFER_TTL_MS),
        "driver-1",
      );
    });

    it("does not claim when the Lua script returns zero", async () => {
      const { redis, service } = createService();
      redis.eval.mockResolvedValue(0);

      await expect(
        service.claimOffer("driver-1", "city-1", "ride-1"),
      ).resolves.toBe(false);
    });
  });

  describe("heartbeat", () => {
    it("refreshes an existing status without overwriting it", async () => {
      const { redis, service } = createService();
      redis.eval.mockResolvedValue("BUSY");

      await expect(service.heartbeat("driver-1", "IDLE")).resolves.toBe(
        "BUSY",
      );
      expect(redis.eval).toHaveBeenCalledWith(
        HEARTBEAT_SCRIPT,
        1,
        "driver:driver-1:status",
        String(DRIVER_STATUS_TTL_MS),
        "IDLE",
      );
    });

    it("writes the fallback status when the key is missing", async () => {
      const { redis, service } = createService();
      redis.eval.mockResolvedValue("IDLE");

      await expect(service.heartbeat("driver-1", "IDLE")).resolves.toBe(
        "IDLE",
      );
      expect(redis.eval).toHaveBeenCalledWith(
        HEARTBEAT_SCRIPT,
        1,
        "driver:driver-1:status",
        String(DRIVER_STATUS_TTL_MS),
        "IDLE",
      );
    });

    it("returns null when the script has no status to restore", async () => {
      const { redis, service } = createService();
      redis.eval.mockResolvedValue(null);

      await expect(service.heartbeat("driver-1", "BUSY")).resolves.toBeNull();
    });
  });

  describe("releaseOffer", () => {
    it("clears only the matching offer and restores IDLE with GEO membership", async () => {
      const { redis, prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(releaseDriverRow());
      redis.eval.mockResolvedValue(1);

      await expect(
        service.releaseOffer("driver-1", "ride-1"),
      ).resolves.toBe(true);

      expect(prisma.driver.findUnique).toHaveBeenCalledWith({
        where: { id: "driver-1" },
        select: {
          status: true,
          cityId: true,
          currentLatitude: true,
          currentLongitude: true,
        },
      });
      expect(redis.eval).toHaveBeenCalledWith(
        RELEASE_OFFER_SCRIPT,
        3,
        "driver:driver-1:status",
        "driver:driver-1:offer",
        "geo:city-1",
        "ride-1",
        String(DRIVER_STATUS_TTL_MS),
        "driver-1",
        "IDLE",
        idleLongitude,
        idleLatitude,
      );
    });

    it("does not clear a mismatched offer", async () => {
      const { redis, prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(releaseDriverRow());
      redis.eval.mockResolvedValue(0);

      await expect(
        service.releaseOffer("driver-1", "ride-2"),
      ).resolves.toBe(false);
      expect(redis.eval).toHaveBeenCalledWith(
        RELEASE_OFFER_SCRIPT,
        3,
        "driver:driver-1:status",
        "driver:driver-1:offer",
        "geo:city-1",
        "ride-2",
        String(DRIVER_STATUS_TTL_MS),
        "driver-1",
        "IDLE",
        idleLongitude,
        idleLatitude,
      );
    });

    it("restores BUSY from the database fallback", async () => {
      const { redis, prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        releaseDriverRow({ status: "BUSY" }),
      );
      redis.eval.mockResolvedValue(1);

      await service.releaseOffer("driver-1", "ride-1");

      expect(redis.eval).toHaveBeenCalledWith(
        RELEASE_OFFER_SCRIPT,
        3,
        "driver:driver-1:status",
        "driver:driver-1:offer",
        "geo:city-1",
        "ride-1",
        String(DRIVER_STATUS_TTL_MS),
        "driver-1",
        "BUSY",
        idleLongitude,
        idleLatitude,
      );
    });

    it("restores OFFLINE from the database fallback", async () => {
      const { redis, prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        releaseDriverRow({ status: "OFFLINE" }),
      );
      redis.eval.mockResolvedValue(1);

      await service.releaseOffer("driver-1", "ride-1");

      expect(redis.eval).toHaveBeenCalledWith(
        RELEASE_OFFER_SCRIPT,
        3,
        "driver:driver-1:status",
        "driver:driver-1:offer",
        "geo:city-1",
        "ride-1",
        String(DRIVER_STATUS_TTL_MS),
        "driver-1",
        "OFFLINE",
        idleLongitude,
        idleLatitude,
      );
    });

    it("passes empty coordinates and the none city key when the driver has no city", async () => {
      const { redis, prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        releaseDriverRow({
          cityId: null,
          currentLatitude: null,
          currentLongitude: null,
        }),
      );
      redis.eval.mockResolvedValue(1);

      await service.releaseOffer("driver-1", "ride-1");

      expect(redis.eval).toHaveBeenCalledWith(
        RELEASE_OFFER_SCRIPT,
        3,
        "driver:driver-1:status",
        "driver:driver-1:offer",
        "geo:none",
        "ride-1",
        String(DRIVER_STATUS_TTL_MS),
        "driver-1",
        "IDLE",
        "",
        "",
      );
    });

    it("falls back to OFFLINE when the driver row is missing", async () => {
      const { redis, prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(null);
      redis.eval.mockResolvedValue(1);

      await expect(
        service.releaseOffer("driver-1", "ride-1"),
      ).resolves.toBe(true);
      expect(redis.eval).toHaveBeenCalledWith(
        RELEASE_OFFER_SCRIPT,
        3,
        "driver:driver-1:status",
        "driver:driver-1:offer",
        "geo:none",
        "ride-1",
        String(DRIVER_STATUS_TTL_MS),
        "driver-1",
        "OFFLINE",
        "",
        "",
      );
    });
  });

  describe("acceptOffer", () => {
    it("clears the offer and marks the driver BUSY", async () => {
      const { redis, prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ cityId: "city-1" });
      redis.eval.mockResolvedValue(1);

      await service.acceptOffer("driver-1", "ride-1");

      expect(prisma.driver.findUnique).toHaveBeenCalledWith({
        where: { id: "driver-1" },
        select: { cityId: true },
      });
      expect(redis.eval).toHaveBeenCalledWith(
        ACCEPT_OFFER_SCRIPT,
        3,
        "driver:driver-1:status",
        "driver:driver-1:offer",
        "geo:city-1",
        "ride-1",
        String(DRIVER_STATUS_TTL_MS),
        "driver-1",
      );
    });

    it("uses the none city key when the driver has no city", async () => {
      const { redis, prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ cityId: null });
      redis.eval.mockResolvedValue(1);

      await service.acceptOffer("driver-1", "ride-1");

      expect(redis.eval).toHaveBeenCalledWith(
        ACCEPT_OFFER_SCRIPT,
        3,
        "driver:driver-1:status",
        "driver:driver-1:offer",
        "geo:none",
        "ride-1",
        String(DRIVER_STATUS_TTL_MS),
        "driver-1",
      );
    });
  });

  describe("candidates", () => {
    it("filters non-idle and already-offered candidates", async () => {
      const { redis, service } = createService();
      redis.call.mockResolvedValue([
        ["driver-1", "1.2"],
        ["driver-2", "2.4"],
        ["driver-3", "2.9"],
      ]);
      redis.pipelineMock.exec.mockResolvedValue([
        [null, "IDLE"],
        [null, 0],
        [null, "BUSY"],
        [null, 1],
        [null, "IDLE"],
        [null, 1],
      ]);

      await expect(
        service.candidates("city-1", 30, 31, 25),
      ).resolves.toEqual([{ driverId: "driver-1", distanceKm: 1.2 }]);

      expect(redis.call).toHaveBeenCalledWith(
        "GEOSEARCH",
        "geo:city-1",
        "FROMLONLAT",
        31,
        30,
        "BYRADIUS",
        DISPATCH_RADIUS_KM,
        "km",
        "ASC",
        "COUNT",
        25,
        "WITHDIST",
      );
      expect(redis.pipelineMock.get).toHaveBeenNthCalledWith(
        1,
        "driver:driver-1:status",
      );
      expect(redis.pipelineMock.exists).toHaveBeenNthCalledWith(
        1,
        "driver:driver-1:offer",
      );
    });
  });

  describe("presence writes", () => {
    it("sets IDLE with a TTL and adds the driver to the city GEO index", async () => {
      const { redis, service } = createService();
      redis.set.mockResolvedValue("OK");
      redis.geoadd.mockResolvedValue(1);

      await service.setIdle("driver-1", "city-1", 30, 31);

      expect(redis.set).toHaveBeenCalledWith(
        "driver:driver-1:status",
        "IDLE",
        "PX",
        DRIVER_STATUS_TTL_MS,
      );
      expect(redis.geoadd).toHaveBeenCalledWith("geo:city-1", 31, 30, "driver-1");
    });

    it("sets BUSY and removes the driver from GEO", async () => {
      const { redis, service } = createService();
      redis.set.mockResolvedValue("OK");
      redis.zrem.mockResolvedValue(1);

      await service.setBusy("driver-1", "city-1");

      expect(redis.set).toHaveBeenCalledWith(
        "driver:driver-1:status",
        "BUSY",
        "PX",
        DRIVER_STATUS_TTL_MS,
      );
      expect(redis.zrem).toHaveBeenCalledWith("geo:city-1", "driver-1");
    });

    it("sets OFFLINE by deleting the status key and GEO membership", async () => {
      const { redis, service } = createService();
      redis.del.mockResolvedValue(1);
      redis.zrem.mockResolvedValue(1);

      await service.setOffline("driver-1", "city-1");

      expect(redis.del).toHaveBeenCalledWith("driver:driver-1:status");
      expect(redis.zrem).toHaveBeenCalledWith("geo:city-1", "driver-1");
    });

    it("reads the current status", async () => {
      const { redis, service } = createService();
      redis.get.mockResolvedValue("OFFERED");

      await expect(service.currentStatus("driver-1")).resolves.toBe("OFFERED");
      expect(redis.get).toHaveBeenCalledWith("driver:driver-1:status");
    });

    it("adds and removes drivers from the city GEO index", async () => {
      const { redis, service } = createService();
      redis.geoadd.mockResolvedValue(1);
      redis.zrem.mockResolvedValue(1);

      await service.addToGeo("city-1", "driver-1", 30, 31);
      await service.removeFromGeo("city-1", "driver-1");

      expect(redis.geoadd).toHaveBeenCalledWith("geo:city-1", 31, 30, "driver-1");
      expect(redis.zrem).toHaveBeenCalledWith("geo:city-1", "driver-1");
    });
  });
});
