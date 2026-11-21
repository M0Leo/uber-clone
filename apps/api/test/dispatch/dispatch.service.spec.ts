import { DispatchService } from "../../src/dispatch/dispatch.service";

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

jest.mock("../../src/dispatch/driver-location.service", () => ({
  DriverLocationService: class DriverLocationService {},
}));

jest.mock("../../src/realtime/realtime.gateway", () => ({
  RealtimeGateway: class RealtimeGateway {},
}));

jest.mock("../../src/drivers/driver.mapper", () => ({
  mapPlace: jest.fn(() => ({
    latitude: 0,
    longitude: 0,
    address: "test place",
  })),
}));

const decimal = (value: number) =>
  ({
    toNumber: () => value,
    toFixed: (digits = 2) => value.toFixed(digits),
  }) as never;

function createRide() {
  return {
    id: "ride-1",
    riderId: "rider-1",
    status: "REQUESTED" as const,
    driverId: null,
    pickupLatitude: decimal(30.0444),
    pickupLongitude: decimal(31.2357),
    pickupAddress: "Pickup",
    dropoffLatitude: decimal(30.1),
    dropoffLongitude: decimal(31.3),
    dropoffAddress: "Dropoff",
    estimatedDistance: decimal(5),
    estimatedDuration: 12,
    estimatedFare: decimal(50),
    requestedAt: new Date("2026-11-16T10:00:00.000Z"),
    dispatchExhaustedAt: null,
  };
}

function createService() {
  const prisma = {
    ride: {
      findUnique: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    rideOffer: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    driver: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  const locations = {
    nearby: jest.fn().mockResolvedValue([]),
  };
  const realtime = {
    emitRideOffer: jest.fn(),
    emitOfferClosed: jest.fn(),
    emitRideSearching: jest.fn(),
    emitRideUpdated: jest.fn(),
    emitRideNoDrivers: jest.fn(),
  };
  const service = new DispatchService(
    prisma as never,
    locations as never,
    realtime as never,
  );

  return { service, prisma, locations, realtime };
}

describe("DispatchService", () => {
  it("offers the nearest eligible driver", async () => {
    const { service, prisma, locations, realtime } = createService();
    const shownAt = new Date("2026-11-16T10:00:01.000Z");
    const expiresAt = new Date("2026-11-16T10:00:16.000Z");
    prisma.ride.findUnique.mockResolvedValue(createRide());
    locations.nearby.mockResolvedValue([
      { driverId: "driver-1", distanceKm: 0.5 },
    ]);
    prisma.driver.findMany.mockResolvedValue([{ id: "driver-1" }]);
    prisma.rideOffer.create.mockResolvedValue({ shownAt, expiresAt });

    await service.dispatchRide("ride-1");

    expect(prisma.rideOffer.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          rideId: "ride-1",
          driverId: "driver-1",
        }),
      }),
    );
    expect(realtime.emitRideOffer).toHaveBeenCalledWith(
      "driver-1",
      expect.objectContaining({
        rideId: "ride-1",
        distanceToPickupKm: 0.5,
      }),
    );
    expect(realtime.emitRideNoDrivers).not.toHaveBeenCalled();
  });

  it("keeps searching after a deferred attempt", async () => {
    const { service, prisma, locations } = createService();
    prisma.ride.findUnique.mockResolvedValue({
      ...createRide(),
      dispatchExhaustedAt: new Date("2026-11-16T10:00:01.000Z"),
    });
    locations.nearby.mockResolvedValue([
      { driverId: "driver-1", distanceKm: 0.5 },
    ]);
    prisma.driver.findMany.mockResolvedValue([{ id: "driver-1" }]);
    prisma.rideOffer.create.mockResolvedValue({
      shownAt: new Date("2026-11-16T10:00:02.000Z"),
      expiresAt: new Date("2026-11-16T10:00:17.000Z"),
    });

    await service.dispatchRide("ride-1");

    expect(locations.nearby).toHaveBeenCalled();
    expect(prisma.rideOffer.create).toHaveBeenCalled();
  });

  it("re-offers a driver after the retry cooldown", async () => {
    const { service, prisma, locations, realtime } = createService();
    prisma.ride.findUnique.mockResolvedValue(createRide());
    locations.nearby.mockResolvedValue([
      { driverId: "driver-1", distanceKm: 0.5 },
    ]);
    prisma.rideOffer.findMany.mockResolvedValue([
      {
        id: "offer-1",
        driverId: "driver-1",
        resolution: "EXPIRED",
        resolvedAt: new Date(Date.now() - 61_000),
        fareAtOffer: decimal(50),
      },
    ]);
    prisma.driver.findMany.mockResolvedValue([{ id: "driver-1" }]);

    await service.dispatchRide("ride-1");

    expect(prisma.rideOffer.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "offer-1" }),
        data: expect.objectContaining({
          resolution: null,
          resolvedAt: null,
          shownAt: expect.any(Date),
          expiresAt: expect.any(Date),
        }),
      }),
    );
    expect(realtime.emitRideOffer).toHaveBeenCalledWith(
      "driver-1",
      expect.anything(),
    );
  });

  it("re-offers a driver immediately when the fare increased", async () => {
    const { service, prisma, locations, realtime } = createService();
    prisma.ride.findUnique.mockResolvedValue({
      ...createRide(),
      estimatedFare: decimal(75),
    });
    locations.nearby.mockResolvedValue([
      { driverId: "driver-1", distanceKm: 0.5 },
    ]);
    prisma.rideOffer.findMany.mockResolvedValue([
      {
        id: "offer-1",
        driverId: "driver-1",
        resolution: "REJECTED",
        resolvedAt: new Date(Date.now() - 1_000),
        fareAtOffer: decimal(50),
      },
    ]);
    prisma.driver.findMany.mockResolvedValue([{ id: "driver-1" }]);

    await service.dispatchRide("ride-1");

    expect(prisma.rideOffer.updateMany).toHaveBeenCalled();
    expect(realtime.emitRideOffer).toHaveBeenCalledWith(
      "driver-1",
      expect.anything(),
    );
  });

  it("does not re-offer a driver who declined recently at the same fare", async () => {
    const { service, prisma, locations, realtime } = createService();
    prisma.ride.findUnique.mockResolvedValue(createRide());
    locations.nearby.mockResolvedValue([
      { driverId: "driver-1", distanceKm: 0.5 },
    ]);
    prisma.rideOffer.findMany.mockResolvedValue([
      {
        id: "offer-1",
        driverId: "driver-1",
        resolution: "REJECTED",
        resolvedAt: new Date(Date.now() - 1_000),
        fareAtOffer: decimal(50),
      },
    ]);
    prisma.driver.findMany.mockResolvedValue([{ id: "driver-1" }]);

    await service.dispatchRide("ride-1");

    expect(prisma.rideOffer.create).not.toHaveBeenCalled();
    expect(prisma.rideOffer.updateMany).not.toHaveBeenCalled();
    expect(realtime.emitRideOffer).not.toHaveBeenCalled();
  });

  it("leaves an existing live offer alone", async () => {
    const { service, prisma, locations } = createService();
    prisma.ride.findUnique.mockResolvedValue(createRide());
    prisma.rideOffer.findFirst.mockResolvedValue({
      id: "offer-1",
      expiresAt: new Date(Date.now() + 10_000),
    });

    await service.dispatchRide("ride-1");

    expect(locations.nearby).not.toHaveBeenCalled();
    expect(prisma.rideOffer.create).not.toHaveBeenCalled();
  });

  it("resolves an expired offer and notifies the rider that dispatch is continuing", async () => {
    const { service, prisma, realtime } = createService();
    prisma.ride.findUnique.mockResolvedValue(createRide());
    prisma.rideOffer.findFirst.mockResolvedValue({
      id: "offer-1",
      expiresAt: new Date(Date.now() - 1_000),
    });
    prisma.rideOffer.findUnique.mockResolvedValue({
      id: "offer-1",
      rideId: "ride-1",
      driverId: "driver-1",
    });

    await service.dispatchRide("ride-1");

    expect(realtime.emitOfferClosed).toHaveBeenCalledWith("driver-1", {
      rideId: "ride-1",
      reason: "EXPIRED",
    });
    expect(realtime.emitRideSearching).toHaveBeenCalledWith("rider-1", {
      rideId: "ride-1",
    });
    expect(prisma.rideOffer.create).not.toHaveBeenCalled();
  });

  it("continues to the next candidate when an offer insert races", async () => {
    const { service, prisma, locations, realtime } = createService();
    prisma.ride.findUnique.mockResolvedValue(createRide());
    locations.nearby.mockResolvedValue([
      { driverId: "driver-1", distanceKm: 0.5 },
      { driverId: "driver-2", distanceKm: 1 },
    ]);
    prisma.driver.findMany.mockResolvedValue([
      { id: "driver-1" },
      { id: "driver-2" },
    ]);
    prisma.rideOffer.create
      .mockRejectedValueOnce({ code: "P2002" })
      .mockResolvedValueOnce({
        shownAt: new Date("2026-11-16T10:00:01.000Z"),
        expiresAt: new Date("2026-11-16T10:00:16.000Z"),
      });

    await service.dispatchRide("ride-1");

    expect(prisma.rideOffer.create).toHaveBeenCalledTimes(2);
    expect(realtime.emitRideOffer).toHaveBeenCalledWith(
      "driver-2",
      expect.anything(),
    );
  });

  it("defers each failed attempt and notifies the rider to refetch ride state", async () => {
    const { service, prisma, realtime } = createService();
    prisma.ride.findUnique.mockResolvedValue(createRide());

    await service.dispatchRide("ride-1");
    await service.dispatchRide("ride-1");

    expect(prisma.ride.updateMany).toHaveBeenCalledTimes(2);
    expect(prisma.ride.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: "ride-1", status: "REQUESTED", driverId: null },
        data: { dispatchExhaustedAt: expect.any(Date) },
      }),
    );
    expect(realtime.emitRideUpdated).toHaveBeenCalledWith("rider-1", null, {
      rideId: "ride-1",
      status: "REQUESTED",
    });
    expect(realtime.emitRideNoDrivers).not.toHaveBeenCalled();
  });

  it("resolves an offer idempotently", async () => {
    const { service, prisma, realtime } = createService();
    prisma.rideOffer.findUnique.mockResolvedValue({
      id: "offer-1",
      rideId: "ride-1",
      driverId: "driver-1",
    });
    prisma.rideOffer.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    await expect(service.resolveOffer("offer-1", "EXPIRED")).resolves.toBe(
      true,
    );
    await expect(service.resolveOffer("offer-1", "EXPIRED")).resolves.toBe(
      false,
    );

    expect(realtime.emitOfferClosed).toHaveBeenCalledTimes(1);
  });
});
