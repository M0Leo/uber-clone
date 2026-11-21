import { DispatchScheduler } from "../../src/dispatch/dispatch.scheduler";

jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

jest.mock("../../src/dispatch/dispatch.service", () => ({
  DispatchService: class DispatchService {},
}));

jest.mock("../../src/dispatch/driver-location.service", () => ({
  DriverLocationService: class DriverLocationService {},
}));

function createScheduler() {
  const prisma = {
    rideOffer: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    ride: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    driver: {
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const locations = {
    remove: jest.fn().mockResolvedValue(undefined),
    upsert: jest.fn().mockResolvedValue(undefined),
  };
  const dispatch = {
    resolveOffer: jest.fn().mockResolvedValue(true),
    dispatchRide: jest.fn().mockResolvedValue(undefined),
  };
  const config = {
    get: jest.fn().mockReturnValue(undefined),
  };
  const realtime = {
    emitRideSearching: jest.fn(),
  };
  const scheduler = new DispatchScheduler(
    prisma as never,
    locations as never,
    dispatch as never,
    config as never,
    realtime as never,
  );

  return { scheduler, prisma, locations, dispatch, realtime };
}

describe("DispatchScheduler", () => {
  it("expires an overdue offer and retries the ride", async () => {
    const { scheduler, prisma, dispatch, realtime } = createScheduler();
    prisma.rideOffer.findMany
      .mockResolvedValueOnce([
        {
          id: "offer-1",
          rideId: "ride-1",
          ride: { riderId: "rider-1", status: "REQUESTED", driverId: null },
        },
      ])
      .mockResolvedValueOnce([]);

    await scheduler.sweepOnce();

    expect(dispatch.resolveOffer).toHaveBeenCalledWith("offer-1", "EXPIRED");
    expect(realtime.emitRideSearching).toHaveBeenCalledWith("rider-1", {
      rideId: "ride-1",
    });
    expect(dispatch.dispatchRide).toHaveBeenCalledWith("ride-1");
  });

  it("expires offers for rides that stopped searching without retrying", async () => {
    const { scheduler, prisma, dispatch } = createScheduler();
    prisma.rideOffer.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "offer-1", rideId: "ride-1" }]);

    await scheduler.sweepOnce();

    expect(dispatch.resolveOffer).toHaveBeenCalledWith("offer-1", "EXPIRED");
    expect(dispatch.dispatchRide).not.toHaveBeenCalled();
  });

  it("recovers requested rides that have no live offer", async () => {
    const { scheduler, prisma, dispatch } = createScheduler();
    prisma.ride.findMany.mockResolvedValue([{ id: "ride-1" }]);

    await scheduler.sweepOnce();

    expect(dispatch.dispatchRide).toHaveBeenCalledWith("ride-1");
  });

  it("retries rides whose deferred dispatch is due", async () => {
    const { scheduler, prisma, dispatch } = createScheduler();
    prisma.ride.findMany.mockResolvedValue([{ id: "ride-1" }]);

    await scheduler.sweepOnce();

    expect(prisma.ride.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "REQUESTED",
          driverId: null,
          OR: expect.arrayContaining([
            { dispatchExhaustedAt: null },
            { dispatchExhaustedAt: { lte: expect.any(Date) } },
          ]),
        }),
      }),
    );
    expect(dispatch.dispatchRide).toHaveBeenCalledWith("ride-1");
  });

  it("marks stale drivers offline, removes them from GEO, and retries their offer", async () => {
    const { scheduler, prisma, locations, dispatch, realtime } =
      createScheduler();
    prisma.rideOffer.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: "offer-1",
          rideId: "ride-1",
          ride: { riderId: "rider-1", status: "REQUESTED", driverId: null },
        },
      ]);
    prisma.driver.findMany.mockResolvedValue([
      {
        id: "driver-1",
        status: "IDLE",
        currentLatitude: 30.0444,
        currentLongitude: 31.2357,
        lastHeartbeatAt: new Date(Date.now() - 60_000),
        rides: [],
      },
    ]);
    (scheduler as unknown as { tick: number }).tick = 9;

    await scheduler.sweepOnce();

    expect(prisma.driver.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "driver-1", status: { not: "OFFLINE" } },
        data: { status: "OFFLINE", isOnline: false, isAvailable: false },
      }),
    );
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

  it("repairs an orphaned BUSY driver back to IDLE", async () => {
    const { scheduler, prisma, locations } = createScheduler();
    prisma.driver.findMany.mockResolvedValue([
      {
        id: "driver-1",
        status: "BUSY",
        currentLatitude: 30.0444,
        currentLongitude: 31.2357,
        lastHeartbeatAt: new Date(),
        rides: [],
      },
    ]);
    (scheduler as unknown as { tick: number }).tick = 9;

    await scheduler.sweepOnce();

    expect(prisma.driver.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "driver-1", status: "BUSY" },
        data: { status: "IDLE", isOnline: true, isAvailable: true },
      }),
    );
    expect(locations.upsert).toHaveBeenCalledWith(
      "driver-1",
      30.0444,
      31.2357,
    );
  });

  it("re-adds a fresh idle driver to GEO", async () => {
    const { scheduler, prisma, locations } = createScheduler();
    prisma.driver.findMany.mockResolvedValue([
      {
        id: "driver-1",
        status: "IDLE",
        currentLatitude: 30.0444,
        currentLongitude: 31.2357,
        lastHeartbeatAt: new Date(),
        rides: [],
      },
    ]);
    (scheduler as unknown as { tick: number }).tick = 9;

    await scheduler.sweepOnce();

    expect(locations.upsert).toHaveBeenCalledWith(
      "driver-1",
      30.0444,
      31.2357,
    );
  });
});
