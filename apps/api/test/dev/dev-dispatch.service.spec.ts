import { NotFoundException } from "@nestjs/common";
import { DomainException } from "../../src/common/exceptions/domain.exception";
import { driverOfferKey } from "../../src/dispatch/dispatch.constants";
import { Prisma } from "../../src/generated/prisma/client";
import { DevDispatchService } from "../../src/dev/dev-dispatch.service";

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

// @nestjs/config ships ESM-only, which Jest cannot require here. The service
// under test never resolves ConfigService directly.
jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

function createPrismaMock() {
  return {
    driver: {
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
  };
}

function createService() {
  const prisma = createPrismaMock();
  const cities = { require: jest.fn() };
  const presence = {
    setIdle: jest.fn(),
    setOffline: jest.fn(),
    addToGeo: jest.fn(),
    removeFromGeo: jest.fn(),
  };
  const redis = {
    client: {
      del: jest.fn().mockResolvedValue(1),
      scan: jest.fn(),
    },
  };
  const service = new DevDispatchService(
    prisma as never,
    cities as never,
    presence as never,
    redis as never,
  );

  return { prisma, cities, presence, redis, service };
}

const cairo = { id: "city-1", slug: "cairo", name: "Cairo" };
const latitude = 30.0444;
const longitude = 31.2357;

describe("DevDispatchService", () => {
  describe("setLocation", () => {
    it("updates the city and moves an idle driver in GEO", async () => {
      const { prisma, cities, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({
        id: "driver-1",
        status: "IDLE",
        cityId: "old-city",
      });
      cities.require.mockResolvedValue(cairo);

      await expect(
        service.setLocation("driver-1", latitude, longitude),
      ).resolves.toEqual({
        driverId: "driver-1",
        cityId: "city-1",
        latitude,
        longitude,
      });

      expect(cities.require).toHaveBeenCalledWith(latitude, longitude);
      expect(prisma.driver.update).toHaveBeenCalledWith({
        where: { id: "driver-1" },
        data: {
          cityId: "city-1",
          currentLatitude: latitude,
          currentLongitude: longitude,
          lastLocationUpdate: expect.any(Date),
        },
      });
      expect(presence.removeFromGeo).toHaveBeenCalledWith(
        "old-city",
        "driver-1",
      );
      expect(presence.addToGeo).toHaveBeenCalledWith(
        "city-1",
        "driver-1",
        latitude,
        longitude,
      );
    });

    it("does not add a busy driver to GEO", async () => {
      const { prisma, cities, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({
        id: "driver-1",
        status: "BUSY",
        cityId: "old-city",
      });
      cities.require.mockResolvedValue(cairo);

      await service.setLocation("driver-1", latitude, longitude);

      expect(presence.removeFromGeo).toHaveBeenCalledWith(
        "old-city",
        "driver-1",
      );
      expect(presence.addToGeo).not.toHaveBeenCalled();
    });

    it("rejects an unknown driver", async () => {
      const { prisma, cities, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(null);

      await expect(
        service.setLocation("missing", latitude, longitude),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(cities.require).not.toHaveBeenCalled();
      expect(prisma.driver.update).not.toHaveBeenCalled();
    });

    it("rejects a location outside every service area", async () => {
      const { prisma, cities, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({
        id: "driver-1",
        status: "IDLE",
        cityId: null,
      });
      cities.require.mockRejectedValue(
        new DomainException(
          422,
          "CITY_NOT_SUPPORTED",
          "This location is outside our service areas",
        ),
      );

      await expect(
        service.setLocation("driver-1", 0, 0),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: "CITY_NOT_SUPPORTED" }),
      });
      expect(prisma.driver.update).not.toHaveBeenCalled();
    });
  });

  describe("setPresence", () => {
    it("makes a located driver idle in the database and GEO", async () => {
      const { prisma, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({
        cityId: "city-1",
        currentLatitude: new Prisma.Decimal("30.04441960"),
        currentLongitude: new Prisma.Decimal("31.23571160"),
      });

      await expect(
        service.setPresence("driver-1", "IDLE"),
      ).resolves.toEqual({ driverId: "driver-1", status: "IDLE" });

      expect(prisma.driver.update).toHaveBeenCalledWith({
        where: { id: "driver-1" },
        data: { status: "IDLE", isOnline: true, isAvailable: true },
      });
      expect(presence.setIdle).toHaveBeenCalledWith(
        "driver-1",
        "city-1",
        30.0444196,
        31.2357116,
      );
    });

    it("requires a city and coordinates before going idle", async () => {
      const { prisma, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({
        cityId: null,
        currentLatitude: null,
        currentLongitude: null,
      });

      await expect(
        service.setPresence("driver-1", "IDLE"),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          statusCode: 409,
          code: "DRIVER_LOCATION_REQUIRED",
        }),
      });
      expect(prisma.driver.update).not.toHaveBeenCalled();
      expect(presence.setIdle).not.toHaveBeenCalled();
    });

    it("takes a driver offline, removes GEO presence, and clears the offer", async () => {
      const { prisma, presence, redis, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ cityId: "city-1" });

      await expect(
        service.setPresence("driver-1", "OFFLINE"),
      ).resolves.toEqual({ driverId: "driver-1", status: "OFFLINE" });

      expect(prisma.driver.update).toHaveBeenCalledWith({
        where: { id: "driver-1" },
        data: { status: "OFFLINE", isOnline: false, isAvailable: false },
      });
      expect(presence.setOffline).toHaveBeenCalledWith("driver-1", "city-1");
      expect(redis.client.del).toHaveBeenCalledWith(
        driverOfferKey("driver-1"),
      );
    });
  });

  describe("reset", () => {
    it("scans and deletes only the dispatch key families", async () => {
      const { redis, service } = createService();
      redis.client.scan
        .mockResolvedValueOnce(["0", ["geo:city-1", "geo:city-2"]])
        .mockResolvedValueOnce([
          "0",
          ["driver:driver-1:status", "driver:driver-2:status"],
        ])
        .mockResolvedValueOnce(["0", ["driver:driver-1:offer"]]);

      await expect(service.reset()).resolves.toEqual({ deleted: 5 });

      expect(redis.client.scan.mock.calls).toEqual([
        ["0", "MATCH", "geo:*", "COUNT", 100],
        ["0", "MATCH", "driver:*:status", "COUNT", 100],
        ["0", "MATCH", "driver:*:offer", "COUNT", 100],
      ]);
      expect(redis.client.del.mock.calls).toEqual([
        ["geo:city-1", "geo:city-2"],
        ["driver:driver-1:status", "driver:driver-2:status"],
        ["driver:driver-1:offer"],
      ]);
    });
  });
});
