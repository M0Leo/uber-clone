import { DriversService } from "../../src/drivers/drivers.service";

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

jest.mock("../../src/realtime/realtime.gateway", () => ({
  RealtimeGateway: class RealtimeGateway {},
}));

jest.mock("../../src/dispatch/dispatch.service", () => ({
  DispatchService: class DispatchService {},
}));

jest.mock("../../src/dispatch/driver-location.service", () => ({
  DriverLocationService: class DriverLocationService {},
}));

jest.mock("../../src/drivers/driver.mapper", () => ({
  mapDriverProfile: jest.fn((driver: { id: string }) => ({ id: driver.id })),
  mapDriverPublicProfile: jest.fn(),
  mapPlace: jest.fn(),
  mapPublicUser: jest.fn(),
  mapRide: jest.fn(),
}));

const decimal = (value: number) =>
  ({
    toNumber: () => value,
    toFixed: (digits = 2) => value.toFixed(digits),
  }) as never;

function driverRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "driver-1",
    userId: "user-1",
    licenseNumber: "DL-1",
    status: "OFFLINE" as const,
    isOnline: false,
    isAvailable: false,
    rating: decimal(4.8),
    totalRides: 10,
    currentLatitude: null,
    currentLongitude: null,
    lastLocationUpdate: null,
    lastHeartbeatAt: null,
    user: {
      id: "user-1",
      fullName: "Mona Hassan",
      email: "mona@example.com",
      phone: "01000000000",
      photoUrl: null,
      role: "DRIVER",
    },
    vehicle: {
      id: "vehicle-1",
      driverId: "driver-1",
      make: "Toyota",
      model: "Corolla",
      color: "White",
      plateNumber: "ABC-123",
      approvalStatus: "APPROVED",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
    ...overrides,
  };
}

function createService() {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    driver: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    ride: {
      count: jest.fn().mockResolvedValue(0),
    },
    rideOffer: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    ),
    driver: {
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue(driverRow()),
    },
  };
  const locations = {
    upsert: jest.fn().mockResolvedValue(undefined),
    remove: jest.fn().mockResolvedValue(undefined),
  };
  const realtime = {
    emitOfferClosed: jest.fn(),
    emitDriverLocation: jest.fn(),
    emitRideSearching: jest.fn(),
  };
  const dispatch = {
    resolveOffer: jest.fn().mockResolvedValue(true),
    dispatchRide: jest.fn().mockResolvedValue(undefined),
  };
  const service = new DriversService(
    prisma as never,
    locations as never,
    realtime as never,
    dispatch as never,
  );

  return { service, prisma, tx, locations, realtime, dispatch };
}

describe("DriversService", () => {
  it("takes a driver online without a city lookup", async () => {
    const { service, tx, locations } = createService();
    tx.driver.findUnique.mockResolvedValue(driverRow());
    tx.driver.update.mockResolvedValue(
      driverRow({
        status: "IDLE",
        currentLatitude: decimal(30.0),
        currentLongitude: decimal(31.0),
      }),
    );

    await service.updateStatus("user-1", {
      isOnline: true,
      latitude: 30.0,
      longitude: 31.0,
    });

    expect(tx.driver.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          lastHeartbeatAt: expect.any(Date),
          currentLatitude: 30.0,
          currentLongitude: 31.0,
        }),
      }),
    );
    expect(locations.upsert).toHaveBeenCalledWith("driver-1", 30.0, 31.0);
  });

  it("rejects going online without coordinates", async () => {
    const { service, tx } = createService();
    tx.driver.findUnique.mockResolvedValue(driverRow());

    await expect(
      service.updateStatus("user-1", { isOnline: true }),
    ).rejects.toThrow();
  });

  it("resolves a live offer and retries dispatch when a driver goes offline", async () => {
    const { service, tx, locations, dispatch, realtime } = createService();
    tx.driver.findUnique.mockResolvedValue(
      driverRow({ status: "IDLE", isOnline: true, isAvailable: true }),
    );
    tx.rideOffer.findFirst.mockResolvedValue({
      id: "offer-1",
      rideId: "ride-1",
      ride: { riderId: "rider-1", status: "REQUESTED", driverId: null },
    });
    tx.driver.update.mockResolvedValue(
      driverRow({ status: "OFFLINE", isOnline: false, isAvailable: false }),
    );

    await service.updateStatus("user-1", { isOnline: false });

    expect(locations.remove).toHaveBeenCalledWith("driver-1");
    expect(dispatch.resolveOffer).toHaveBeenCalledWith(
      "offer-1",
      "DRIVER_OFFLINE",
    );
    expect(realtime.emitRideSearching).toHaveBeenCalledWith("rider-1", {
      rideId: "ride-1",
    });
    expect(dispatch.dispatchRide).toHaveBeenCalledWith("ride-1");
  });

  it("forces BUSY and removes GEO while a driver has an active ride", async () => {
    const { service, tx, locations } = createService();
    tx.driver.findUnique.mockResolvedValue(
      driverRow({ status: "IDLE", isOnline: true, isAvailable: true }),
    );
    tx.ride.count.mockResolvedValue(1);
    tx.driver.update.mockResolvedValue(
      driverRow({
        status: "BUSY",
        currentLatitude: decimal(30.0),
        currentLongitude: decimal(31.0),
        lastLocationUpdate: new Date(),
      }),
    );

    await service.updateLocation("user-1", {
      latitude: 30.0,
      longitude: 31.0,
    });

    expect(tx.driver.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "BUSY",
          isOnline: true,
          isAvailable: false,
          lastHeartbeatAt: expect.any(Date),
        }),
      }),
    );
    expect(locations.remove).toHaveBeenCalledWith("driver-1");
  });

  it("keeps an idle online driver in GEO after a location update", async () => {
    const { service, tx, locations } = createService();
    tx.driver.findUnique.mockResolvedValue(
      driverRow({ status: "IDLE", isOnline: true, isAvailable: true }),
    );
    tx.driver.update.mockResolvedValue(
      driverRow({
        status: "IDLE",
        currentLatitude: decimal(30.0),
        currentLongitude: decimal(31.0),
        lastLocationUpdate: new Date(),
      }),
    );

    await service.updateLocation("user-1", {
      latitude: 30.0,
      longitude: 31.0,
    });

    expect(tx.driver.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "IDLE", isOnline: true }),
      }),
    );
    expect(locations.upsert).toHaveBeenCalledWith("driver-1", 30.0, 31.0);
  });

  it("broadcasts an available location for an idle driver", async () => {
    const { service, tx, realtime } = createService();
    const updatedAt = new Date("2026-11-19T16:00:00.000Z");
    tx.driver.findUnique.mockResolvedValue(
      driverRow({ status: "IDLE", isOnline: true, isAvailable: true }),
    );
    tx.driver.update.mockResolvedValue(
      driverRow({
        status: "IDLE",
        currentLatitude: decimal(30.0),
        currentLongitude: decimal(31.0),
        lastLocationUpdate: updatedAt,
      }),
    );

    await service.updateLocation("user-1", {
      latitude: 30.0,
      longitude: 31.0,
    });

    expect(realtime.emitDriverLocation).toHaveBeenCalledWith({
      driverId: "driver-1",
      latitude: 30.0,
      longitude: 31.0,
      updatedAt: updatedAt.toISOString(),
      available: true,
    });
  });

  it("broadcasts an unavailable location when a driver becomes busy", async () => {
    const { service, tx, realtime } = createService();
    const updatedAt = new Date("2026-11-19T16:00:00.000Z");
    tx.driver.findUnique.mockResolvedValue(
      driverRow({ status: "IDLE", isOnline: true, isAvailable: true }),
    );
    tx.ride.count.mockResolvedValue(1);
    tx.driver.update.mockResolvedValue(
      driverRow({
        status: "BUSY",
        currentLatitude: decimal(30.0),
        currentLongitude: decimal(31.0),
        lastLocationUpdate: updatedAt,
      }),
    );

    await service.updateLocation("user-1", {
      latitude: 30.0,
      longitude: 31.0,
    });

    expect(realtime.emitDriverLocation).toHaveBeenCalledWith({
      driverId: "driver-1",
      latitude: 30.0,
      longitude: 31.0,
      updatedAt: updatedAt.toISOString(),
      available: false,
    });
  });

  it("refreshes the heartbeat and GEO entry for an idle driver", async () => {
    const { service, prisma, locations } = createService();
    prisma.driver.findUnique.mockResolvedValue(
      driverRow({
        status: "IDLE",
        isOnline: true,
        isAvailable: true,
        currentLatitude: decimal(30.0),
        currentLongitude: decimal(31.0),
      }),
    );

    await service.heartbeat("user-1");

    expect(prisma.driver.update).toHaveBeenCalledWith({
      where: { id: "driver-1" },
      data: { lastHeartbeatAt: expect.any(Date) },
    });
    expect(locations.upsert).toHaveBeenCalledWith("driver-1", 30.0, 31.0);
  });

  it("does not heartbeat an offline driver", async () => {
    const { service, prisma, locations } = createService();
    prisma.driver.findUnique.mockResolvedValue(driverRow());

    await expect(service.heartbeat("user-1")).resolves.toEqual({
      status: "OFFLINE",
    });

    expect(prisma.driver.update).not.toHaveBeenCalled();
    expect(locations.remove).toHaveBeenCalledWith("driver-1");
  });
});
