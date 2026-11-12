import { Logger } from "@nestjs/common";

import { DomainException } from "../../src/common/exceptions/domain.exception";
import { Prisma } from "../../src/generated/prisma/client";
import { acceptRideSchema } from "../../src/rides/dto/ride.schemas";
import { RidesService } from "../../src/rides/rides.service";

jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

jest.mock("../../src/dispatch/dispatch.service", () => ({
  DispatchService: class DispatchService {},
}));

jest.mock("../../src/dispatch/presence.service", () => ({
  PresenceService: class PresenceService {},
}));

jest.mock("../../src/realtime/realtime.gateway", () => ({
  RealtimeGateway: class RealtimeGateway {},
}));

const now = new Date("2026-11-04T12:00:00.000Z");
const routeGeometry = {
  type: "LineString" as const,
  coordinates: [
    [31.0, 30.0],
    [31.025, 30.025],
    [31.05, 30.05],
  ] as [number, number][],
};

function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "user-1",
    fullName: "Mona Hassan",
    email: "mona@example.com",
    phone: "+201001234567",
    photoUrl: null,
    role: "DRIVER",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function vehicleRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "vehicle-1",
    driverId: "driver-1",
    make: "Toyota",
    model: "Corolla",
    color: "White",
    plateNumber: "ABC-123",
    approvalStatus: "APPROVED",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function driverRow(overrides: Record<string, unknown> = {}) {
  const isOnline = overrides.isOnline ?? true;
  const isAvailable = overrides.isAvailable ?? true;
  const derivedStatus =
    isOnline === false ? "OFFLINE" : isAvailable === false ? "BUSY" : "IDLE";

  return {
    id: "driver-1",
    userId: "user-1",
    licenseNumber: "LIC-123",
    isOnline,
    isAvailable,
    status: derivedStatus,
    cityId: "city-1",
    rating: new Prisma.Decimal("4.80"),
    totalRides: 10,
    currentLatitude: null,
    currentLongitude: null,
    lastLocationUpdate: null,
    user: userRow(),
    vehicle: vehicleRow(),
    ...overrides,
  };
}

function nearbyDriverRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "driver-1",
    currentLatitude: new Prisma.Decimal("30.00100000"),
    currentLongitude: new Prisma.Decimal("31.00100000"),
    lastLocationUpdate: now,
    ...overrides,
  };
}

function rideRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "ride-1",
    riderId: "rider-1",
    driverId: "driver-1",
    status: "ACCEPTED",
    paymentMethod: "CASH",
    currency: "EGP",
    pickupLatitude: new Prisma.Decimal("30.00000000"),
    pickupLongitude: new Prisma.Decimal("31.00000000"),
    pickupAddress: "Pickup",
    dropoffLatitude: new Prisma.Decimal("30.05000000"),
    dropoffLongitude: new Prisma.Decimal("31.05000000"),
    dropoffAddress: "Dropoff",
    routeGeometry: null,
    estimatedDistance: new Prisma.Decimal("8.40"),
    estimatedDuration: 22,
    estimatedFare: new Prisma.Decimal("96.00"),
    actualDistance: null,
    actualDuration: null,
    finalFare: null,
    surgeMultiplier: new Prisma.Decimal("1.00"),
    dispatchExhaustedAt: null,
    requestedAt: now,
    acceptedAt: now,
    arrivedAt: now,
    startedAt: null,
    completedAt: null,
    cancelledAt: null,
    cancellationReason: null,
    rating: null,
    feedback: null,
    createdAt: now,
    updatedAt: now,
    rider: userRow({ id: "rider-1", role: "RIDER", fullName: "Rider One" }),
    driver: driverRow(),
    payments: [],
    ...overrides,
  };
}

function paymentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "payment-1",
    rideId: "ride-1",
    riderId: "rider-1",
    driverId: "driver-1",
    amount: new Prisma.Decimal("96.00"),
    currency: "EGP",
    commission: new Prisma.Decimal("19.20"),
    driverEarnings: new Prisma.Decimal("76.80"),
    method: "CASH",
    status: "PENDING",
    stripePaymentIntentId: null,
    failureReason: null,
    processedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function offerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "offer-1",
    rideId: "ride-1",
    driverId: "driver-1",
    fareAtOffer: new Prisma.Decimal("96.00"),
    shownAt: now,
    expiresAt: new Date(now.getTime() + 15_000),
    resolution: null,
    resolvedAt: null,
    ...overrides,
  };
}

function createTxMock() {
  return {
    $executeRaw: jest.fn().mockResolvedValue(1),
    ride: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn(),
    },
    driver: {
      findUnique: jest.fn(),
      updateMany: jest.fn(),
      update: jest.fn(),
    },
    rideOffer: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    payment: {
      create: jest.fn(),
    },
  };
}

function createService() {
  const tx = createTxMock();
  const prisma = {
    $transaction: jest.fn(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    ),
    ride: {
      updateMany: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      count: jest.fn(),
    },
    driver: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    rideOffer: {
      findUnique: jest.fn(),
    },
  };
  const config = {
    get: jest.fn((key: string) => {
      if (key === "COMMISSION_RATE") {
        return "0.20";
      }

      return undefined;
    }),
  };
  const routing = { route: jest.fn() };
  const cities = {
    require: jest.fn().mockResolvedValue({
      id: "city-1",
      slug: "cairo",
      name: "Cairo",
    }),
  };
  const dispatch = {
    dispatchRide: jest.fn().mockResolvedValue(undefined),
    resolveOffer: jest.fn().mockResolvedValue(true),
  };
  const presence = {
    acceptOffer: jest.fn().mockResolvedValue(undefined),
    removeFromGeo: jest.fn().mockResolvedValue(undefined),
    releaseOffer: jest.fn().mockResolvedValue(true),
    setIdle: jest.fn().mockResolvedValue(undefined),
  };
  const realtime = {
    emitRideUpdated: jest.fn(),
    emitOfferClosed: jest.fn(),
    emitRideSearching: jest.fn(),
  };
  const service = new RidesService(
    prisma as never,
    config as never,
    routing as never,
    cities as never,
    dispatch as never,
    presence as never,
    realtime as never,
  );

  return {
    prisma,
    tx,
    service,
    routing,
    cities,
    dispatch,
    presence,
    realtime,
  };
}

type DriverActions = {
  acceptRide(
    userId: string,
    rideId: string,
    expectedFare?: number,
  ): Promise<unknown>;
  openOffer(
    userId: string,
    rideId: string,
  ): Promise<{
    rideId: string;
    fare: string;
    shownAt: string;
    expiresAt: string;
  }>;
  declineOffer(
    userId: string,
    rideId: string,
    reason: "REJECTED" | "EXPIRED",
  ): Promise<void>;
  startRide(userId: string, rideId: string): Promise<unknown>;
  arriveRide(userId: string, rideId: string): Promise<unknown>;
  completeRide(
    userId: string,
    rideId: string,
    input: { actualDistance: string; actualDuration: number },
  ): Promise<{
    ride: { finalFare: string | null; status: string };
    payment: {
      amount: string;
      commission: string;
      driverEarnings: string;
      method: string;
      status: string;
    };
  }>;
  getDriverLocation(
    userId: string,
    rideId: string,
  ): Promise<{
    location: {
      latitude: number;
      longitude: number;
      updatedAt: string;
    } | null;
  }>;
  getNearbyDrivers(
    userId: string,
    rideId: string,
  ): Promise<{
    drivers: Array<{
      driverId: string;
      latitude: number;
      longitude: number;
      updatedAt: string;
    }>;
  }>;
};

function driverActions(service: RidesService): DriverActions {
  return service as unknown as DriverActions;
}

type RideHistoryActions = {
  getRideHistory(
    userId: string,
    query: {
      page: number;
      limit: number;
      status?: string;
      from?: string;
      to?: string;
      sort?: string;
    },
  ): Promise<{
    data: Array<{
      id: string;
      status: string;
      finalFare: string | null;
    }>;
    meta: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
    };
  }>;
};

function rideHistoryActions(service: RidesService): RideHistoryActions {
  return service as unknown as RideHistoryActions;
}

async function expectDomainError(
  promise: Promise<unknown>,
  code: string,
): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    response: expect.objectContaining({ code }),
  });
}

const createRideInput = {
  pickup: {
    latitude: 30,
    longitude: 31,
    address: "Pickup",
  },
  dropoff: {
    latitude: 30.05,
    longitude: 31.05,
    address: "Dropoff",
  },
  paymentMethod: "CASH" as const,
};

describe("RidesService createRide", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("persists the routed geometry and returns it with the ride", async () => {
    const { tx, service, routing } = createService();
    routing.route.mockResolvedValue({
      distanceKm: 8.4,
      durationMin: 22,
      geometry: routeGeometry,
    });
    tx.ride.findFirst.mockResolvedValue(null);
    tx.ride.create.mockResolvedValue(
      rideRow({
        status: "REQUESTED",
        driverId: null,
        driver: null,
        routeGeometry,
      }),
    );

    const result = await service.createRide("rider-1", createRideInput);

    expect(tx.ride.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          routeGeometry,
        }),
      }),
    );
    expect(result.route).toEqual(routeGeometry);
  });

  it("resolves the pickup city and persists it on the ride", async () => {
    const { tx, service, cities } = createService();
    cities.require.mockResolvedValue({
      id: "city-1",
      slug: "cairo",
      name: "Cairo",
    });
    tx.ride.findFirst.mockResolvedValue(null);
    tx.ride.create.mockResolvedValue(
      rideRow({ status: "REQUESTED", driverId: null, driver: null }),
    );

    const result = await service.createRide("rider-1", createRideInput);

    expect(cities.require).toHaveBeenCalledWith(30, 31);
    expect(tx.ride.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ cityId: "city-1" }),
      }),
    );
    expect(result).toMatchObject({ id: "ride-1", status: "REQUESTED" });
  });

  it("rejects a pickup outside the service areas before creating a ride", async () => {
    const { prisma, tx, service, cities, dispatch } = createService();
    cities.require.mockRejectedValue(
      new DomainException(
        422,
        "CITY_NOT_SUPPORTED",
        "This location is outside our service areas",
      ),
    );

    await expect(
      service.createRide("rider-1", createRideInput),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: "CITY_NOT_SUPPORTED",
        statusCode: 422,
      }),
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.ride.create).not.toHaveBeenCalled();
    expect(dispatch.dispatchRide).not.toHaveBeenCalled();
  });

  it("starts dispatch after the create transaction commits", async () => {
    const { prisma, tx, service, dispatch } = createService();
    const order: string[] = [];
    prisma.$transaction.mockImplementation(async (callback) => {
      const result = await callback(tx);
      order.push("commit");
      return result;
    });
    dispatch.dispatchRide.mockImplementation(async () => {
      order.push("dispatch");
    });
    tx.ride.findFirst.mockResolvedValue(null);
    tx.ride.create.mockResolvedValue(
      rideRow({
        id: "ride-9",
        status: "REQUESTED",
        driverId: null,
        driver: null,
      }),
    );

    const result = await service.createRide("rider-1", createRideInput);

    expect(dispatch.dispatchRide).toHaveBeenCalledWith("ride-9");
    expect(order).toEqual(["commit", "dispatch"]);
    expect(result.id).toBe("ride-9");
  });

  it("logs a dispatch failure without failing the ride response", async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    const { tx, service, dispatch } = createService();
    const failure = new Error("redis unavailable");
    dispatch.dispatchRide.mockRejectedValue(failure);
    tx.ride.findFirst.mockResolvedValue(null);
    tx.ride.create.mockResolvedValue(
      rideRow({
        id: "ride-7",
        status: "REQUESTED",
        driverId: null,
        driver: null,
      }),
    );

    const result = await service.createRide("rider-1", createRideInput);
    await Promise.resolve();

    expect(result.id).toBe("ride-7");
    expect(errorSpy).toHaveBeenCalledWith(
      "Initial dispatch failed for ride ride-7",
      failure,
    );
  });
});

describe("RidesService getRideHistory", () => {
  it("returns the rider's terminal rides with pagination metadata", async () => {
    const { prisma, service } = createService();
    const completedRide = rideRow({
      status: "COMPLETED",
      finalFare: new Prisma.Decimal("96.00"),
      completedAt: now,
      payments: [paymentRow({ status: "SUCCEEDED", processedAt: now })],
    });
    prisma.ride.findMany.mockResolvedValue([completedRide]);
    prisma.ride.count.mockResolvedValue(1);

    const result = await rideHistoryActions(service).getRideHistory("rider-1", {
      page: 2,
      limit: 20,
    });

    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      id: "ride-1",
      status: "COMPLETED",
      finalFare: "96.00",
    });
    expect(result.meta).toEqual({
      page: 2,
      limit: 20,
      total: 1,
      totalPages: 1,
    });

    const expectedWhere = {
      riderId: "rider-1",
      status: { in: ["COMPLETED", "CANCELLED"] },
    };
    expect(prisma.ride.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expectedWhere,
        orderBy: { requestedAt: "desc" },
        skip: 20,
        take: 20,
      }),
    );
    expect(prisma.ride.count).toHaveBeenCalledWith({ where: expectedWhere });
  });

  it("applies explicit status, date, and sort filters", async () => {
    const { prisma, service } = createService();
    prisma.ride.findMany.mockResolvedValue([
      rideRow({ status: "CANCELLED", cancelledAt: now }),
    ]);
    prisma.ride.count.mockResolvedValue(1);
    const from = "2026-11-01T00:00:00.000Z";
    const to = "2026-11-30T23:59:59.999Z";

    await rideHistoryActions(service).getRideHistory("rider-1", {
      page: 1,
      limit: 10,
      status: "CANCELLED",
      from,
      to,
      sort: "createdAt:asc",
    });

    expect(prisma.ride.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          riderId: "rider-1",
          status: "CANCELLED",
          requestedAt: {
            gte: new Date(from),
            lte: new Date(to),
          },
        },
        orderBy: { createdAt: "asc" },
        skip: 0,
        take: 10,
      }),
    );
  });

  it("computes total pages from the filtered count", async () => {
    const { prisma, service } = createService();
    prisma.ride.findMany.mockResolvedValue([]);
    prisma.ride.count.mockResolvedValue(21);

    const result = await rideHistoryActions(service).getRideHistory("rider-1", {
      page: 3,
      limit: 10,
    });

    expect(result.data).toEqual([]);
    expect(result.meta).toEqual({
      page: 3,
      limit: 10,
      total: 21,
      totalPages: 3,
    });
  });
});

describe("acceptRideSchema", () => {
  it("requires an expected fare", () => {
    const missing = acceptRideSchema.safeParse({});

    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(missing.error.issues[0]?.path).toEqual(["expectedFare"]);
    }
    expect(acceptRideSchema.safeParse({ expectedFare: 96 }).success).toBe(true);
  });

  it("rejects a non-positive expected fare", () => {
    expect(acceptRideSchema.safeParse({ expectedFare: 0 }).success).toBe(false);
    expect(acceptRideSchema.safeParse({ expectedFare: -1 }).success).toBe(false);
  });
});

describe("RidesService driver actions", () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("acceptRide", () => {
    beforeEach(() => {
      jest.useFakeTimers().setSystemTime(now);
    });

    function primeAccept(
      tx: ReturnType<typeof createTxMock>,
      counts: { driver?: number; ride?: number; offer?: number } = {},
    ) {
      tx.ride.findUnique.mockResolvedValue(
        rideRow({
          status: "REQUESTED",
          driverId: null,
          acceptedAt: null,
          driver: null,
        }),
      );
      tx.rideOffer.findUnique.mockResolvedValue(offerRow());
      tx.driver.updateMany.mockResolvedValue({ count: counts.driver ?? 1 });
      tx.ride.updateMany.mockResolvedValue({ count: counts.ride ?? 1 });
      tx.rideOffer.updateMany.mockResolvedValue({ count: counts.offer ?? 1 });
      tx.ride.findUniqueOrThrow.mockResolvedValue(rideRow());
    }

    function uniqueConstraintError(meta: Record<string, unknown>) {
      return new Prisma.PrismaClientKnownRequestError(
        "Unique constraint failed",
        {
          code: "P2002",
          clientVersion: "test",
          meta,
        },
      );
    }

    it("reserves the driver, ride, and offer, then clears presence after commit", async () => {
      jest.useFakeTimers().setSystemTime(now);
      const { prisma, tx, service, presence, realtime } = createService();
      const order: string[] = [];
      prisma.$transaction.mockImplementation(async (callback) => {
        const result = await callback(tx);
        order.push("commit");
        return result;
      });
      presence.acceptOffer.mockImplementation(async () => {
        order.push("presence");
      });
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      primeAccept(tx);

      const result = await driverActions(service).acceptRide(
        "user-1",
        "ride-1",
        96,
      );

      expect(prisma.driver.findUnique).toHaveBeenCalledWith({
        where: { userId: "user-1" },
        select: {
          id: true,
          status: true,
          cityId: true,
          vehicle: { select: { approvalStatus: true } },
        },
      });
      expect(tx.driver.updateMany).toHaveBeenCalledWith({
        where: { id: "driver-1", status: "IDLE" },
        data: { status: "BUSY", isOnline: true, isAvailable: false },
      });
      expect(tx.ride.updateMany).toHaveBeenCalledWith({
        where: { id: "ride-1", status: "REQUESTED", driverId: null },
        data: {
          driverId: "driver-1",
          status: "ACCEPTED",
          acceptedAt: now,
          dispatchExhaustedAt: null,
        },
      });
      expect(tx.rideOffer.updateMany).toHaveBeenCalledWith({
        where: { id: "offer-1", resolution: null },
        data: { resolution: "ACCEPTED", resolvedAt: now },
      });
      expect(order).toEqual(["commit", "presence"]);
      expect(presence.acceptOffer).toHaveBeenCalledWith("driver-1", "ride-1");
      expect(presence.removeFromGeo).toHaveBeenCalledWith(
        "city-1",
        "driver-1",
      );
      expect(realtime.emitRideUpdated).toHaveBeenCalledWith(
        "rider-1",
        "driver-1",
        { rideId: "ride-1", status: "ACCEPTED" },
      );
      expect(result).toMatchObject({
        id: "ride-1",
        status: "ACCEPTED",
        driverId: "driver-1",
        acceptedAt: now.toISOString(),
      });
    });

    it("rejects an unknown driver profile before opening a transaction", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(null);

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "DRIVER_PROFILE_NOT_FOUND",
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("rejects a busy driver before opening a transaction", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ status: "BUSY", isOnline: true, isAvailable: false }),
      );

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "DRIVER_NOT_AVAILABLE",
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("rejects a driver with an unapproved vehicle before opening a transaction", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ vehicle: vehicleRow({ approvalStatus: "PENDING" }) }),
      );

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "DRIVER_NOT_AVAILABLE",
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("rejects an unknown ride without touching the driver or presence", async () => {
      const { prisma, tx, service, presence, realtime } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(null);

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "RIDE_NOT_FOUND",
      );
      expect(tx.driver.updateMany).not.toHaveBeenCalled();
      expect(presence.acceptOffer).not.toHaveBeenCalled();
      expect(realtime.emitRideUpdated).not.toHaveBeenCalled();
    });

    it("rejects a ride that is no longer requested", async () => {
      const { prisma, tx, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "ACCEPTED", driverId: "driver-2" }),
      );

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "RIDE_NOT_AVAILABLE",
      );
      expect(tx.driver.updateMany).not.toHaveBeenCalled();
    });

    it("rejects a requested ride already assigned to another driver", async () => {
      const { prisma, tx, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "REQUESTED", driverId: "driver-2" }),
      );

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "RIDE_NOT_AVAILABLE",
      );
      expect(tx.driver.updateMany).not.toHaveBeenCalled();
    });

    it("rejects an accept without an offer", async () => {
      const { prisma, tx, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
      );
      tx.rideOffer.findUnique.mockResolvedValue(null);

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "RIDE_OFFER_NOT_FOUND",
      );
      expect(tx.driver.updateMany).not.toHaveBeenCalled();
    });

    it("rejects an already resolved offer", async () => {
      const { prisma, tx, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
      );
      tx.rideOffer.findUnique.mockResolvedValue(
        offerRow({ resolution: "REJECTED" }),
      );

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "RIDE_OFFER_UNAVAILABLE",
      );
      expect(tx.driver.updateMany).not.toHaveBeenCalled();
    });

    it("rejects an accept after the offer deadline", async () => {
      const { prisma, tx, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
      );
      tx.rideOffer.findUnique.mockResolvedValue(
        offerRow({ expiresAt: new Date(now.getTime() - 1_000) }),
      );

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "RIDE_OFFER_EXPIRED",
      );
      expect(tx.driver.updateMany).not.toHaveBeenCalled();
    });

    it("rejects an accept when the caller omits the displayed fare", async () => {
      const { prisma, tx, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
      );
      tx.rideOffer.findUnique.mockResolvedValue(offerRow());

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", undefined),
        "RIDE_OFFER_CHANGED",
      );
      expect(tx.driver.updateMany).not.toHaveBeenCalled();
    });

    it("rejects an accept when the fare changed", async () => {
      const { prisma, tx, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
      );
      tx.rideOffer.findUnique.mockResolvedValue(offerRow());

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 90),
        "RIDE_OFFER_CHANGED",
      );
      expect(tx.driver.updateMany).not.toHaveBeenCalled();
    });

    it("rejects a concurrent accept when the driver can no longer be reserved", async () => {
      const { prisma, tx, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      primeAccept(tx, { driver: 0 });

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "DRIVER_NOT_AVAILABLE",
      );
      expect(tx.ride.updateMany).not.toHaveBeenCalled();
    });

    it("rejects a lost ride race without resolving the offer or clearing presence", async () => {
      const { prisma, tx, service, presence, realtime } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      primeAccept(tx, { ride: 0 });

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "RIDE_NOT_AVAILABLE",
      );
      expect(tx.rideOffer.updateMany).not.toHaveBeenCalled();
      expect(tx.ride.findUniqueOrThrow).not.toHaveBeenCalled();
      expect(presence.acceptOffer).not.toHaveBeenCalled();
      expect(realtime.emitRideUpdated).not.toHaveBeenCalled();
    });

    it("rejects a lost offer race without clearing presence", async () => {
      const { prisma, tx, service, presence, realtime } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      primeAccept(tx, { offer: 0 });

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "RIDE_OFFER_UNAVAILABLE",
      );
      expect(tx.ride.findUniqueOrThrow).not.toHaveBeenCalled();
      expect(presence.acceptOffer).not.toHaveBeenCalled();
      expect(realtime.emitRideUpdated).not.toHaveBeenCalled();
    });

    it("logs a post-commit presence failure without rejecting the accepted ride", async () => {
      const errorSpy = jest
        .spyOn(Logger.prototype, "error")
        .mockImplementation(() => undefined);
      const { prisma, tx, service, presence, realtime } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      primeAccept(tx);
      const failure = new Error("redis unavailable");
      presence.acceptOffer.mockRejectedValue(failure);

      const result = await driverActions(service).acceptRide(
        "user-1",
        "ride-1",
        96,
      );

      expect(result).toMatchObject({
        id: "ride-1",
        status: "ACCEPTED",
        driverId: "driver-1",
      });
      expect(errorSpy).toHaveBeenCalledWith(
        "Presence cleanup failed after accepting ride ride-1 for driver driver-1",
        failure,
      );
      expect(realtime.emitRideUpdated).toHaveBeenCalledWith(
        "rider-1",
        "driver-1",
        { rideId: "ride-1", status: "ACCEPTED" },
      );
    });

    it("maps a unique driver index conflict to DRIVER_NOT_AVAILABLE", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.$transaction.mockRejectedValue(
        uniqueConstraintError({ target: ["driverId"] }),
      );

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "DRIVER_NOT_AVAILABLE",
      );
    });

    it("maps the active ride driver index conflict to DRIVER_NOT_AVAILABLE", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.$transaction.mockRejectedValue(
        uniqueConstraintError({ constraint: "Ride_one_active_per_driver" }),
      );

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "DRIVER_NOT_AVAILABLE",
      );
    });

    it("maps the active offer ride index conflict to RIDE_NOT_AVAILABLE", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.$transaction.mockRejectedValue(
        uniqueConstraintError({ constraint: "RideOffer_one_active_per_ride" }),
      );

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "RIDE_NOT_AVAILABLE",
      );
    });

    it("maps a unique ride target conflict to RIDE_NOT_AVAILABLE", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.$transaction.mockRejectedValue(
        uniqueConstraintError({ target: ["rideId"] }),
      );

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
        "RIDE_NOT_AVAILABLE",
      );
    });

    it("rethrows unrelated P2002 conflicts unchanged", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      const failure = uniqueConstraintError({ target: ["email"] });
      prisma.$transaction.mockRejectedValue(failure);

      await expect(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
      ).rejects.toBe(failure);
    });

    it("rethrows non-P2002 transaction failures unchanged", async () => {
      const { prisma, service, presence, realtime } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      const failure = new Error("database unavailable");
      prisma.$transaction.mockRejectedValue(failure);

      await expect(
        driverActions(service).acceptRide("user-1", "ride-1", 96),
      ).rejects.toBe(failure);
      expect(presence.acceptOffer).not.toHaveBeenCalled();
      expect(realtime.emitRideUpdated).not.toHaveBeenCalled();
    });
  });

  describe("ride offers", () => {
    it("records a 15-second offer for an eligible driver", async () => {
      jest.useFakeTimers().setSystemTime(now);
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
      );
      tx.rideOffer.findUnique.mockResolvedValue(null);
      tx.rideOffer.create.mockResolvedValue(offerRow());

      const result = await driverActions(service).openOffer("user-1", "ride-1");

      expect(result).toMatchObject({ rideId: "ride-1", fare: "96.00" });
      expect(tx.rideOffer.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          rideId: "ride-1",
          driverId: "driver-1",
          expiresAt: new Date(now.getTime() + 15_000),
        }),
      });
    });

    it("returns the existing deadline for an active same-fare offer", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
      );
      const existing = offerRow();
      tx.rideOffer.findUnique.mockResolvedValue(existing);

      const result = await driverActions(service).openOffer("user-1", "ride-1");

      expect(result.expiresAt).toBe(existing.expiresAt.toISOString());
      expect(tx.rideOffer.create).not.toHaveBeenCalled();
      expect(tx.rideOffer.update).not.toHaveBeenCalled();
    });

    it("reopens the offer when the fare changed", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({
          status: "REQUESTED",
          driverId: null,
          acceptedAt: null,
          estimatedFare: new Prisma.Decimal("120.00"),
        }),
      );
      tx.rideOffer.findUnique.mockResolvedValue(offerRow());
      tx.rideOffer.update.mockResolvedValue(
        offerRow({ fareAtOffer: new Prisma.Decimal("120.00") }),
      );

      const result = await driverActions(service).openOffer("user-1", "ride-1");

      expect(result.fare).toBe("120.00");
      expect(tx.rideOffer.update).toHaveBeenCalledWith({
        where: { id: "offer-1" },
        data: expect.objectContaining({
          fareAtOffer: expect.anything(),
          resolution: null,
          resolvedAt: null,
        }),
      });
    });

    it("rejects an offer for an accepted ride", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(rideRow({ status: "ACCEPTED" }));

      await expectDomainError(
        driverActions(service).openOffer("user-1", "ride-1"),
        "RIDE_NOT_AVAILABLE",
      );
      expect(tx.rideOffer.findUnique).not.toHaveBeenCalled();
    });

    it("declineOffer marks a rejected offer, releases the claim, and starts the next dispatch", async () => {
      const { prisma, service, dispatch } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.rideOffer.findUnique.mockResolvedValue(
        offerRow({ resolution: null }),
      );

      await driverActions(service).declineOffer("user-1", "ride-1", "REJECTED");

      expect(prisma.driver.findUnique).toHaveBeenCalledWith({
        where: { userId: "user-1" },
        select: {
          id: true,
          isOnline: true,
          cityId: true,
          currentLatitude: true,
          currentLongitude: true,
        },
      });
      expect(prisma.rideOffer.findUnique).toHaveBeenCalledWith({
        where: {
          rideId_driverId: { rideId: "ride-1", driverId: "driver-1" },
        },
        select: { id: true, resolution: true },
      });
      expect(dispatch.resolveOffer).toHaveBeenCalledTimes(1);
      expect(dispatch.resolveOffer).toHaveBeenCalledWith("offer-1", "REJECTED");
      expect(dispatch.dispatchRide).toHaveBeenCalledTimes(1);
      expect(dispatch.dispatchRide).toHaveBeenCalledWith("ride-1");
    });

    it("declineOffer is a no-op when the offer was already resolved", async () => {
      const { prisma, service, dispatch } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.rideOffer.findUnique.mockResolvedValue(
        offerRow({ resolution: "REJECTED" }),
      );
      dispatch.resolveOffer.mockResolvedValue(false);

      await expect(
        driverActions(service).declineOffer("user-1", "ride-1", "REJECTED"),
      ).resolves.toBeUndefined();

      expect(dispatch.resolveOffer).toHaveBeenCalledWith("offer-1", "REJECTED");
      expect(dispatch.dispatchRide).not.toHaveBeenCalled();
    });

    it("declineOffer returns RIDE_OFFER_NOT_FOUND for an unknown offer", async () => {
      const { prisma, service, dispatch } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.rideOffer.findUnique.mockResolvedValue(null);

      await expectDomainError(
        driverActions(service).declineOffer("user-1", "ride-1", "REJECTED"),
        "RIDE_OFFER_NOT_FOUND",
      );
      expect(dispatch.resolveOffer).not.toHaveBeenCalled();
      expect(dispatch.dispatchRide).not.toHaveBeenCalled();
    });

    it("declineOffer passes EXPIRED through and starts the next dispatch", async () => {
      const { prisma, service, dispatch } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.rideOffer.findUnique.mockResolvedValue(offerRow());

      await driverActions(service).declineOffer("user-1", "ride-1", "EXPIRED");

      expect(dispatch.resolveOffer).toHaveBeenCalledWith("offer-1", "EXPIRED");
      expect(dispatch.dispatchRide).toHaveBeenCalledWith("ride-1");
    });

    it("declineOffer returns DRIVER_PROFILE_NOT_FOUND when the caller has no driver profile", async () => {
      const { prisma, service, dispatch } = createService();
      prisma.driver.findUnique.mockResolvedValue(null);

      await expectDomainError(
        driverActions(service).declineOffer("user-1", "ride-1", "REJECTED"),
        "DRIVER_PROFILE_NOT_FOUND",
      );
      expect(prisma.rideOffer.findUnique).not.toHaveBeenCalled();
      expect(dispatch.resolveOffer).not.toHaveBeenCalled();
      expect(dispatch.dispatchRide).not.toHaveBeenCalled();
    });

    it("declineOffer lets an offline driver decline an offer", async () => {
      const { prisma, service, dispatch } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ isOnline: false, isAvailable: false }),
      );
      prisma.rideOffer.findUnique.mockResolvedValue(offerRow());

      await driverActions(service).declineOffer("user-1", "ride-1", "EXPIRED");

      expect(dispatch.resolveOffer).toHaveBeenCalledWith("offer-1", "EXPIRED");
      expect(dispatch.dispatchRide).toHaveBeenCalledWith("ride-1");
    });

    it("declineOffer logs a dispatch failure without rejecting the decline", async () => {
      const errorSpy = jest
        .spyOn(Logger.prototype, "error")
        .mockImplementation(() => undefined);
      const { prisma, service, dispatch } = createService();
      const failure = new Error("redis unavailable");
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.rideOffer.findUnique.mockResolvedValue(offerRow());
      dispatch.dispatchRide.mockRejectedValue(failure);

      await expect(
        driverActions(service).declineOffer("user-1", "ride-1", "REJECTED"),
      ).resolves.toBeUndefined();
      await new Promise((resolve) => setImmediate(resolve));

      expect(errorSpy).toHaveBeenCalledWith(
        "Dispatch after decline failed for ride ride-1",
        failure,
      );
    });
  });

  describe("arriveRide", () => {
    it("marks an accepted ride as arrived", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "ACCEPTED", arrivedAt: null }),
      );
      tx.ride.updateMany.mockResolvedValue({ count: 1 });
      tx.ride.findUniqueOrThrow.mockResolvedValue(rideRow({ arrivedAt: now }));

      const result = await driverActions(service).arriveRide(
        "user-1",
        "ride-1",
      );

      expect(result).toMatchObject({ arrivedAt: now.toISOString() });
      expect(tx.ride.updateMany).toHaveBeenCalledWith({
        where: {
          id: "ride-1",
          driverId: "driver-1",
          status: "ACCEPTED",
          arrivedAt: null,
        },
        data: { arrivedAt: expect.any(Date) },
      });
    });

    it("is idempotent when already arrived", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "ACCEPTED", arrivedAt: now }),
      );
      tx.ride.findUniqueOrThrow.mockResolvedValue(rideRow({ arrivedAt: now }));

      await driverActions(service).arriveRide("user-1", "ride-1");

      expect(tx.ride.updateMany).not.toHaveBeenCalled();
    });

    it("rejects arrival for a ride assigned to another driver", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({
          status: "ACCEPTED",
          driverId: "driver-2",
          arrivedAt: null,
        }),
      );

      await expectDomainError(
        driverActions(service).arriveRide("user-1", "ride-1"),
        "INVALID_RIDE_STATUS",
      );
      expect(tx.ride.updateMany).not.toHaveBeenCalled();
    });
  });

  describe("startRide", () => {
    it("starts an accepted ride assigned to the caller", async () => {
      const { tx, service } = createService();
      const startedRide = rideRow({
        status: "IN_PROGRESS",
        startedAt: now,
      });
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(rideRow());
      tx.ride.updateMany.mockResolvedValue({ count: 1 });
      tx.ride.findUniqueOrThrow.mockResolvedValue(startedRide);

      const result = await driverActions(service).startRide("user-1", "ride-1");

      expect(result).toMatchObject({
        id: "ride-1",
        status: "IN_PROGRESS",
        startedAt: now.toISOString(),
      });
      expect(tx.ride.updateMany).toHaveBeenCalledWith({
        where: {
          id: "ride-1",
          driverId: "driver-1",
          status: "ACCEPTED",
          arrivedAt: { not: null },
        },
        data: expect.objectContaining({
          status: "IN_PROGRESS",
          startedAt: expect.any(Date),
        }),
      });
    });

    it("requires arrival before starting", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "ACCEPTED", arrivedAt: null }),
      );

      await expectDomainError(
        driverActions(service).startRide("user-1", "ride-1"),
        "ARRIVAL_REQUIRED",
      );
      expect(tx.ride.updateMany).not.toHaveBeenCalled();
    });

    it("rejects a ride that has not been accepted", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
      );

      await expectDomainError(
        driverActions(service).startRide("user-1", "ride-1"),
        "INVALID_RIDE_STATUS",
      );
      expect(tx.ride.updateMany).not.toHaveBeenCalled();
    });

    it("rejects a ride assigned to another driver", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(rideRow({ driverId: "driver-2" }));

      await expectDomainError(
        driverActions(service).startRide("user-1", "ride-1"),
        "INVALID_RIDE_STATUS",
      );
      expect(tx.ride.updateMany).not.toHaveBeenCalled();
    });

    it("returns not found for an unknown ride", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(null);

      await expectDomainError(
        driverActions(service).startRide("user-1", "missing"),
        "RIDE_NOT_FOUND",
      );
    });
  });

  describe("completeRide", () => {
    it("completes the trip, settles a cash payment, and restores availability", async () => {
      const { tx, service } = createService();
      const inProgressRide = rideRow({
        status: "IN_PROGRESS",
        startedAt: now,
      });
      const payment = paymentRow({ status: "SUCCEEDED", processedAt: now });
      const completedRide = rideRow({
        status: "COMPLETED",
        actualDistance: new Prisma.Decimal("8.40"),
        actualDuration: 22,
        finalFare: new Prisma.Decimal("96.00"),
        completedAt: now,
        payments: [payment],
      });
      tx.driver.findUnique.mockResolvedValue(driverRow({ isAvailable: false }));
      tx.ride.findUnique.mockResolvedValue(inProgressRide);
      tx.ride.updateMany.mockResolvedValue({ count: 1 });
      tx.payment.create.mockResolvedValue(payment);
      tx.driver.update.mockResolvedValue(
        driverRow({ totalRides: 11, isAvailable: true }),
      );
      tx.ride.findUniqueOrThrow.mockResolvedValue(completedRide);

      const result = await driverActions(service).completeRide(
        "user-1",
        "ride-1",
        { actualDistance: "8.40", actualDuration: 22 },
      );

      expect(result.ride).toMatchObject({
        status: "COMPLETED",
        finalFare: "96.00",
      });
      expect(result.payment).toMatchObject({
        amount: "96.00",
        commission: "19.20",
        driverEarnings: "76.80",
        method: "CASH",
        status: "SUCCEEDED",
      });
      expect(tx.ride.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: "ride-1",
            driverId: "driver-1",
            status: "IN_PROGRESS",
          },
          data: expect.objectContaining({
            status: "COMPLETED",
            actualDuration: 22,
            finalFare: expect.anything(),
            completedAt: expect.any(Date),
          }),
        }),
      );
      expect(tx.payment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            rideId: "ride-1",
            riderId: "rider-1",
            driverId: "driver-1",
            method: "CASH",
            status: "SUCCEEDED",
            processedAt: expect.any(Date),
          }),
        }),
      );
      expect(tx.driver.update).toHaveBeenCalledWith({
        where: { id: "driver-1" },
        data: {
          totalRides: { increment: 1 },
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
        },
      });
    });

    it("keeps a stripe payment pending until card processing completes", async () => {
      const { tx, service } = createService();
      const payment = paymentRow({
        method: "STRIPE",
        status: "PENDING",
        processedAt: null,
      });
      tx.driver.findUnique.mockResolvedValue(driverRow({ isAvailable: false }));
      tx.ride.findUnique.mockResolvedValue(
        rideRow({
          status: "IN_PROGRESS",
          paymentMethod: "STRIPE",
          startedAt: now,
        }),
      );
      tx.ride.updateMany.mockResolvedValue({ count: 1 });
      tx.payment.create.mockResolvedValue(payment);
      tx.driver.update.mockResolvedValue(
        driverRow({ totalRides: 11, isAvailable: true }),
      );
      tx.ride.findUniqueOrThrow.mockResolvedValue(
        rideRow({
          status: "COMPLETED",
          finalFare: new Prisma.Decimal("96.00"),
          completedAt: now,
          payments: [payment],
        }),
      );

      const result = await driverActions(service).completeRide(
        "user-1",
        "ride-1",
        { actualDistance: "8.40", actualDuration: 22 },
      );

      expect(result.payment).toMatchObject({
        method: "STRIPE",
        status: "PENDING",
      });
      expect(tx.payment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            method: "STRIPE",
            status: "PENDING",
            processedAt: null,
          }),
        }),
      );
    });

    it("restores availability to offline rather than online", async () => {
      const { tx, service } = createService();
      const payment = paymentRow();
      tx.driver.findUnique.mockResolvedValue(
        driverRow({ isOnline: false, isAvailable: false }),
      );
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "IN_PROGRESS", startedAt: now }),
      );
      tx.ride.updateMany.mockResolvedValue({ count: 1 });
      tx.payment.create.mockResolvedValue(payment);
      tx.driver.update.mockResolvedValue(
        driverRow({ isOnline: false, totalRides: 11 }),
      );
      tx.ride.findUniqueOrThrow.mockResolvedValue(
        rideRow({ status: "COMPLETED", payments: [payment] }),
      );

      await driverActions(service).completeRide("user-1", "ride-1", {
        actualDistance: "8.40",
        actualDuration: 22,
      });

      expect(tx.driver.update).toHaveBeenCalledWith({
        where: { id: "driver-1" },
        data: {
          totalRides: { increment: 1 },
          status: "OFFLINE",
          isOnline: false,
          isAvailable: false,
        },
      });
    });

    it("rejects a ride that is not in progress", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(rideRow());

      await expectDomainError(
        driverActions(service).completeRide("user-1", "ride-1", {
          actualDistance: "8.40",
          actualDuration: 22,
        }),
        "INVALID_RIDE_STATUS",
      );
      expect(tx.ride.updateMany).not.toHaveBeenCalled();
      expect(tx.payment.create).not.toHaveBeenCalled();
    });

    it("rejects a ride assigned to another driver", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "IN_PROGRESS", driverId: "driver-2" }),
      );

      await expectDomainError(
        driverActions(service).completeRide("user-1", "ride-1", {
          actualDistance: "8.40",
          actualDuration: 22,
        }),
        "INVALID_RIDE_STATUS",
      );
      expect(tx.payment.create).not.toHaveBeenCalled();
    });

    it("returns not found for an unknown ride", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(null);

      await expectDomainError(
        driverActions(service).completeRide("user-1", "missing", {
          actualDistance: "8.40",
          actualDuration: 22,
        }),
        "RIDE_NOT_FOUND",
      );
    });

    it("re-adds an online driver to GEO and emits the completion", async () => {
      const { tx, service, presence, realtime } = createService();
      const payment = paymentRow({ status: "SUCCEEDED", processedAt: now });
      tx.driver.findUnique.mockResolvedValue(
        driverRow({
          isAvailable: false,
          currentLatitude: new Prisma.Decimal("30.01000000"),
          currentLongitude: new Prisma.Decimal("31.01000000"),
        }),
      );
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "IN_PROGRESS", startedAt: now }),
      );
      tx.ride.updateMany.mockResolvedValue({ count: 1 });
      tx.payment.create.mockResolvedValue(payment);
      tx.driver.update.mockResolvedValue(
        driverRow({ totalRides: 11, isAvailable: true }),
      );
      tx.ride.findUniqueOrThrow.mockResolvedValue(
        rideRow({
          status: "COMPLETED",
          finalFare: new Prisma.Decimal("96.00"),
          completedAt: now,
          payments: [payment],
        }),
      );

      const result = await driverActions(service).completeRide(
        "user-1",
        "ride-1",
        { actualDistance: "8.40", actualDuration: 22 },
      );

      expect(tx.driver.update).toHaveBeenCalledWith({
        where: { id: "driver-1" },
        data: {
          totalRides: { increment: 1 },
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
        },
      });
      expect(presence.setIdle).toHaveBeenCalledWith(
        "driver-1",
        "city-1",
        30.01,
        31.01,
      );
      expect(realtime.emitRideUpdated).toHaveBeenCalledWith(
        "rider-1",
        "driver-1",
        { rideId: "ride-1", status: "COMPLETED" },
      );
      expect(result.ride).toMatchObject({ status: "COMPLETED" });
    });

    it("marks an offline driver OFFLINE and skips the GEO re-add", async () => {
      const { tx, service, presence } = createService();
      tx.driver.findUnique.mockResolvedValue(
        driverRow({
          isOnline: false,
          isAvailable: false,
          currentLatitude: new Prisma.Decimal("30.01000000"),
          currentLongitude: new Prisma.Decimal("31.01000000"),
        }),
      );
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "IN_PROGRESS", startedAt: now }),
      );
      tx.ride.updateMany.mockResolvedValue({ count: 1 });
      tx.payment.create.mockResolvedValue(paymentRow());
      tx.driver.update.mockResolvedValue(
        driverRow({ isOnline: false, totalRides: 11 }),
      );
      tx.ride.findUniqueOrThrow.mockResolvedValue(
        rideRow({ status: "COMPLETED", payments: [paymentRow()] }),
      );

      await driverActions(service).completeRide("user-1", "ride-1", {
        actualDistance: "8.40",
        actualDuration: 22,
      });

      expect(tx.driver.update).toHaveBeenCalledWith({
        where: { id: "driver-1" },
        data: {
          totalRides: { increment: 1 },
          status: "OFFLINE",
          isOnline: false,
          isAvailable: false,
        },
      });
      expect(presence.setIdle).not.toHaveBeenCalled();
    });

    it("logs a GEO failure without rejecting the completion", async () => {
      const errorSpy = jest
        .spyOn(Logger.prototype, "error")
        .mockImplementation(() => undefined);
      const { tx, service, presence, realtime } = createService();
      const failure = new Error("redis unavailable");
      tx.driver.findUnique.mockResolvedValue(
        driverRow({
          isAvailable: false,
          currentLatitude: new Prisma.Decimal("30.01000000"),
          currentLongitude: new Prisma.Decimal("31.01000000"),
        }),
      );
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "IN_PROGRESS", startedAt: now }),
      );
      tx.ride.updateMany.mockResolvedValue({ count: 1 });
      tx.payment.create.mockResolvedValue(paymentRow());
      tx.driver.update.mockResolvedValue(
        driverRow({ totalRides: 11, isAvailable: true }),
      );
      tx.ride.findUniqueOrThrow.mockResolvedValue(
        rideRow({ status: "COMPLETED", payments: [paymentRow()] }),
      );
      presence.setIdle.mockRejectedValue(failure);

      const result = await driverActions(service).completeRide(
        "user-1",
        "ride-1",
        { actualDistance: "8.40", actualDuration: 22 },
      );

      expect(result.ride).toMatchObject({ status: "COMPLETED" });
      expect(errorSpy).toHaveBeenCalledWith(
        "Presence cleanup failed after completing ride ride-1 for driver driver-1",
        failure,
      );
      expect(realtime.emitRideUpdated).toHaveBeenCalledWith(
        "rider-1",
        "driver-1",
        { rideId: "ride-1", status: "COMPLETED" },
      );
    });
  });

  describe("getActiveRide", () => {
    it("returns a just-completed ride during the rider visibility window", async () => {
      const { prisma, service } = createService();
      const completedAt = new Date(Date.now() - 5_000);
      prisma.ride.findFirst.mockResolvedValue(
        rideRow({
          status: "COMPLETED",
          completedAt,
          finalFare: new Prisma.Decimal("96.00"),
          payments: [paymentRow()],
        }),
      );

      const result = await service.getActiveRide({
        id: "rider-1",
        email: "rider@example.com",
        role: "RIDER" as const,
      });

      expect(result.ride).toMatchObject({
        id: "ride-1",
        status: "COMPLETED",
        finalFare: "96.00",
      });
      expect(result.dispatchState).toBeNull();
      expect(prisma.ride.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            riderId: "rider-1",
            OR: expect.arrayContaining([
              expect.objectContaining({
                status: "COMPLETED",
                completedAt: expect.objectContaining({ gte: expect.any(Date) }),
              }),
            ]),
          }),
        }),
      );
    });

    it("returns SEARCHING for a fresh requested ride", async () => {
      const { prisma, service } = createService();
      prisma.ride.findFirst.mockResolvedValue(
        rideRow({ status: "REQUESTED", driverId: null, driver: null }),
      );

      const result = await service.getActiveRide({
        id: "rider-1",
        email: "rider@example.com",
        role: "RIDER" as const,
      });

      expect(result.dispatchState).toBe("SEARCHING");
      expect(result.ride).toMatchObject({ id: "ride-1", status: "REQUESTED" });
    });

    it("returns NO_DRIVERS when dispatch is exhausted", async () => {
      const { prisma, service } = createService();
      prisma.ride.findFirst.mockResolvedValue(
        rideRow({
          status: "REQUESTED",
          driverId: null,
          driver: null,
          dispatchExhaustedAt: new Date(now.getTime() - 5_000),
        }),
      );

      const result = await service.getActiveRide({
        id: "rider-1",
        email: "rider@example.com",
        role: "RIDER" as const,
      });

      expect(result.dispatchState).toBe("NO_DRIVERS");
      expect(result.ride).toMatchObject({ id: "ride-1", status: "REQUESTED" });
    });

    it("returns no ride or state for a driver without a profile", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(null);

      const result = await service.getActiveRide({
        id: "user-1",
        email: "driver@example.com",
        role: "DRIVER" as const,
      });

      expect(result).toEqual({ ride: null, dispatchState: null });
    });
  });

  describe("getDriverLocation", () => {
    it("returns the assigned driver's last location to the rider", async () => {
      const { prisma, service } = createService();
      prisma.ride.findFirst.mockResolvedValue({
        driver: {
          currentLatitude: new Prisma.Decimal("30.01100000"),
          currentLongitude: new Prisma.Decimal("31.02200000"),
          lastLocationUpdate: now,
        },
      });

      const result = await driverActions(service).getDriverLocation(
        "rider-1",
        "ride-1",
      );

      expect(result).toEqual({
        location: {
          latitude: 30.011,
          longitude: 31.022,
          updatedAt: now.toISOString(),
        },
      });
      expect(prisma.ride.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: "ride-1",
            riderId: "rider-1",
            status: { in: ["ACCEPTED", "IN_PROGRESS"] },
          },
        }),
      );
    });

    it("returns null before the driver has shared a location", async () => {
      const { prisma, service } = createService();
      prisma.ride.findFirst.mockResolvedValue({
        driver: {
          currentLatitude: null,
          currentLongitude: null,
          lastLocationUpdate: null,
        },
      });

      await expect(
        driverActions(service).getDriverLocation("rider-1", "ride-1"),
      ).resolves.toEqual({ location: null });
    });

    it("returns not found for a non-participant or inactive ride", async () => {
      const { prisma, service } = createService();
      prisma.ride.findFirst.mockResolvedValue(null);

      await expectDomainError(
        driverActions(service).getDriverLocation("rider-2", "ride-1"),
        "RIDE_NOT_FOUND",
      );
    });
  });

  describe("getNearbyDrivers", () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    it("returns online available drivers within 3 km, nearest first", async () => {
      jest.useFakeTimers().setSystemTime(now);
      const { prisma, service } = createService();
      prisma.ride.findFirst.mockResolvedValue({
        pickupLatitude: new Prisma.Decimal("30.00000000"),
        pickupLongitude: new Prisma.Decimal("31.00000000"),
      });
      prisma.driver.findMany.mockResolvedValue([
        nearbyDriverRow({
          id: "driver-far",
          currentLatitude: new Prisma.Decimal("30.02000000"),
          currentLongitude: new Prisma.Decimal("31.02000000"),
        }),
        nearbyDriverRow({
          id: "driver-near",
          currentLatitude: new Prisma.Decimal("30.00100000"),
          currentLongitude: new Prisma.Decimal("31.00100000"),
        }),
        nearbyDriverRow({
          id: "driver-outside",
          currentLatitude: new Prisma.Decimal("30.04000000"),
          currentLongitude: new Prisma.Decimal("31.04000000"),
        }),
      ]);

      const result = await driverActions(service).getNearbyDrivers(
        "rider-1",
        "ride-1",
      );

      expect(result.drivers.map((driver) => driver.driverId)).toEqual([
        "driver-near",
        "driver-far",
      ]);
      expect(result.drivers[0]).toEqual({
        driverId: "driver-near",
        latitude: 30.001,
        longitude: 31.001,
        updatedAt: now.toISOString(),
      });
      expect(prisma.ride.findFirst).toHaveBeenCalledWith({
        where: {
          id: "ride-1",
          riderId: "rider-1",
          status: "REQUESTED",
        },
        select: {
          pickupLatitude: true,
          pickupLongitude: true,
        },
      });
      expect(prisma.driver.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            isOnline: true,
            isAvailable: true,
            lastLocationUpdate: {
              gte: new Date(now.getTime() - 2 * 60 * 1000),
            },
          }),
        }),
      );
    });

    it("ignores stale locations", async () => {
      jest.useFakeTimers().setSystemTime(now);
      const { prisma, service } = createService();
      prisma.ride.findFirst.mockResolvedValue({
        pickupLatitude: new Prisma.Decimal("30.00000000"),
        pickupLongitude: new Prisma.Decimal("31.00000000"),
      });
      prisma.driver.findMany.mockResolvedValue([
        nearbyDriverRow({
          id: "driver-fresh",
          lastLocationUpdate: new Date(now.getTime() - 30_000),
        }),
        nearbyDriverRow({
          id: "driver-stale",
          lastLocationUpdate: new Date(now.getTime() - 3 * 60 * 1000),
        }),
      ]);

      const result = await driverActions(service).getNearbyDrivers(
        "rider-1",
        "ride-1",
      );

      expect(result.drivers.map((driver) => driver.driverId)).toEqual([
        "driver-fresh",
      ]);
    });

    it("returns only anonymous driver locations", async () => {
      jest.useFakeTimers().setSystemTime(now);
      const { prisma, service } = createService();
      prisma.ride.findFirst.mockResolvedValue({
        pickupLatitude: new Prisma.Decimal("30.00000000"),
        pickupLongitude: new Prisma.Decimal("31.00000000"),
      });
      prisma.driver.findMany.mockResolvedValue([
        nearbyDriverRow({
          user: { fullName: "Mona Hassan", phone: "+201001234567" },
          licenseNumber: "LIC-123",
          vehicle: { plateNumber: "ABC-123" },
        }),
      ]);

      const result = await driverActions(service).getNearbyDrivers(
        "rider-1",
        "ride-1",
      );

      expect(result.drivers[0]).not.toHaveProperty("user");
      expect(result.drivers[0]).not.toHaveProperty("fullName");
      expect(result.drivers[0]).not.toHaveProperty("phone");
      expect(result.drivers[0]).not.toHaveProperty("licenseNumber");
      expect(result.drivers[0]).not.toHaveProperty("vehicle");
    });

    it("caps the result at the 20 nearest drivers", async () => {
      jest.useFakeTimers().setSystemTime(now);
      const { prisma, service } = createService();
      prisma.ride.findFirst.mockResolvedValue({
        pickupLatitude: new Prisma.Decimal("30.00000000"),
        pickupLongitude: new Prisma.Decimal("31.00000000"),
      });
      prisma.driver.findMany.mockResolvedValue(
        Array.from({ length: 21 }, (_, index) =>
          nearbyDriverRow({
            id: `driver-${index}`,
            currentLatitude: new Prisma.Decimal(
              (30 + index * 0.0001).toFixed(8),
            ),
          }),
        ),
      );

      const result = await driverActions(service).getNearbyDrivers(
        "rider-1",
        "ride-1",
      );

      expect(result.drivers).toHaveLength(20);
      expect(result.drivers[0]?.driverId).toBe("driver-0");
      expect(result.drivers[19]?.driverId).toBe("driver-19");
    });

    it("returns not found unless the caller owns a requested ride", async () => {
      const { prisma, service } = createService();
      prisma.ride.findFirst.mockResolvedValue(null);

      await expectDomainError(
        driverActions(service).getNearbyDrivers("rider-2", "ride-1"),
        "RIDE_NOT_FOUND",
      );
      expect(prisma.driver.findMany).not.toHaveBeenCalled();
    });
  });
});

describe("RidesService retryDispatch", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("clears exhaustion, emits ride:searching, and redispatches", async () => {
    const { prisma, service, realtime, dispatch } = createService();
    prisma.ride.updateMany.mockResolvedValue({ count: 1 });
    prisma.ride.findUniqueOrThrow.mockResolvedValue(
      rideRow({ status: "REQUESTED", driverId: null, driver: null }),
    );

    const result = await service.retryDispatch("rider-1", "ride-1");

    expect(prisma.ride.updateMany).toHaveBeenCalledWith({
      where: { id: "ride-1", riderId: "rider-1", status: "REQUESTED" },
      data: { dispatchExhaustedAt: null },
    });
    expect(realtime.emitRideSearching).toHaveBeenCalledWith("rider-1", {
      rideId: "ride-1",
    });
    expect(dispatch.dispatchRide).toHaveBeenCalledWith("ride-1");
    expect(result.ride).toMatchObject({ id: "ride-1", status: "REQUESTED" });
    expect(result.dispatchState).toBe("SEARCHING");
  });

  it("rejects a ride that is no longer searching", async () => {
    const { prisma, service, realtime, dispatch } = createService();
    prisma.ride.updateMany.mockResolvedValue({ count: 0 });

    await expectDomainError(
      service.retryDispatch("rider-1", "ride-1"),
      "INVALID_RIDE_STATUS",
    );
    expect(prisma.ride.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(realtime.emitRideSearching).not.toHaveBeenCalled();
    expect(dispatch.dispatchRide).not.toHaveBeenCalled();
  });

  it("logs a dispatch failure without rejecting the retry", async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    const { prisma, service, dispatch } = createService();
    const failure = new Error("redis unavailable");
    prisma.ride.updateMany.mockResolvedValue({ count: 1 });
    prisma.ride.findUniqueOrThrow.mockResolvedValue(
      rideRow({ status: "REQUESTED", driverId: null, driver: null }),
    );
    dispatch.dispatchRide.mockRejectedValue(failure);

    const result = await service.retryDispatch("rider-1", "ride-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(result.ride).toMatchObject({ id: "ride-1", status: "REQUESTED" });
    expect(result.dispatchState).toBe("SEARCHING");
    expect(errorSpy).toHaveBeenCalledWith(
      "Retry dispatch failed for ride ride-1",
      failure,
    );
  });
});

describe("RidesService cancelRide", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("expires an open offer and releases it for a requested ride", async () => {
    const { tx, service, presence, realtime } = createService();
    tx.ride.findFirst.mockResolvedValue({ status: "REQUESTED", driverId: null });
    tx.ride.updateMany.mockResolvedValue({ count: 1 });
    tx.rideOffer.findFirst.mockResolvedValue({
      id: "offer-1",
      driverId: "driver-1",
    });
    tx.rideOffer.updateMany.mockResolvedValue({ count: 1 });
    tx.ride.findUniqueOrThrow.mockResolvedValue(
      rideRow({
        status: "CANCELLED",
        driverId: null,
        driver: null,
        cancelledAt: now,
        cancellationReason: "RIDER_CANCELLED",
      }),
    );

    const result = await service.cancelRide("rider-1", "ride-1");

    expect(tx.ride.updateMany).toHaveBeenCalledWith({
      where: {
        id: "ride-1",
        riderId: "rider-1",
        status: { in: ["REQUESTED", "ACCEPTED"] },
      },
      data: {
        status: "CANCELLED",
        cancelledAt: expect.any(Date),
        cancellationReason: "RIDER_CANCELLED",
      },
    });
    expect(tx.rideOffer.updateMany).toHaveBeenCalledWith({
      where: { id: "offer-1", resolution: null },
      data: { resolution: "EXPIRED", resolvedAt: expect.any(Date) },
    });
    expect(tx.driver.update).not.toHaveBeenCalled();
    expect(presence.releaseOffer).toHaveBeenCalledWith("driver-1", "ride-1");
    expect(presence.setIdle).not.toHaveBeenCalled();
    expect(realtime.emitOfferClosed).toHaveBeenCalledWith("driver-1", {
      rideId: "ride-1",
      reason: "RIDE_CANCELLED",
    });
    expect(realtime.emitRideUpdated).toHaveBeenCalledWith(
      "rider-1",
      null,
      { rideId: "ride-1", status: "CANCELLED" },
    );
    expect(result).toMatchObject({
      id: "ride-1",
      status: "CANCELLED",
      cancellationReason: "RIDER_CANCELLED",
    });
  });

  it("returns an online assigned driver to IDLE and GEO", async () => {
    const { tx, service, presence, realtime } = createService();
    tx.ride.findFirst.mockResolvedValue({
      status: "ACCEPTED",
      driverId: "driver-1",
    });
    tx.driver.findUnique.mockResolvedValue(
      driverRow({
        isAvailable: false,
        currentLatitude: new Prisma.Decimal("30.01000000"),
        currentLongitude: new Prisma.Decimal("31.01000000"),
      }),
    );
    tx.rideOffer.findFirst.mockResolvedValue(null);
    tx.ride.updateMany.mockResolvedValue({ count: 1 });
    tx.ride.findUniqueOrThrow.mockResolvedValue(
      rideRow({
        status: "CANCELLED",
        cancelledAt: now,
        cancellationReason: "RIDER_CANCELLED",
      }),
    );

    const result = await service.cancelRide("rider-1", "ride-1");

    expect(tx.driver.update).toHaveBeenCalledWith({
      where: { id: "driver-1" },
      data: { status: "IDLE", isOnline: true, isAvailable: true },
    });
    expect(presence.setIdle).toHaveBeenCalledWith(
      "driver-1",
      "city-1",
      30.01,
      31.01,
    );
    expect(presence.releaseOffer).not.toHaveBeenCalled();
    expect(realtime.emitOfferClosed).not.toHaveBeenCalled();
    expect(realtime.emitRideUpdated).toHaveBeenCalledWith(
      "rider-1",
      "driver-1",
      { rideId: "ride-1", status: "CANCELLED" },
    );
    expect(result).toMatchObject({ id: "ride-1", status: "CANCELLED" });
  });

  it("leaves an offline assigned driver unchanged", async () => {
    const { tx, service, presence } = createService();
    tx.ride.findFirst.mockResolvedValue({
      status: "ACCEPTED",
      driverId: "driver-1",
    });
    tx.driver.findUnique.mockResolvedValue(
      driverRow({ isOnline: false, isAvailable: false }),
    );
    tx.rideOffer.findFirst.mockResolvedValue(null);
    tx.ride.updateMany.mockResolvedValue({ count: 1 });
    tx.ride.findUniqueOrThrow.mockResolvedValue(
      rideRow({
        status: "CANCELLED",
        cancelledAt: now,
        cancellationReason: "RIDER_CANCELLED",
      }),
    );

    await service.cancelRide("rider-1", "ride-1");

    expect(tx.driver.update).not.toHaveBeenCalled();
    expect(presence.setIdle).not.toHaveBeenCalled();
    expect(presence.releaseOffer).not.toHaveBeenCalled();
  });

  it("logs Redis cleanup failures without rejecting the cancellation", async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    const { tx, service, presence, realtime } = createService();
    const releaseFailure = new Error("redis unavailable");
    const idleFailure = new Error("redis unavailable");
    tx.ride.findFirst.mockResolvedValue({
      status: "ACCEPTED",
      driverId: "driver-1",
    });
    tx.driver.findUnique.mockResolvedValue(
      driverRow({
        isAvailable: false,
        currentLatitude: new Prisma.Decimal("30.01000000"),
        currentLongitude: new Prisma.Decimal("31.01000000"),
      }),
    );
    tx.rideOffer.findFirst.mockResolvedValue({
      id: "offer-1",
      driverId: "driver-2",
    });
    tx.rideOffer.updateMany.mockResolvedValue({ count: 1 });
    tx.ride.updateMany.mockResolvedValue({ count: 1 });
    tx.ride.findUniqueOrThrow.mockResolvedValue(
      rideRow({
        status: "CANCELLED",
        cancelledAt: now,
        cancellationReason: "RIDER_CANCELLED",
      }),
    );
    presence.releaseOffer.mockRejectedValue(releaseFailure);
    presence.setIdle.mockRejectedValue(idleFailure);

    const result = await service.cancelRide("rider-1", "ride-1");

    expect(result).toMatchObject({ id: "ride-1", status: "CANCELLED" });
    expect(errorSpy).toHaveBeenCalledWith(
      "Offer release failed after cancelling ride ride-1",
      releaseFailure,
    );
    expect(errorSpy).toHaveBeenCalledWith(
      "Presence cleanup failed after cancelling ride ride-1 for driver driver-1",
      idleFailure,
    );
    expect(realtime.emitOfferClosed).toHaveBeenCalledWith("driver-2", {
      rideId: "ride-1",
      reason: "RIDE_CANCELLED",
    });
    expect(realtime.emitRideUpdated).toHaveBeenCalledWith(
      "rider-1",
      "driver-1",
      { rideId: "ride-1", status: "CANCELLED" },
    );
  });

  it("rejects a ride that can no longer be cancelled", async () => {
    const { tx, service, presence, realtime } = createService();
    tx.ride.findFirst.mockResolvedValue({
      status: "IN_PROGRESS",
      driverId: null,
    });

    await expectDomainError(
      service.cancelRide("rider-1", "ride-1"),
      "INVALID_RIDE_STATUS",
    );
    expect(tx.ride.updateMany).not.toHaveBeenCalled();
    expect(tx.rideOffer.findFirst).not.toHaveBeenCalled();
    expect(presence.releaseOffer).not.toHaveBeenCalled();
    expect(realtime.emitRideUpdated).not.toHaveBeenCalled();
  });
});

describe("RidesService updateFare", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("expires the open offer, clears exhaustion, and redispatches", async () => {
    const { tx, service, presence, realtime, dispatch } = createService();
    tx.ride.findFirst.mockResolvedValue({ status: "REQUESTED" });
    tx.ride.updateMany.mockResolvedValue({ count: 1 });
    tx.rideOffer.findFirst.mockResolvedValue({
      id: "offer-1",
      driverId: "driver-1",
    });
    tx.rideOffer.updateMany.mockResolvedValue({ count: 1 });
    tx.ride.findUniqueOrThrow.mockResolvedValue(
      rideRow({
        status: "REQUESTED",
        driverId: null,
        driver: null,
        estimatedFare: new Prisma.Decimal("120.00"),
      }),
    );

    const result = await service.updateFare("rider-1", "ride-1", { fare: 120 });

    expect(tx.ride.updateMany).toHaveBeenCalledWith({
      where: { id: "ride-1", riderId: "rider-1", status: "REQUESTED" },
      data: { estimatedFare: "120.00", dispatchExhaustedAt: null },
    });
    expect(tx.rideOffer.updateMany).toHaveBeenCalledWith({
      where: { id: "offer-1", resolution: null },
      data: { resolution: "EXPIRED", resolvedAt: expect.any(Date) },
    });
    expect(presence.releaseOffer).toHaveBeenCalledWith("driver-1", "ride-1");
    expect(realtime.emitOfferClosed).toHaveBeenCalledWith("driver-1", {
      rideId: "ride-1",
      reason: "FARE_CHANGED",
    });
    expect(dispatch.dispatchRide).toHaveBeenCalledWith("ride-1");
    expect(result).toMatchObject({
      id: "ride-1",
      status: "REQUESTED",
      estimatedFare: "120.00",
    });
  });

  it("redispatches without an open offer", async () => {
    const { tx, service, presence, realtime, dispatch } = createService();
    tx.ride.findFirst.mockResolvedValue({ status: "REQUESTED" });
    tx.ride.updateMany.mockResolvedValue({ count: 1 });
    tx.rideOffer.findFirst.mockResolvedValue(null);
    tx.ride.findUniqueOrThrow.mockResolvedValue(
      rideRow({ status: "REQUESTED", driverId: null, driver: null }),
    );

    await service.updateFare("rider-1", "ride-1", { fare: 120 });

    expect(presence.releaseOffer).not.toHaveBeenCalled();
    expect(realtime.emitOfferClosed).not.toHaveBeenCalled();
    expect(dispatch.dispatchRide).toHaveBeenCalledWith("ride-1");
  });

  it("logs a release failure without rejecting the fare change", async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    const { tx, service, presence, realtime, dispatch } = createService();
    const failure = new Error("redis unavailable");
    tx.ride.findFirst.mockResolvedValue({ status: "REQUESTED" });
    tx.ride.updateMany.mockResolvedValue({ count: 1 });
    tx.rideOffer.findFirst.mockResolvedValue({
      id: "offer-1",
      driverId: "driver-1",
    });
    tx.rideOffer.updateMany.mockResolvedValue({ count: 1 });
    tx.ride.findUniqueOrThrow.mockResolvedValue(
      rideRow({ status: "REQUESTED", driverId: null, driver: null }),
    );
    presence.releaseOffer.mockRejectedValue(failure);

    const result = await service.updateFare("rider-1", "ride-1", { fare: 120 });

    expect(result).toMatchObject({ id: "ride-1", status: "REQUESTED" });
    expect(errorSpy).toHaveBeenCalledWith(
      "Offer release failed after changing fare for ride ride-1",
      failure,
    );
    expect(realtime.emitOfferClosed).toHaveBeenCalledWith("driver-1", {
      rideId: "ride-1",
      reason: "FARE_CHANGED",
    });
    expect(dispatch.dispatchRide).toHaveBeenCalledWith("ride-1");
  });

  it("rejects a fare change for a non-requested ride", async () => {
    const { tx, service, dispatch } = createService();
    tx.ride.findFirst.mockResolvedValue({ status: "ACCEPTED" });

    await expectDomainError(
      service.updateFare("rider-1", "ride-1", { fare: 120 }),
      "INVALID_RIDE_STATUS",
    );
    expect(tx.ride.updateMany).not.toHaveBeenCalled();
    expect(tx.rideOffer.findFirst).not.toHaveBeenCalled();
    expect(dispatch.dispatchRide).not.toHaveBeenCalled();
  });
});
