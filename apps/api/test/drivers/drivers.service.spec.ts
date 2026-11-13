import { Logger } from "@nestjs/common";
import { DriversService } from "../../src/drivers/drivers.service";
import { DomainException } from "../../src/common/exceptions/domain.exception";
import { haversineKm } from "../../src/common/geo";
import { Prisma } from "../../src/generated/prisma/client";
import { updateDriverStatusSchema } from "../../src/drivers/dto/update-status.schema";

// The service only needs these Nest providers for metadata at runtime.
// Mock them so unit tests don't load the real database/redis/socket modules.
jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

jest.mock("../../src/cities/city.service", () => ({
  CityService: class CityService {},
}));

jest.mock("../../src/dispatch/presence.service", () => ({
  PresenceService: class PresenceService {},
}));

jest.mock("../../src/dispatch/dispatch.service", () => ({
  DispatchService: class DispatchService {},
}));

jest.mock("../../src/realtime/realtime.gateway", () => ({
  RealtimeGateway: class RealtimeGateway {},
}));

const now = new Date("2026-11-01T10:00:00.000Z");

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
  const isOnline = (overrides.isOnline as boolean | undefined) ?? false;
  const isAvailable = (overrides.isAvailable as boolean | undefined) ?? false;
  const status =
    (overrides.status as string | undefined) ??
    (isOnline ? (isAvailable ? "IDLE" : "BUSY") : "OFFLINE");

  return {
    id: "driver-1",
    userId: "user-1",
    licenseNumber: "LIC-123",
    isOnline,
    isAvailable,
    status,
    cityId: null as string | null,
    rating: new Prisma.Decimal("4.80"),
    totalRides: 10,
    currentLatitude: null,
    currentLongitude: null,
    lastLocationUpdate: null,
    user: userRow(),
    vehicle: null,
    ...overrides,
  };
}

function cityRow(overrides: Record<string, unknown> = {}) {
  return { id: "city-1", slug: "cairo", name: "Cairo", ...overrides };
}

function rideRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "ride-1",
    riderId: "rider-1",
    driverId: "driver-1",
    status: "COMPLETED",
    paymentMethod: "CASH",
    currency: "EGP",
    pickupLatitude: new Prisma.Decimal("30.00000000"),
    pickupLongitude: new Prisma.Decimal("31.00000000"),
    pickupAddress: "Pickup",
    dropoffLatitude: new Prisma.Decimal("30.05000000"),
    dropoffLongitude: new Prisma.Decimal("31.05000000"),
    dropoffAddress: "Dropoff",
    estimatedDistance: new Prisma.Decimal("8.40"),
    estimatedDuration: 22,
    estimatedFare: new Prisma.Decimal("96.00"),
    actualDistance: new Prisma.Decimal("8.50"),
    actualDuration: 24,
    finalFare: new Prisma.Decimal("98.00"),
    surgeMultiplier: new Prisma.Decimal("1.00"),
    requestedAt: now,
    acceptedAt: now,
    arrivedAt: now,
    startedAt: now,
    completedAt: now,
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
    amount: new Prisma.Decimal("100.00"),
    currency: "EGP",
    commission: new Prisma.Decimal("20.00"),
    driverEarnings: new Prisma.Decimal("80.00"),
    method: "CASH",
    status: "SUCCEEDED",
    stripePaymentIntentId: null,
    failureReason: null,
    processedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function ratingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "rating-1",
    rideId: "ride-1",
    riderId: "rider-1",
    driverId: "driver-1",
    rating: new Prisma.Decimal("5.00"),
    feedback: "Great ride",
    createdAt: now,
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
    ride: rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
    ...overrides,
  };
}

function createPrismaMock() {
  const prisma = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: "driver-1" }]),
    $transaction: jest.fn(),
    driver: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    ride: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    rideOffer: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    payment: {
      findMany: jest.fn(),
    },
    ratings: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
  };

  prisma.$transaction.mockImplementation(
    async (callback: (client: typeof prisma) => Promise<unknown>) =>
      callback(prisma),
  );

  return prisma;
}

function createPresenceMock() {
  return {
    setIdle: jest.fn().mockResolvedValue(undefined),
    setBusy: jest.fn().mockResolvedValue(undefined),
    setOffline: jest.fn().mockResolvedValue(undefined),
    heartbeat: jest.fn(),
    currentStatus: jest.fn(),
    addToGeo: jest.fn().mockResolvedValue(undefined),
    removeFromGeo: jest.fn().mockResolvedValue(undefined),
  };
}

function createCitiesMock() {
  return {
    resolve: jest.fn(),
    require: jest.fn(),
  };
}

function createDispatchMock() {
  return {
    resolveOffer: jest.fn().mockResolvedValue(true),
    dispatchRide: jest.fn().mockResolvedValue(undefined),
  };
}

function createService() {
  const prisma = createPrismaMock();
  const cities = createCitiesMock();
  const presence = createPresenceMock();
  const realtime = {};
  const dispatch = createDispatchMock();
  const service = new DriversService(
    prisma as never,
    cities as never,
    presence as never,
    realtime as never,
    dispatch as never,
  );
  return { prisma, cities, presence, realtime, dispatch, service };
}

async function rejectsToCode(
  promise: Promise<unknown>,
  code: string,
): Promise<void> {
  let caught: unknown;

  try {
    await promise;
  } catch (error) {
    caught = error;
  }

  expect(caught).toBeInstanceOf(DomainException);
  expect((caught as DomainException).getResponse()).toMatchObject({ code });
}

describe("DriversService", () => {
  let loggerError: jest.SpyInstance;

  beforeEach(() => {
    loggerError = jest
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("createProfile", () => {
    it("creates a driver profile for the authenticated user", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(null);
      prisma.driver.create.mockResolvedValue(driverRow());

      const result = await service.createProfile("user-1", {
        licenseNumber: "LIC-123",
      });

      expect(result).toMatchObject({
        id: "driver-1",
        userId: "user-1",
        licenseNumber: "LIC-123",
        status: "OFFLINE",
        isOnline: false,
        isAvailable: false,
        rating: "4.80",
        totalRides: 10,
        currentLocation: null,
        vehicle: null,
      });
      expect(prisma.driver.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { userId: "user-1", licenseNumber: "LIC-123" },
        }),
      );
    });

    it("rejects a second driver profile for the same user", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());

      await expect(
        service.createProfile("user-1", { licenseNumber: "LIC-123" }),
      ).rejects.toThrow("Driver profile already exists");
      expect(prisma.driver.create).not.toHaveBeenCalled();
    });
  });

  describe("getMyProfile", () => {
    it("returns the caller's profile with public user data", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());

      const result = await service.getMyProfile("user-1");

      expect(result.user).toMatchObject({
        id: "user-1",
        fullName: "Mona Hassan",
        email: "mona@example.com",
        role: "DRIVER",
      });
      expect(result.user).not.toHaveProperty("password");
    });

    it("derives online and available from the driver status", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ status: "IDLE", isOnline: false, isAvailable: false }),
      );

      const profile = await service.getMyProfile("user-1");

      expect(profile).toMatchObject({
        status: "IDLE",
        isOnline: true,
        isAvailable: true,
      });
    });

    it("derives online but unavailable from the busy status", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ status: "BUSY", isOnline: false, isAvailable: true }),
      );

      const profile = await service.getMyProfile("user-1");

      expect(profile).toMatchObject({
        status: "BUSY",
        isOnline: true,
        isAvailable: false,
      });
    });

    it("throws a not-found error when the profile is missing", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(null);

      await expect(service.getMyProfile("user-1")).rejects.toThrow(
        "Driver profile not found",
      );
    });
  });

  describe("updateProfile", () => {
    it("updates the license number", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.driver.update.mockResolvedValue(
        driverRow({ licenseNumber: "LIC-999" }),
      );

      const result = await service.updateProfile("user-1", {
        licenseNumber: "LIC-999",
      });

      expect(result.licenseNumber).toBe("LIC-999");
      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: "user-1" },
          data: { licenseNumber: "LIC-999" },
        }),
      );
    });
  });

  describe("updateDriverStatusSchema", () => {
    it("accepts a status update without coordinates", () => {
      expect(
        updateDriverStatusSchema.safeParse({ isOnline: true }).success,
      ).toBe(true);
      expect(
        updateDriverStatusSchema.safeParse({ isAvailable: false }).success,
      ).toBe(true);
    });

    it("accepts a status update with both coordinates", () => {
      expect(
        updateDriverStatusSchema.safeParse({
          isOnline: true,
          latitude: 30.0444196,
          longitude: 31.2357116,
        }).success,
      ).toBe(true);
    });

    it("rejects an update with only one of latitude or longitude", () => {
      const onlyLatitude = updateDriverStatusSchema.safeParse({
        isOnline: true,
        latitude: 30.0444196,
      });
      expect(onlyLatitude.success).toBe(false);

      const onlyLongitude = updateDriverStatusSchema.safeParse({
        isOnline: true,
        longitude: 31.2357116,
      });
      expect(onlyLongitude.success).toBe(false);
    });

    it("rejects an empty update", () => {
      expect(updateDriverStatusSchema.safeParse({}).success).toBe(false);
    });

    it("rejects coordinates outside their valid ranges", () => {
      expect(
        updateDriverStatusSchema.safeParse({
          isOnline: true,
          latitude: 91,
          longitude: 31,
        }).success,
      ).toBe(false);
      expect(
        updateDriverStatusSchema.safeParse({
          isOnline: true,
          latitude: 30,
          longitude: -181,
        }).success,
      ).toBe(false);
    });
  });

  describe("updateStatus", () => {
    it("locks the driver row before checking active rides and updating status", async () => {
      const { prisma, cities, service } = createService();
      const vehicle = vehicleRow({ approvalStatus: "APPROVED" });
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          cityId: "city-1",
          currentLatitude: new Prisma.Decimal("30.05000000"),
          currentLongitude: new Prisma.Decimal("31.05000000"),
          vehicle,
        }),
      );
      prisma.ride.count.mockResolvedValue(0);
      cities.resolve.mockResolvedValue(cityRow({ id: "city-1" }));
      prisma.driver.update.mockResolvedValue(
        driverRow({ status: "BUSY", isOnline: true, isAvailable: false }),
      );

      await service.updateStatus("user-1", { isAvailable: false });

      expect(prisma.$transaction).toHaveBeenCalled();
      expect(prisma.$queryRaw).toHaveBeenCalled();
      expect(
        prisma.$queryRaw.mock.invocationCallOrder[0],
      ).toBeLessThan(prisma.ride.count.mock.invocationCallOrder[0]);
    });

    it("removes the old city GEO entry when going online in another city", async () => {
      const { prisma, cities, presence, service } = createService();
      const vehicle = vehicleRow({ approvalStatus: "APPROVED" });
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          cityId: "city-1",
          currentLatitude: new Prisma.Decimal("30.05000000"),
          currentLongitude: new Prisma.Decimal("31.05000000"),
          vehicle,
        }),
      );
      prisma.ride.count.mockResolvedValue(0);
      cities.resolve.mockResolvedValue(cityRow({ id: "city-2" }));
      prisma.driver.update.mockResolvedValue(
        driverRow({
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          cityId: "city-2",
          vehicle,
        }),
      );

      await service.updateStatus("user-1", {
        isOnline: true,
        latitude: 31.2,
        longitude: 30.9,
      });

      expect(presence.removeFromGeo).toHaveBeenCalledWith("city-1", "driver-1");
      expect(presence.setIdle).toHaveBeenCalledWith(
        "driver-1",
        "city-2",
        31.2,
        30.9,
      );
    });

    it("refuses to go online without an approved vehicle", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ vehicle: vehicleRow({ approvalStatus: "PENDING" }) }),
      );
      prisma.ride.count.mockResolvedValue(0);

      await expect(
        service.updateStatus("user-1", { isOnline: true }),
      ).rejects.toThrow("approved vehicle");
      expect(prisma.driver.update).not.toHaveBeenCalled();
    });

    it("going online with coordinates persists the city, IDLE status, and GEO membership", async () => {
      const { prisma, cities, presence, service } = createService();
      const vehicle = vehicleRow({ approvalStatus: "APPROVED" });
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ vehicle, status: "OFFLINE" }),
      );
      prisma.ride.count.mockResolvedValue(0);
      cities.resolve.mockResolvedValue(cityRow({ id: "city-1" }));
      prisma.driver.update.mockResolvedValue(
        driverRow({
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          cityId: "city-1",
          currentLatitude: new Prisma.Decimal("30.05000000"),
          currentLongitude: new Prisma.Decimal("31.05000000"),
          lastLocationUpdate: now,
          vehicle,
        }),
      );

      const result = await service.updateStatus("user-1", {
        isOnline: true,
        latitude: 30.05,
        longitude: 31.05,
      });

      expect(result).toMatchObject({
        status: "IDLE",
        isOnline: true,
        isAvailable: true,
      });
      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: "user-1" },
          data: expect.objectContaining({
            isOnline: true,
            isAvailable: true,
            status: "IDLE",
            cityId: "city-1",
            currentLatitude: 30.05,
            currentLongitude: 31.05,
            lastLocationUpdate: expect.any(Date),
          }),
        }),
      );
      expect(presence.setIdle).toHaveBeenCalledWith(
        "driver-1",
        "city-1",
        30.05,
        31.05,
      );
      expect(presence.setBusy).not.toHaveBeenCalled();
    });

    it("going online outside every city returns CITY_NOT_SUPPORTED without updating the driver", async () => {
      const { prisma, cities, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ vehicle: vehicleRow() }),
      );
      prisma.ride.count.mockResolvedValue(0);
      cities.resolve.mockResolvedValue(null);

      await rejectsToCode(
        service.updateStatus("user-1", {
          isOnline: true,
          latitude: 10,
          longitude: 10,
        }),
        "CITY_NOT_SUPPORTED",
      );
      expect(prisma.driver.update).not.toHaveBeenCalled();
      expect(presence.setIdle).not.toHaveBeenCalled();
    });

    it("going online without any resolvable coordinates returns LOCATION_REQUIRED", async () => {
      const { prisma, cities, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ vehicle: vehicleRow() }),
      );
      prisma.ride.count.mockResolvedValue(0);

      await rejectsToCode(
        service.updateStatus("user-1", { isOnline: true }),
        "LOCATION_REQUIRED",
      );
      expect(prisma.driver.update).not.toHaveBeenCalled();
      expect(cities.resolve).not.toHaveBeenCalled();
    });

    it("forces availability off when going offline", async () => {
      const { prisma, presence, service } = createService();
      const vehicle = vehicleRow({ approvalStatus: "APPROVED" });
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ isOnline: true, isAvailable: true, cityId: "city-1", vehicle }),
      );
      prisma.ride.count.mockResolvedValue(0);
      prisma.driver.update.mockResolvedValue(
        driverRow({ isOnline: false, isAvailable: false, vehicle }),
      );

      await service.updateStatus("user-1", { isOnline: false });

      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            isOnline: false,
            isAvailable: false,
            status: "OFFLINE",
          }),
        }),
      );
      expect(presence.setOffline).toHaveBeenCalledWith("driver-1", "city-1");
    });

    it("going offline with an active ride returns DRIVER_HAS_ACTIVE_RIDE and touches nothing", async () => {
      const { prisma, presence, dispatch, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ isOnline: true, isAvailable: false, cityId: "city-1" }),
      );
      prisma.ride.count.mockResolvedValue(1);

      await rejectsToCode(
        service.updateStatus("user-1", { isOnline: false }),
        "DRIVER_HAS_ACTIVE_RIDE",
      );
      expect(prisma.driver.update).not.toHaveBeenCalled();
      expect(prisma.rideOffer.findFirst).not.toHaveBeenCalled();
      expect(presence.setOffline).not.toHaveBeenCalled();
      expect(dispatch.resolveOffer).not.toHaveBeenCalled();
      expect(dispatch.dispatchRide).not.toHaveBeenCalled();
    });

    it("going offline with an open offer resolves it with DRIVER_OFFLINE and dispatches the ride", async () => {
      const { prisma, presence, dispatch, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          isOnline: true,
          isAvailable: true,
          cityId: "city-1",
          vehicle: vehicleRow(),
        }),
      );
      prisma.ride.count.mockResolvedValue(0);
      prisma.rideOffer.findFirst.mockResolvedValue({
        id: "offer-1",
        rideId: "ride-9",
      });
      prisma.driver.update.mockResolvedValue(
        driverRow({ isOnline: false, isAvailable: false }),
      );

      await service.updateStatus("user-1", { isOnline: false });

      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: "OFFLINE",
            isOnline: false,
            isAvailable: false,
          }),
        }),
      );
      expect(presence.setOffline).toHaveBeenCalledWith("driver-1", "city-1");
      expect(dispatch.resolveOffer).toHaveBeenCalledWith(
        "offer-1",
        "DRIVER_OFFLINE",
      );
      expect(dispatch.dispatchRide).toHaveBeenCalledWith("ride-9");
    });

    it("going offline logs a Redis failure without rejecting the committed response", async () => {
      const { prisma, presence, dispatch, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ isOnline: true, isAvailable: true, cityId: "city-1" }),
      );
      prisma.ride.count.mockResolvedValue(0);
      prisma.rideOffer.findFirst.mockResolvedValue(null);
      prisma.driver.update.mockResolvedValue(
        driverRow({ isOnline: false, isAvailable: false }),
      );
      presence.setOffline.mockRejectedValue(new Error("redis down"));

      const result = await service.updateStatus("user-1", { isOnline: false });

      expect(result).toMatchObject({ status: "OFFLINE" });
      expect(loggerError).toHaveBeenCalledWith(
        expect.stringContaining("redis down"),
      );
      expect(dispatch.resolveOffer).not.toHaveBeenCalled();
    });

    it("keeps the BUSY status while an active ride exists", async () => {
      const { prisma, cities, presence, service } = createService();
      const vehicle = vehicleRow({ approvalStatus: "APPROVED" });
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          isOnline: true,
          isAvailable: false,
          status: "BUSY",
          cityId: "city-1",
          currentLatitude: new Prisma.Decimal("30.05000000"),
          currentLongitude: new Prisma.Decimal("31.05000000"),
          vehicle,
        }),
      );
      prisma.ride.count.mockResolvedValue(1);
      cities.resolve.mockResolvedValue(cityRow({ id: "city-1" }));
      prisma.driver.update.mockResolvedValue(
        driverRow({ isOnline: true, isAvailable: false, vehicle }),
      );

      const result = await service.updateStatus("user-1", {
        isAvailable: true,
      });

      expect(result).toMatchObject({
        status: "BUSY",
        isOnline: true,
        isAvailable: false,
      });
      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            isOnline: true,
            isAvailable: false,
            status: "BUSY",
          }),
        }),
      );
      expect(presence.setBusy).toHaveBeenCalledWith("driver-1", "city-1");
      expect(presence.setIdle).not.toHaveBeenCalled();
    });

    it("refuses to be available while offline", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());

      await expect(
        service.updateStatus("user-1", {
          isAvailable: true,
          isOnline: false,
        }),
      ).rejects.toThrow("Driver must be online to be available");
      expect(prisma.driver.update).not.toHaveBeenCalled();
    });

    it("leaves an OFFERED redis status intact when going busy", async () => {
      const { prisma, cities, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          isOnline: true,
          isAvailable: true,
          status: "IDLE",
          cityId: "city-1",
          currentLatitude: new Prisma.Decimal("30.05000000"),
          currentLongitude: new Prisma.Decimal("31.05000000"),
          vehicle: vehicleRow(),
        }),
      );
      prisma.ride.count.mockResolvedValue(0);
      cities.resolve.mockResolvedValue(cityRow({ id: "city-1" }));
      presence.currentStatus.mockResolvedValue("OFFERED");
      prisma.driver.update.mockResolvedValue(
        driverRow({ isOnline: true, isAvailable: false, status: "BUSY" }),
      );

      const result = await service.updateStatus("user-1", {
        isAvailable: false,
      });

      expect(result).toMatchObject({ status: "BUSY" });
      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: "BUSY",
            isOnline: true,
            isAvailable: false,
          }),
        }),
      );
      expect(presence.setBusy).not.toHaveBeenCalled();
      expect(presence.setIdle).not.toHaveBeenCalled();
      expect(presence.addToGeo).not.toHaveBeenCalled();
    });
  });

  describe("updateLocation", () => {
    it("locks the driver row before rechecking active rides", async () => {
      const { prisma, cities, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          cityId: "city-1",
        }),
      );
      cities.resolve.mockResolvedValue(cityRow({ id: "city-1" }));
      presence.currentStatus.mockResolvedValue("IDLE");
      prisma.ride.count.mockResolvedValue(0);
      prisma.driver.update.mockResolvedValue({
        currentLatitude: new Prisma.Decimal("30.04441960"),
        currentLongitude: new Prisma.Decimal("31.23571160"),
        lastLocationUpdate: now,
      });

      await service.updateLocation("user-1", {
        latitude: 30.0444196,
        longitude: 31.2357116,
      });

      expect(prisma.$transaction).toHaveBeenCalled();
      expect(prisma.$queryRaw).toHaveBeenCalled();
      expect(
        prisma.$queryRaw.mock.invocationCallOrder[0],
      ).toBeLessThan(prisma.ride.count.mock.invocationCallOrder[0]);
    });

    it("stores the coordinates and returns them with a timestamp", async () => {
      const { prisma, cities, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ status: "IDLE", isOnline: true, isAvailable: true, cityId: "city-1" }),
      );
      cities.resolve.mockResolvedValue(cityRow({ id: "city-1" }));
      presence.currentStatus.mockResolvedValue("IDLE");
      prisma.ride.count.mockResolvedValue(0);
      prisma.driver.update.mockResolvedValue({
        currentLatitude: new Prisma.Decimal("30.04441960"),
        currentLongitude: new Prisma.Decimal("31.23571160"),
        lastLocationUpdate: now,
      });

      const result = await service.updateLocation("user-1", {
        latitude: 30.0444196,
        longitude: 31.2357116,
      });

      expect(result).toEqual({
        latitude: 30.0444196,
        longitude: 31.2357116,
        updatedAt: now.toISOString(),
      });
    });

    it("sets the city and syncs GEO membership for an IDLE driver, removing the old city", async () => {
      const { prisma, cities, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          cityId: "city-old",
        }),
      );
      cities.resolve.mockResolvedValue(cityRow({ id: "city-new" }));
      presence.currentStatus.mockResolvedValue("IDLE");
      prisma.ride.count.mockResolvedValue(0);
      prisma.driver.update.mockResolvedValue({
        currentLatitude: new Prisma.Decimal("30.04441960"),
        currentLongitude: new Prisma.Decimal("31.23571160"),
        lastLocationUpdate: now,
      });

      const result = await service.updateLocation("user-1", {
        latitude: 30.0444196,
        longitude: 31.2357116,
      });

      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            currentLatitude: 30.0444196,
            currentLongitude: 31.2357116,
            lastLocationUpdate: expect.any(Date),
            cityId: "city-new",
            status: "IDLE",
            isOnline: true,
            isAvailable: true,
          }),
        }),
      );
      expect(presence.removeFromGeo).toHaveBeenCalledWith(
        "city-old",
        "driver-1",
      );
      expect(presence.addToGeo).toHaveBeenCalledWith(
        "city-new",
        "driver-1",
        30.0444196,
        31.2357116,
      );
      expect(result).toEqual({
        latitude: 30.0444196,
        longitude: 31.2357116,
        updatedAt: now.toISOString(),
      });
    });

    it("does not add an OFFERED driver to GEO and leaves the offer intact", async () => {
      const { prisma, cities, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          cityId: "city-old",
        }),
      );
      cities.resolve.mockResolvedValue(cityRow({ id: "city-new" }));
      presence.currentStatus.mockResolvedValue("OFFERED");
      prisma.ride.count.mockResolvedValue(0);
      prisma.driver.update.mockResolvedValue({
        currentLatitude: new Prisma.Decimal("30.04441960"),
        currentLongitude: new Prisma.Decimal("31.23571160"),
        lastLocationUpdate: now,
      });

      await service.updateLocation("user-1", {
        latitude: 30.0444196,
        longitude: 31.2357116,
      });

      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            cityId: "city-new",
            status: "IDLE",
            isOnline: true,
            isAvailable: true,
          }),
        }),
      );
      expect(presence.addToGeo).not.toHaveBeenCalled();
      expect(presence.setIdle).not.toHaveBeenCalled();
      expect(presence.setBusy).not.toHaveBeenCalled();
      expect(presence.removeFromGeo).toHaveBeenCalledWith(
        "city-old",
        "driver-1",
      );
    });

    it("keeps a driver with an active ride BUSY even when redis reports OFFERED", async () => {
      const { prisma, cities, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          cityId: "city-old",
        }),
      );
      cities.resolve.mockResolvedValue(cityRow({ id: "city-new" }));
      presence.currentStatus.mockResolvedValue("OFFERED");
      prisma.ride.count.mockResolvedValue(1);
      prisma.driver.update.mockResolvedValue({
        currentLatitude: new Prisma.Decimal("30.04441960"),
        currentLongitude: new Prisma.Decimal("31.23571160"),
        lastLocationUpdate: now,
      });

      await service.updateLocation("user-1", {
        latitude: 30.0444196,
        longitude: 31.2357116,
      });

      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            cityId: "city-new",
            status: "BUSY",
            isOnline: true,
            isAvailable: false,
          }),
        }),
      );
      expect(presence.addToGeo).not.toHaveBeenCalled();
      expect(presence.removeFromGeo).toHaveBeenCalledWith(
        "city-old",
        "driver-1",
      );
    });

    it("does not add a BUSY driver to GEO", async () => {
      const { prisma, cities, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          status: "BUSY",
          isOnline: true,
          isAvailable: false,
          cityId: "city-old",
        }),
      );
      cities.resolve.mockResolvedValue(cityRow({ id: "city-new" }));
      presence.currentStatus.mockResolvedValue("BUSY");
      prisma.ride.count.mockResolvedValue(0);
      prisma.driver.update.mockResolvedValue({
        currentLatitude: new Prisma.Decimal("30.04441960"),
        currentLongitude: new Prisma.Decimal("31.23571160"),
        lastLocationUpdate: now,
      });

      await service.updateLocation("user-1", {
        latitude: 30.0444196,
        longitude: 31.2357116,
      });

      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            cityId: "city-new",
            status: "BUSY",
            isOnline: true,
            isAvailable: false,
          }),
        }),
      );
      expect(presence.addToGeo).not.toHaveBeenCalled();
      expect(presence.removeFromGeo).toHaveBeenCalledWith(
        "city-old",
        "driver-1",
      );
    });

    it("keeps an OFFLINE driver offline inside a city without adding them to GEO", async () => {
      const { prisma, cities, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ status: "OFFLINE", cityId: "city-old" }),
      );
      cities.resolve.mockResolvedValue(cityRow({ id: "city-new" }));
      presence.currentStatus.mockResolvedValue(null);
      prisma.ride.count.mockResolvedValue(0);
      prisma.driver.update.mockResolvedValue({
        currentLatitude: new Prisma.Decimal("30.04441960"),
        currentLongitude: new Prisma.Decimal("31.23571160"),
        lastLocationUpdate: now,
      });

      await service.updateLocation("user-1", {
        latitude: 30.0444196,
        longitude: 31.2357116,
      });

      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            cityId: "city-new",
            status: "OFFLINE",
            isOnline: false,
            isAvailable: false,
            currentLatitude: 30.0444196,
            currentLongitude: 31.2357116,
            lastLocationUpdate: expect.any(Date),
          }),
        }),
      );
      expect(presence.addToGeo).not.toHaveBeenCalled();
      expect(presence.removeFromGeo).toHaveBeenCalledWith(
        "city-old",
        "driver-1",
      );
      expect(presence.setOffline).toHaveBeenCalledWith("driver-1", "city-old");
    });

    it("clears the city and marks an idle driver OFFLINE outside every city", async () => {
      const { prisma, cities, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          cityId: "city-old",
        }),
      );
      cities.resolve.mockResolvedValue(null);
      presence.currentStatus.mockResolvedValue("IDLE");
      prisma.ride.count.mockResolvedValue(0);
      prisma.driver.update.mockResolvedValue({
        currentLatitude: new Prisma.Decimal("10.00000000"),
        currentLongitude: new Prisma.Decimal("10.00000000"),
        lastLocationUpdate: now,
      });

      await service.updateLocation("user-1", {
        latitude: 10,
        longitude: 10,
      });

      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            cityId: null,
            status: "OFFLINE",
            isOnline: false,
            isAvailable: false,
          }),
        }),
      );
      expect(presence.setOffline).toHaveBeenCalledWith("driver-1", "city-old");
      expect(presence.addToGeo).not.toHaveBeenCalled();
    });

    it("keeps a BUSY driver online outside every city during an active ride", async () => {
      const { prisma, cities, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          status: "BUSY",
          isOnline: true,
          isAvailable: false,
          cityId: "city-old",
        }),
      );
      cities.resolve.mockResolvedValue(null);
      presence.currentStatus.mockResolvedValue("BUSY");
      prisma.ride.count.mockResolvedValue(1);
      prisma.driver.update.mockResolvedValue({
        currentLatitude: new Prisma.Decimal("10.00000000"),
        currentLongitude: new Prisma.Decimal("10.00000000"),
        lastLocationUpdate: now,
      });

      await service.updateLocation("user-1", {
        latitude: 10,
        longitude: 10,
      });

      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            cityId: null,
            status: "BUSY",
            isOnline: true,
            isAvailable: false,
          }),
        }),
      );
      expect(presence.setOffline).not.toHaveBeenCalled();
      expect(presence.removeFromGeo).toHaveBeenCalledWith(
        "city-old",
        "driver-1",
      );
      expect(presence.addToGeo).not.toHaveBeenCalled();
    });
  });

  describe("heartbeat", () => {
    it("returns OFFLINE for an offline driver without touching redis", async () => {
      const { prisma, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());

      const result = await service.heartbeat("user-1");

      expect(result).toEqual({ status: "OFFLINE" });
      expect(presence.heartbeat).not.toHaveBeenCalled();
      expect(presence.addToGeo).not.toHaveBeenCalled();
      expect(presence.removeFromGeo).not.toHaveBeenCalled();
    });

    it("refreshes the TTL for an idle driver and refreshes GEO membership", async () => {
      const { prisma, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          cityId: "city-1",
          currentLatitude: new Prisma.Decimal("30.05000000"),
          currentLongitude: new Prisma.Decimal("31.05000000"),
        }),
      );
      presence.heartbeat.mockResolvedValue("IDLE");

      const result = await service.heartbeat("user-1");

      expect(result).toEqual({ status: "IDLE" });
      expect(presence.heartbeat).toHaveBeenCalledWith("driver-1", "IDLE");
      expect(presence.addToGeo).toHaveBeenCalledWith(
        "city-1",
        "driver-1",
        30.05,
        31.05,
      );
      expect(presence.removeFromGeo).not.toHaveBeenCalled();
    });

    it("preserves an OFFERED status and removes the driver from GEO", async () => {
      const { prisma, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          cityId: "city-1",
          currentLatitude: new Prisma.Decimal("30.05000000"),
          currentLongitude: new Prisma.Decimal("31.05000000"),
        }),
      );
      presence.heartbeat.mockResolvedValue("OFFERED");

      const result = await service.heartbeat("user-1");

      expect(result).toEqual({ status: "OFFERED" });
      expect(presence.heartbeat).toHaveBeenCalledWith("driver-1", "IDLE");
      expect(presence.addToGeo).not.toHaveBeenCalled();
      expect(presence.removeFromGeo).toHaveBeenCalledWith("city-1", "driver-1");
    });

    it("preserves a BUSY status and removes the driver from GEO", async () => {
      const { prisma, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          status: "BUSY",
          isOnline: true,
          isAvailable: false,
          cityId: "city-1",
          currentLatitude: new Prisma.Decimal("30.05000000"),
          currentLongitude: new Prisma.Decimal("31.05000000"),
        }),
      );
      presence.heartbeat.mockResolvedValue("BUSY");

      const result = await service.heartbeat("user-1");

      expect(result).toEqual({ status: "BUSY" });
      expect(presence.heartbeat).toHaveBeenCalledWith("driver-1", "BUSY");
      expect(presence.addToGeo).not.toHaveBeenCalled();
      expect(presence.removeFromGeo).toHaveBeenCalledWith("city-1", "driver-1");
    });

    it("removes a driver from GEO when the city is set but coordinates are missing", async () => {
      const { prisma, presence, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          status: "IDLE",
          isOnline: true,
          isAvailable: true,
          cityId: "city-1",
        }),
      );
      presence.heartbeat.mockResolvedValue("IDLE");

      const result = await service.heartbeat("user-1");

      expect(result).toEqual({ status: "IDLE" });
      expect(presence.addToGeo).not.toHaveBeenCalled();
      expect(presence.removeFromGeo).toHaveBeenCalledWith("city-1", "driver-1");
    });
  });

  describe("getRideRequests", () => {
    it("returns nearby open rides sorted by distance to pickup", async () => {
      const { prisma, service } = createService();
      const vehicle = vehicleRow({ approvalStatus: "APPROVED" });
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ isOnline: true, isAvailable: true, vehicle }),
      );
      prisma.ride.findMany.mockResolvedValue([
        rideRow({
          id: "far",
          pickupLatitude: new Prisma.Decimal("30.05000000"),
          pickupLongitude: new Prisma.Decimal("31.00000000"),
        }),
        rideRow({
          id: "near",
          pickupLatitude: new Prisma.Decimal("30.01000000"),
          pickupLongitude: new Prisma.Decimal("31.00000000"),
        }),
        rideRow({
          id: "nearest",
          pickupLatitude: new Prisma.Decimal("30.00500000"),
          pickupLongitude: new Prisma.Decimal("31.00000000"),
        }),
      ]);

      const result = await service.getRideRequests("user-1", {
        latitude: 30,
        longitude: 31,
        radiusKm: 2,
        limit: 20,
      });

      expect(
        result.data.map(
          (ride: { rideId: string; distanceToPickupKm: number }) => ride.rideId,
        ),
      ).toEqual(["nearest", "near"]);
      expect(result.data[0].distanceToPickupKm).toBeLessThan(
        result.data[1].distanceToPickupKm,
      );
      expect(result.meta.total).toBe(2);
    });

    it("hides a ride this driver was shown at the current fare", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          isOnline: true,
          isAvailable: true,
          vehicle: vehicleRow(),
        }),
      );
      prisma.ride.findMany.mockResolvedValue([
        rideRow({
          id: "ride-same",
          status: "REQUESTED",
          driverId: null,
        }),
      ]);
      prisma.rideOffer.findMany.mockResolvedValue([
        { rideId: "ride-same", fareAtOffer: new Prisma.Decimal("96.00") },
      ]);

      const result = await service.getRideRequests("user-1", {
        latitude: 30,
        longitude: 31,
        radiusKm: 5,
        limit: 20,
      });

      expect(result.data).toEqual([]);
    });

    it("shows the ride again when the rider changes the fare", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          isOnline: true,
          isAvailable: true,
          vehicle: vehicleRow(),
        }),
      );
      prisma.ride.findMany.mockResolvedValue([
        rideRow({
          id: "ride-same",
          status: "REQUESTED",
          driverId: null,
          estimatedFare: new Prisma.Decimal("120.00"),
        }),
      ]);
      prisma.rideOffer.findMany.mockResolvedValue([
        { rideId: "ride-same", fareAtOffer: new Prisma.Decimal("96.00") },
      ]);

      const result = await service.getRideRequests("user-1", {
        latitude: 30,
        longitude: 31,
        radiusKm: 5,
        limit: 20,
      });

      expect(result.data[0].rideId).toBe("ride-same");
    });

    it("applies suppression before the result limit", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          isOnline: true,
          isAvailable: true,
          vehicle: vehicleRow(),
        }),
      );
      prisma.ride.findMany.mockResolvedValue([
        rideRow({
          id: "ride-hidden",
          status: "REQUESTED",
          driverId: null,
          pickupLatitude: new Prisma.Decimal("30.00500000"),
        }),
        rideRow({
          id: "ride-visible",
          status: "REQUESTED",
          driverId: null,
          pickupLatitude: new Prisma.Decimal("30.01000000"),
        }),
      ]);
      prisma.rideOffer.findMany.mockResolvedValue([
        { rideId: "ride-hidden", fareAtOffer: new Prisma.Decimal("96.00") },
      ]);

      const result = await service.getRideRequests("user-1", {
        latitude: 30,
        longitude: 31,
        radiusKm: 5,
        limit: 1,
      });

      expect(result.data.map((ride) => ride.rideId)).toEqual(["ride-visible"]);
    });

    it("does not hide a ride suppressed for another driver", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          isOnline: true,
          isAvailable: true,
          vehicle: vehicleRow(),
        }),
      );
      prisma.ride.findMany.mockResolvedValue([
        rideRow({
          id: "ride-other",
          status: "REQUESTED",
          driverId: null,
        }),
      ]);
      prisma.rideOffer.findMany.mockResolvedValue([]);

      const result = await service.getRideRequests("user-1", {
        latitude: 30,
        longitude: 31,
        radiusKm: 5,
        limit: 20,
      });

      expect(result.data[0].rideId).toBe("ride-other");
    });

    it("refuses when the driver is not available", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ isOnline: false, isAvailable: false }),
      );

      await expect(
        service.getRideRequests("user-1", {
          latitude: 30,
          longitude: 31,
          radiusKm: 5,
          limit: 20,
        }),
      ).rejects.toThrow("not available");
    });
  });

  describe("getMyRides", () => {
    it("returns a paginated ride history for the driver", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.ride.findMany.mockResolvedValue([rideRow()]);
      prisma.ride.count.mockResolvedValue(1);

      const result = await service.getMyRides("user-1", {
        page: 1,
        limit: 20,
        sort: "requestedAt:desc",
      });

      expect(result.data).toHaveLength(1);
      expect(result.data[0]).toMatchObject({
        id: "ride-1",
        status: "COMPLETED",
        currency: "EGP",
        finalFare: "98.00",
        arrivedAt: now.toISOString(),
        completedAt: now.toISOString(),
      });
      expect(result.meta).toEqual({
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
      });
    });
  });

  describe("getEarnings", () => {
    it("aggregates payment totals and groups them by day", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.payment.findMany.mockResolvedValue([
        paymentRow({
          id: "p1",
          rideId: "ride-1",
          processedAt: new Date("2026-11-01T08:00:00.000Z"),
        }),
        paymentRow({
          id: "p2",
          rideId: "ride-2",
          amount: new Prisma.Decimal("50.00"),
          commission: new Prisma.Decimal("10.00"),
          driverEarnings: new Prisma.Decimal("40.00"),
          processedAt: new Date("2026-11-01T09:00:00.000Z"),
        }),
        paymentRow({
          id: "p3",
          rideId: "ride-3",
          processedAt: new Date("2026-10-31T09:00:00.000Z"),
        }),
      ]);

      const result = await service.getEarnings("user-1", {
        granularity: "day",
      });

      expect(result.totals).toEqual({
        gross: "250.00",
        commission: "50.00",
        net: "200.00",
        rides: 3,
      });
      expect(result.series).toHaveLength(2);
      expect(result.series[0]).toMatchObject({
        periodStart: "2026-10-31T00:00:00.000Z",
        gross: "100.00",
        commission: "20.00",
        net: "80.00",
        rides: 1,
      });
      expect(result.series[1]).toMatchObject({
        periodStart: "2026-11-01T00:00:00.000Z",
        gross: "150.00",
        commission: "30.00",
        net: "120.00",
        rides: 2,
      });
    });
  });

  describe("getMyRatings", () => {
    it("returns paginated ratings received by the driver", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.ratings.findMany.mockResolvedValue([ratingRow()]);
      prisma.ratings.count.mockResolvedValue(1);

      const result = await service.getMyRatings("user-1", {
        page: 1,
        limit: 20,
      });

      expect(result.data).toEqual([
        {
          id: "rating-1",
          rideId: "ride-1",
          riderId: "rider-1",
          driverId: "driver-1",
          rating: "5.00",
          feedback: "Great ride",
          createdAt: now.toISOString(),
        },
      ]);
      expect(result.meta.total).toBe(1);
    });
  });

  describe("current offer", () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    it("returns the current offer with the full payload", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({
          currentLatitude: new Prisma.Decimal("30.05000000"),
          currentLongitude: new Prisma.Decimal("31.05000000"),
          lastLocationUpdate: now,
        }),
      );
      prisma.rideOffer.findFirst.mockResolvedValue(offerRow());

      const result = await service.getCurrentOffer("user-1");

      expect(result.offer).toEqual({
        rideId: "ride-1",
        fare: "96.00",
        pickup: { latitude: 30, longitude: 31, address: "Pickup" },
        dropoff: { latitude: 30.05, longitude: 31.05, address: "Dropoff" },
        estimatedDistance: "8.40",
        estimatedDuration: 22,
        distanceToPickupKm: Number(haversineKm(30.05, 31.05, 30, 31).toFixed(2)),
        requestedAt: now.toISOString(),
        shownAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 15_000).toISOString(),
      });
      expect(prisma.rideOffer.findFirst).toHaveBeenCalledWith({
        where: {
          driverId: "driver-1",
          resolution: null,
          expiresAt: { gt: expect.any(Date) },
          ride: { status: "REQUESTED", driverId: null },
        },
        orderBy: { shownAt: "desc" },
        include: { ride: true },
      });
    });

    it("returns a null offer when the driver has none", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.rideOffer.findFirst.mockResolvedValue(null);

      await expect(service.getCurrentOffer("user-1")).resolves.toEqual({
        offer: null,
      });
    });

    it("filters expired offers out of the query", async () => {
      jest.useFakeTimers().setSystemTime(now);
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.rideOffer.findFirst.mockResolvedValue(null);

      await expect(service.getCurrentOffer("user-1")).resolves.toEqual({
        offer: null,
      });

      expect(prisma.rideOffer.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            expiresAt: { gt: now },
          }),
        }),
      );
    });

    it("only queries offers whose ride is still REQUESTED and unassigned", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.rideOffer.findFirst.mockResolvedValue(null);

      await expect(service.getCurrentOffer("user-1")).resolves.toEqual({
        offer: null,
      });

      expect(prisma.rideOffer.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            ride: { status: "REQUESTED", driverId: null },
          }),
        }),
      );
    });

    it("does not return an offer addressed to another driver", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.rideOffer.findFirst.mockResolvedValue(null);

      await expect(service.getCurrentOffer("user-1")).resolves.toEqual({
        offer: null,
      });

      expect(prisma.rideOffer.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            driverId: "driver-1",
          }),
        }),
      );
    });

    it("reports zero distance to pickup when the driver has no coordinates", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.rideOffer.findFirst.mockResolvedValue(offerRow());

      const result = await service.getCurrentOffer("user-1");

      expect(result.offer?.distanceToPickupKm).toBe(0);
    });
  });

  describe("getPublicProfile", () => {
    it("returns only safe driver fields", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ vehicle: vehicleRow() }),
      );

      const result = await service.getPublicProfile("driver-1");

      expect(result).toMatchObject({
        id: "driver-1",
        fullName: "Mona Hassan",
        photoUrl: null,
        rating: "4.80",
        totalRides: 10,
        vehicle: {
          make: "Toyota",
          model: "Corolla",
          color: "White",
          plateNumber: "ABC-123",
        },
      });
      expect(result).not.toHaveProperty("email");
      expect(result).not.toHaveProperty("phone");
      expect(result).not.toHaveProperty("licenseNumber");
    });

    it("throws a not-found error for an unknown driver", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(null);

      await expect(service.getPublicProfile("missing")).rejects.toThrow(
        "Driver profile not found",
      );
    });
  });

  describe("getDriverRatings", () => {
    it("returns a paginated public ratings list", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
      prisma.ratings.findMany.mockResolvedValue([ratingRow()]);
      prisma.ratings.count.mockResolvedValue(1);

      const result = await service.getDriverRatings("driver-1", {
        page: 1,
        limit: 20,
      });

      expect(result.data).toHaveLength(1);
      expect(result.meta.totalPages).toBe(1);
    });

    it("throws a not-found error for an unknown driver", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(null);

      await expect(
        service.getDriverRatings("missing", { page: 1, limit: 20 }),
      ).rejects.toThrow("Driver profile not found");
    });
  });
});
