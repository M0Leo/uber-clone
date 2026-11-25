import { Prisma } from "../../src/generated/prisma/client";
import { RidesService } from "../../src/rides/rides.service";

jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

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
  mapRide: jest.fn((ride: unknown) => ride),
  mapPayment: jest.fn((payment: unknown) => payment),
  mapPlace: jest.fn(),
  mapDriverProfile: jest.fn(),
  mapDriverPublicProfile: jest.fn(),
  mapPublicUser: jest.fn(),
}));

const money = (value: string) => new Prisma.Decimal(value);

function ratingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "rating-1",
    rideId: "ride-1",
    riderId: "rider-1",
    driverId: "driver-1",
    rating: money("5.00"),
    feedback: "Great trip",
    createdAt: new Date("2026-11-17T10:00:00.000Z"),
    ...overrides,
  };
}

async function expectDomainError(
  promise: Promise<unknown>,
  statusCode: number,
  code: string,
  message: string,
): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    response: expect.objectContaining({ statusCode, code, message }),
  });
}

function createService() {
  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(0),
    ride: {
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
    rideOffer: {
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    driver: {
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    payment: {
      create: jest.fn(),
    },
    outboxEvent: { create: jest.fn().mockResolvedValue({}) },
    ratings: {
      create: jest.fn(),
      aggregate: jest.fn(),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    ),
    ride: {
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    driver: {
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
    },
    ratings: {
      findFirst: jest.fn(),
    },
  };
  const config = { get: jest.fn() };
  const routing = { route: jest.fn() };
  const dispatch = {
    dispatchRide: jest.fn().mockResolvedValue(undefined),
    resolveOffer: jest.fn().mockResolvedValue(true),
  };
  const locations = {
    nearby: jest.fn().mockResolvedValue([]),
    upsert: jest.fn().mockResolvedValue(undefined),
    remove: jest.fn().mockResolvedValue(undefined),
  };
  const realtime = {
    emitRideSearching: jest.fn(),
    emitRideUpdated: jest.fn(),
    emitPaymentUpdated: jest.fn(),
    emitOfferClosed: jest.fn(),
    emitRideNoDrivers: jest.fn(),
  };
  const service = new (RidesService as unknown as new (
    ...args: unknown[]
  ) => RidesService)(
    prisma as never,
    config as never,
    routing as never,
    dispatch as never,
    locations as never,
    realtime as never,
  );

  return {
    service,
    prisma,
    tx,
    routing,
    dispatch,
    locations,
    realtime,
  };
}

describe("RidesService", () => {
  it("creates a ride for any valid coordinate without a city lookup", async () => {
    const { service, tx, routing, dispatch } = createService();
    routing.route.mockResolvedValue({
      distanceKm: 5,
      durationMin: 12,
      geometry: null,
    });
    tx.ride.findFirst.mockResolvedValue(null);
    tx.ride.create.mockResolvedValue({ id: "ride-1" });

    await service.createRide("rider-1", {
      pickup: { latitude: 10, longitude: 20, address: "Anywhere" },
      dropoff: { latitude: 10.1, longitude: 20.1, address: "Elsewhere" },
      paymentMethod: "CASH",
    });

    const createArgs = tx.ride.create.mock.calls[0][0];
    expect(createArgs.data).not.toHaveProperty("cityId");
    expect(createArgs.data).toEqual(
      expect.objectContaining({
        riderId: "rider-1",
        status: "REQUESTED",
        pickupLatitude: 10,
        pickupLongitude: 20,
      }),
    );
    expect(dispatch.dispatchRide).toHaveBeenCalledWith("ride-1");
  });

  it("finds nearby drivers from the global GEO index and filters them in Postgres", async () => {
    const { service, prisma, locations } = createService();
    prisma.ride.findFirst.mockResolvedValue({
      pickupLatitude: money("30.0444"),
      pickupLongitude: money("31.2357"),
    });
    locations.nearby.mockResolvedValue([
      { driverId: "driver-1", distanceKm: 1.2 },
      { driverId: "driver-2", distanceKm: 2.5 },
      { driverId: "driver-3", distanceKm: 0.5 },
    ]);
    prisma.driver.findMany.mockResolvedValue([
      {
        id: "driver-2",
        currentLatitude: money("30.05"),
        currentLongitude: money("31.24"),
        lastLocationUpdate: new Date("2026-11-16T10:00:00.000Z"),
      },
      {
        id: "driver-1",
        currentLatitude: money("30.04"),
        currentLongitude: money("31.23"),
        lastLocationUpdate: new Date("2026-11-16T10:00:01.000Z"),
      },
    ]);

    const result = await service.getNearbyDrivers("rider-1", "ride-1");

    expect(locations.nearby).toHaveBeenCalledWith(
      30.0444,
      31.2357,
      20,
      3,
    );
    expect(prisma.driver.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          lastHeartbeatAt: { gte: expect.any(Date) },
          vehicle: { is: { approvalStatus: "APPROVED" } },
          offers: { none: { resolution: null } },
        }),
      }),
    );
    expect(result.drivers.map((driver) => driver.driverId)).toEqual([
      "driver-1",
      "driver-2",
    ]);
  });

  it("accepts an offer without any city equality check", async () => {
    const { service, prisma, tx, locations } = createService();
    prisma.driver.findUnique.mockResolvedValue({
      id: "driver-1",
      status: "IDLE",
      vehicle: { approvalStatus: "APPROVED" },
    });
    tx.ride.findUnique.mockResolvedValue({
      id: "ride-1",
      riderId: "rider-1",
      status: "REQUESTED",
      driverId: null,
      estimatedFare: money("50"),
    });
    tx.rideOffer.findUnique.mockResolvedValue({
      id: "offer-1",
      resolution: null,
      expiresAt: new Date(Date.now() + 10_000),
      fareAtOffer: money("50"),
    });
    tx.ride.findUniqueOrThrow.mockResolvedValue({
      id: "ride-1",
      riderId: "rider-1",
      driverId: "driver-1",
      status: "ACCEPTED",
    });

    await service.acceptRide("user-1", "ride-1", 50);

    expect(locations.remove).toHaveBeenCalledWith("driver-1");
  });

  it("cancels an accepted ride and re-adds the online driver to GEO", async () => {
    const { service, tx, locations } = createService();
    tx.ride.findFirst.mockResolvedValue({
      status: "ACCEPTED",
      riderId: "rider-1",
      driverId: "driver-1",
      driver: { userId: "driver-user-1" },
    });
    tx.driver.findUnique.mockResolvedValue({
      status: "IDLE",
      currentLatitude: money("30"),
      currentLongitude: money("31"),
    });
    tx.ride.findUniqueOrThrow.mockResolvedValue({
      id: "ride-1",
      riderId: "rider-1",
      driverId: "driver-1",
      status: "CANCELLED",
    });

    await service.cancelRide(
      { id: "rider-1", email: "rider@example.com", role: "RIDER" },
      "ride-1",
    );

    expect(locations.upsert).toHaveBeenCalledWith("driver-1", 30, 31);
  });

  it("closes the live offer on a fare change without touching Redis", async () => {
    const { service, tx, realtime, locations } = createService();
    tx.ride.findFirst.mockResolvedValue({ status: "REQUESTED" });
    tx.rideOffer.findFirst.mockResolvedValue({
      id: "offer-1",
      driverId: "driver-1",
    });
    tx.ride.findUniqueOrThrow.mockResolvedValue({
      id: "ride-1",
      status: "REQUESTED",
    });

    await service.updateFare("rider-1", "ride-1", { fare: 75 });

    expect(realtime.emitOfferClosed).toHaveBeenCalledWith("driver-1", {
      rideId: "ride-1",
      reason: "FARE_CHANGED",
    });
    expect(locations.upsert).not.toHaveBeenCalled();
    expect(locations.remove).not.toHaveBeenCalled();
  });

  it("keeps a deferred requested ride in SEARCHING state", async () => {
    const { service, prisma } = createService();
    const ride = {
      id: "ride-1",
      riderId: "rider-1",
      status: "REQUESTED",
      driverId: null,
      dispatchExhaustedAt: new Date("2026-11-16T10:00:00.000Z"),
    };
    prisma.ride.findMany.mockResolvedValue([]);
    prisma.ride.findFirst.mockResolvedValue(ride);

    const result = await service.getActiveRide({
      id: "rider-1",
      email: "rider@example.com",
      role: "RIDER",
    });

    expect(result.dispatchState).toBe("SEARCHING");
  });

  it("completes an in-progress ride and re-adds the online driver to GEO", async () => {
    const { service, tx, locations } = createService();
    tx.driver.findUnique.mockResolvedValue({
      id: "driver-1",
      status: "IDLE",
      currentLatitude: money("30"),
      currentLongitude: money("31"),
    });
    tx.ride.findUnique.mockResolvedValue({
      id: "ride-1",
      riderId: "rider-1",
      driverId: "driver-1",
      status: "IN_PROGRESS",
      currency: "EGP",
      paymentMethod: "CASH",
      estimatedFare: money("50"),
    });
    tx.payment.create.mockResolvedValue({ id: "payment-1" });
    tx.driver.update.mockResolvedValue({
      id: "driver-1",
      status: "IDLE",
      currentLatitude: money("30"),
      currentLongitude: money("31"),
    });
    tx.ride.findUniqueOrThrow.mockResolvedValue({
      id: "ride-1",
      riderId: "rider-1",
      driverId: "driver-1",
      status: "COMPLETED",
    });

    await service.completeRide("user-1", "ride-1", {
      actualDistance: "5.00",
      actualDuration: 12,
    });

    expect(locations.upsert).toHaveBeenCalledWith("driver-1", 30, 31);
  });

  it("notifies the rider when a card payment is created at completion", async () => {
    const { service, tx, realtime } = createService();
    tx.driver.findUnique.mockResolvedValue({
      id: "driver-1",
      status: "IDLE",
      currentLatitude: money("30"),
      currentLongitude: money("31"),
    });
    tx.ride.findUnique.mockResolvedValue({
      id: "ride-1",
      riderId: "rider-1",
      driverId: "driver-1",
      status: "IN_PROGRESS",
      currency: "EGP",
      paymentMethod: "STRIPE",
      estimatedFare: money("50"),
    });
    tx.payment.create.mockResolvedValue({ id: "payment-1", status: "PENDING" });
    tx.driver.update.mockResolvedValue({
      id: "driver-1",
      status: "IDLE",
      currentLatitude: money("30"),
      currentLongitude: money("31"),
    });
    tx.ride.findUniqueOrThrow.mockResolvedValue({
      id: "ride-1",
      riderId: "rider-1",
      driverId: "driver-1",
      status: "COMPLETED",
    });

    await service.completeRide("user-1", "ride-1", {
      actualDistance: "5.00",
      actualDuration: 12,
    });

    expect(realtime.emitPaymentUpdated).toHaveBeenCalledWith(
      "rider-1",
      "driver-1",
      {
        paymentId: "payment-1",
        rideId: "ride-1",
        status: "PENDING",
      }
    );
  });

  it("queues a saved-card charge when a card ride completes", async () => {
    const { service, tx } = createService();
    tx.driver.findUnique.mockResolvedValue({
      id: "driver-1",
      status: "IDLE",
      currentLatitude: money("30"),
      currentLongitude: money("31"),
    });
    tx.ride.findUnique.mockResolvedValue({
      id: "ride-1",
      riderId: "rider-1",
      driverId: "driver-1",
      status: "IN_PROGRESS",
      currency: "EGP",
      paymentMethod: "STRIPE",
      estimatedFare: money("50"),
    });
    tx.payment.create.mockResolvedValue({
      id: "payment-1",
      status: "PENDING",
      method: "STRIPE",
    });
    tx.driver.update.mockResolvedValue({
      id: "driver-1",
      status: "IDLE",
      currentLatitude: money("30"),
      currentLongitude: money("31"),
    });
    tx.ride.findUniqueOrThrow.mockResolvedValue({
      id: "ride-1",
      riderId: "rider-1",
      driverId: "driver-1",
      status: "COMPLETED",
    });

    await service.completeRide("user-1", "ride-1", {
      actualDistance: "5.00",
      actualDuration: 12,
    });

    expect(tx.outboxEvent.create).toHaveBeenCalledWith({
      data: {
        eventKey: "payment:payment-1:charge",
        type: "payment.charge",
        payload: { paymentId: "payment-1", rideId: "ride-1" },
      },
    });
  });

  it("does not queue a card charge when a cash ride completes", async () => {
    const { service, tx } = createService();
    tx.driver.findUnique.mockResolvedValue({
      id: "driver-1",
      status: "IDLE",
      currentLatitude: money("30"),
      currentLongitude: money("31"),
    });
    tx.ride.findUnique.mockResolvedValue({
      id: "ride-1",
      riderId: "rider-1",
      driverId: "driver-1",
      status: "IN_PROGRESS",
      currency: "EGP",
      paymentMethod: "CASH",
      estimatedFare: money("50"),
    });
    tx.payment.create.mockResolvedValue({
      id: "payment-1",
      status: "SUCCEEDED",
      method: "CASH",
    });
    tx.driver.update.mockResolvedValue({
      id: "driver-1",
      status: "IDLE",
      currentLatitude: money("30"),
      currentLongitude: money("31"),
    });
    tx.ride.findUniqueOrThrow.mockResolvedValue({
      id: "ride-1",
      riderId: "rider-1",
      driverId: "driver-1",
      status: "COMPLETED",
    });

    await service.completeRide("user-1", "ride-1", {
      actualDistance: "5.00",
      actualDuration: 12,
    });

    expect(tx.outboxEvent.create).not.toHaveBeenCalled();
  });

  it("rejects nearby-driver lookup for a ride the rider does not own", async () => {
    const { service, prisma } = createService();
    prisma.ride.findFirst.mockResolvedValue(null);

    await expect(
      service.getNearbyDrivers("rider-1", "ride-1"),
    ).rejects.toThrow();
  });

  it("returns ride details to the rider, assigned driver, or admin", async () => {
    const { service, prisma } = createService();
    const ride = { id: "ride-1", status: "COMPLETED" };
    prisma.ride.findFirst.mockResolvedValue(ride);

    await expect(
      service.getRide(
        { id: "rider-1", email: "rider@example.com", role: "RIDER" },
        "ride-1",
      ),
    ).resolves.toBe(ride);
    await expect(
      service.getRide(
        { id: "driver-user-1", email: "driver@example.com", role: "DRIVER" },
        "ride-1",
      ),
    ).resolves.toBe(ride);
    await expect(
      service.getRide(
        { id: "admin-1", email: "admin@example.com", role: "ADMIN" },
        "ride-1",
      ),
    ).resolves.toBe(ride);

    expect(prisma.ride.findFirst).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: {
          id: "ride-1",
          OR: [
            { riderId: "rider-1" },
            { driver: { userId: "rider-1" } },
          ],
        },
      }),
    );
    expect(prisma.ride.findFirst).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: {
          id: "ride-1",
          OR: [
            { riderId: "driver-user-1" },
            { driver: { userId: "driver-user-1" } },
          ],
        },
      }),
    );
    expect(prisma.ride.findFirst).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ where: { id: "ride-1" } }),
    );
  });

  it("returns not found for a ride the caller cannot access", async () => {
    const { service, prisma } = createService();
    prisma.ride.findFirst.mockResolvedValue(null);

    await expect(
      service.getRide(
        { id: "rider-2", email: "other@example.com", role: "RIDER" },
        "ride-1",
      ),
    ).rejects.toThrow("Ride not found");
  });

  it("creates a completed-ride rating and refreshes the driver average", async () => {
    const { service, tx } = createService();
    tx.ride.findFirst.mockResolvedValue({
      id: "ride-1",
      status: "COMPLETED",
      driverId: "driver-1",
    });
    tx.ratings.create.mockResolvedValue(ratingRow());
    tx.ratings.aggregate.mockResolvedValue({
      _avg: { rating: money("4.75") },
    });

    const result = await service.rateRide("rider-1", "ride-1", {
      rating: 5,
      feedback: "  Great trip  ",
    });

    expect(tx.ratings.create).toHaveBeenCalledWith({
      data: {
        rideId: "ride-1",
        riderId: "rider-1",
        driverId: "driver-1",
        rating: 5,
        feedback: "Great trip",
      },
    });
    expect(tx.ratings.aggregate).toHaveBeenCalledWith({
      where: { driverId: "driver-1" },
      _avg: { rating: true },
    });
    const driverUpdate = tx.driver.update.mock.calls[0][0] as {
      where: { id: string };
      data: { rating: Prisma.Decimal };
    };
    expect(driverUpdate.where).toEqual({ id: "driver-1" });
    expect(driverUpdate.data.rating.toFixed(2)).toBe("4.75");
    expect(tx.ride.update).toHaveBeenCalledWith({
      where: { id: "ride-1" },
      data: { rating: 5, feedback: "Great trip" },
    });
    expect(result).toEqual({
      id: "rating-1",
      rideId: "ride-1",
      riderId: "rider-1",
      driverId: "driver-1",
      rating: "5.00",
      feedback: "Great trip",
      createdAt: "2026-11-17T10:00:00.000Z",
    });
  });

  it("stores null feedback when the rider omits it", async () => {
    const { service, tx } = createService();
    tx.ride.findFirst.mockResolvedValue({
      id: "ride-1",
      status: "COMPLETED",
      driverId: "driver-1",
    });
    tx.ratings.create.mockResolvedValue(
      ratingRow({ feedback: null }),
    );
    tx.ratings.aggregate.mockResolvedValue({
      _avg: { rating: money("5.00") },
    });

    await service.rateRide("rider-1", "ride-1", { rating: 5 });

    expect(tx.ratings.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ feedback: null }),
    });
    expect(tx.ride.update).toHaveBeenCalledWith({
      where: { id: "ride-1" },
      data: { rating: 5, feedback: null },
    });
  });

  it("rejects a rating for a ride the rider does not own", async () => {
    const { service, tx } = createService();
    tx.ride.findFirst.mockResolvedValue(null);

    await expectDomainError(
      service.rateRide("rider-2", "ride-1", { rating: 5 }),
      404,
      "RIDE_NOT_FOUND",
      "Ride not found",
    );
    expect(tx.ratings.create).not.toHaveBeenCalled();
  });

  it("rejects a rating for a ride that is not completed", async () => {
    const { service, tx } = createService();
    tx.ride.findFirst.mockResolvedValue({
      id: "ride-1",
      status: "IN_PROGRESS",
      driverId: "driver-1",
    });

    await expectDomainError(
      service.rateRide("rider-1", "ride-1", { rating: 5 }),
      409,
      "INVALID_RIDE_STATUS",
      "This ride cannot be rated",
    );
    expect(tx.ratings.create).not.toHaveBeenCalled();
  });

  it("rejects a duplicate rating without changing the driver average", async () => {
    const { service, tx } = createService();
    tx.ride.findFirst.mockResolvedValue({
      id: "ride-1",
      status: "COMPLETED",
      driverId: "driver-1",
    });
    tx.ratings.create.mockRejectedValue({ code: "P2002" });

    await expectDomainError(
      service.rateRide("rider-1", "ride-1", { rating: 4 }),
      409,
      "DUPLICATE_RATING",
      "This ride has already been rated",
    );
    expect(tx.ratings.aggregate).not.toHaveBeenCalled();
    expect(tx.driver.update).not.toHaveBeenCalled();
    expect(tx.ride.update).not.toHaveBeenCalled();
  });

  it("returns a ride rating to the rider, assigned driver, or admin", async () => {
    const { service, prisma } = createService();
    prisma.ratings.findFirst.mockResolvedValue(ratingRow());

    await expect(
      service.getRideRating(
        { id: "rider-1", email: "rider@example.com", role: "RIDER" },
        "ride-1",
      ),
    ).resolves.toEqual({
      id: "rating-1",
      rideId: "ride-1",
      riderId: "rider-1",
      driverId: "driver-1",
      rating: "5.00",
      feedback: "Great trip",
      createdAt: "2026-11-17T10:00:00.000Z",
    });
    await expect(
      service.getRideRating(
        { id: "driver-user-1", email: "driver@example.com", role: "DRIVER" },
        "ride-1",
      ),
    ).resolves.toEqual(expect.objectContaining({ id: "rating-1" }));
    await expect(
      service.getRideRating(
        { id: "admin-1", email: "admin@example.com", role: "ADMIN" },
        "ride-1",
      ),
    ).resolves.toEqual(expect.objectContaining({ id: "rating-1" }));

    expect(prisma.ratings.findFirst).toHaveBeenNthCalledWith(1, {
      where: {
        rideId: "ride-1",
        ride: {
          OR: [
            { riderId: "rider-1" },
            { driver: { userId: "rider-1" } },
          ],
        },
      },
    });
    expect(prisma.ratings.findFirst).toHaveBeenNthCalledWith(2, {
      where: {
        rideId: "ride-1",
        ride: {
          OR: [
            { riderId: "driver-user-1" },
            { driver: { userId: "driver-user-1" } },
          ],
        },
      },
    });
    expect(prisma.ratings.findFirst).toHaveBeenNthCalledWith(3, {
      where: { rideId: "ride-1" },
    });
  });

  it("returns not found when a ride has not been rated", async () => {
    const { service, prisma } = createService();
    prisma.ratings.findFirst.mockResolvedValue(null);

    await expectDomainError(
      service.getRideRating(
        { id: "rider-1", email: "rider@example.com", role: "RIDER" },
        "ride-1",
      ),
      404,
      "RATING_NOT_FOUND",
      "Rating not found",
    );
  });

  it("routes from the driver's live location to pickup for an accepted ride", async () => {
    const { service, prisma, routing } = createService();
    const geometry = {
      type: "LineString" as const,
      coordinates: [
        [31.2, 30.0],
        [31.2357, 30.0444],
      ],
    };
    prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
    prisma.ride.findFirst.mockResolvedValue({
      id: "ride-1",
      status: "ACCEPTED",
      arrivedAt: null,
      pickupLatitude: money("30.0444"),
      pickupLongitude: money("31.2357"),
      pickupAddress: "Pickup address",
    });
    routing.route.mockResolvedValue({
      distanceKm: 7.5,
      durationMin: 15,
      geometry,
    });

    const result = await service.getArrivalRoute("user-1", "ride-1", {
      latitude: 30,
      longitude: 31.2,
    });

    expect(prisma.ride.findFirst).toHaveBeenCalledWith({
      where: { id: "ride-1", driverId: "driver-1" },
      select: {
        status: true,
        arrivedAt: true,
        pickupLatitude: true,
        pickupLongitude: true,
        pickupAddress: true,
      },
    });
    expect(routing.route).toHaveBeenCalledWith(
      {
        latitude: 30,
        longitude: 31.2,
        address: "Driver location",
      },
      {
        latitude: 30.0444,
        longitude: 31.2357,
        address: "Pickup address",
      },
    );
    expect(result).toEqual({ route: geometry });
  });

  it("rejects an arrival-route request for another driver's ride", async () => {
    const { service, prisma, routing } = createService();
    prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
    prisma.ride.findFirst.mockResolvedValue(null);

    await expectDomainError(
      service.getArrivalRoute("user-1", "ride-1", {
        latitude: 30,
        longitude: 31.2,
      }),
      404,
      "RIDE_NOT_FOUND",
      "Ride not found",
    );
    expect(routing.route).not.toHaveBeenCalled();
  });

  it("returns no arrival route once the ride is past the arrival phase", async () => {
    const { service, prisma, routing } = createService();
    prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
    prisma.ride.findFirst.mockResolvedValue({
      id: "ride-1",
      status: "IN_PROGRESS",
      arrivedAt: new Date("2026-11-18T10:00:00.000Z"),
      pickupLatitude: money("30.0444"),
      pickupLongitude: money("31.2357"),
      pickupAddress: "Pickup address",
    });

    await expect(
      service.getArrivalRoute("user-1", "ride-1", {
        latitude: 30,
        longitude: 31.2,
      }),
    ).resolves.toEqual({ route: null });
    expect(routing.route).not.toHaveBeenCalled();
  });
});
