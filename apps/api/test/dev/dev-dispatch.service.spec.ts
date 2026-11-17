import { DRIVER_LOCATION_KEY } from "../../src/dispatch/dispatch.constants";
import { DevDispatchService } from "../../src/dev/dev-dispatch.service";

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

jest.mock("../../src/dispatch/driver-location.service", () => ({
  DriverLocationService: class DriverLocationService {},
}));

jest.mock("../../src/redis/redis.service", () => ({
  RedisService: class RedisService {},
}));

const decimal = (value: number) =>
  ({
    toNumber: () => value,
  }) as never;

function createService() {
  const prisma = {
    driver: {
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  const locations = {
    upsert: jest.fn().mockResolvedValue(undefined),
    remove: jest.fn().mockResolvedValue(undefined),
  };
  const redis = {
    client: {
      del: jest.fn().mockResolvedValue(1),
    },
  };
  const service = new DevDispatchService(
    prisma as never,
    locations as never,
    redis as never,
  );

  return { service, prisma, locations, redis };
}

describe("DevDispatchService", () => {
  it("sets a location outside the old city polygons", async () => {
    const { service, prisma, locations } = createService();
    prisma.driver.findUnique.mockResolvedValue({
      id: "driver-1",
      status: "IDLE",
    });

    const result = await service.setLocation("driver-1", 10, 20);

    expect(result).toEqual({
      driverId: "driver-1",
      latitude: 10,
      longitude: 20,
    });
    expect(prisma.driver.update).toHaveBeenCalledWith({
      where: { id: "driver-1" },
      data: expect.objectContaining({
        currentLatitude: 10,
        currentLongitude: 20,
        lastHeartbeatAt: expect.any(Date),
      }),
    });
    expect(locations.upsert).toHaveBeenCalledWith("driver-1", 10, 20);
  });

  it("does not index a busy driver's location", async () => {
    const { service, prisma, locations } = createService();
    prisma.driver.findUnique.mockResolvedValue({
      id: "driver-1",
      status: "BUSY",
    });

    await service.setLocation("driver-1", 10, 20);

    expect(locations.remove).toHaveBeenCalledWith("driver-1");
    expect(locations.upsert).not.toHaveBeenCalled();
  });

  it("requires coordinates before making a driver idle", async () => {
    const { service, prisma } = createService();
    prisma.driver.findUnique.mockResolvedValue({
      currentLatitude: null,
      currentLongitude: null,
    });

    await expect(service.setPresence("driver-1", "IDLE")).rejects.toThrow();
  });

  it("indexes an idle driver and removes an offline driver", async () => {
    const { service, prisma, locations } = createService();
    prisma.driver.findUnique.mockResolvedValue({
      currentLatitude: decimal(10),
      currentLongitude: decimal(20),
    });

    await service.setPresence("driver-1", "IDLE");
    expect(locations.upsert).toHaveBeenCalledWith("driver-1", 10, 20);

    await service.setPresence("driver-1", "OFFLINE");
    expect(locations.remove).toHaveBeenCalledWith("driver-1");
  });

  it("resets only the global location index", async () => {
    const { service, redis } = createService();

    await expect(service.reset()).resolves.toEqual({ deleted: 1 });
    expect(redis.client.del).toHaveBeenCalledWith(DRIVER_LOCATION_KEY);
  });
});
