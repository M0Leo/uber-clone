import { Prisma } from "../../src/generated/prisma/client";
import { DriversService } from "../../src/drivers/drivers.service";

// The service only needs the PrismaService type at runtime for Nest metadata.
// Mock it so unit tests don't load the real database/config module.
jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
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

function createPrismaMock() {
  return {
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
    },
    payment: {
      findMany: jest.fn(),
    },
    ratings: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
  };
}

function createService() {
  const prisma = createPrismaMock();
  const service = new DriversService(prisma as never);
  return { prisma, service };
}

describe("DriversService", () => {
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

  describe("updateStatus", () => {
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

    it("goes online when the vehicle is approved", async () => {
      const { prisma, service } = createService();
      const vehicle = vehicleRow({ approvalStatus: "APPROVED" });
      prisma.driver.findUnique.mockResolvedValue(driverRow({ vehicle }));
      prisma.ride.count.mockResolvedValue(0);
      prisma.driver.update.mockResolvedValue(
        driverRow({ isOnline: true, isAvailable: false, vehicle }),
      );

      const result = await service.updateStatus("user-1", { isOnline: true });

      expect(result).toMatchObject({
        status: "BUSY",
        isOnline: true,
        isAvailable: false,
      });
      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { isOnline: true, isAvailable: false, status: "BUSY" },
        }),
      );
    });

    it("forces availability off when going offline", async () => {
      const { prisma, service } = createService();
      const vehicle = vehicleRow({ approvalStatus: "APPROVED" });
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ isOnline: true, isAvailable: true, vehicle }),
      );
      prisma.ride.count.mockResolvedValue(0);
      prisma.driver.update.mockResolvedValue(
        driverRow({ isOnline: false, isAvailable: false, vehicle }),
      );

      await service.updateStatus("user-1", { isOnline: false });

      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { isOnline: false, isAvailable: false, status: "OFFLINE" },
        }),
      );
    });

    it("forces availability off while an active ride exists", async () => {
      const { prisma, service } = createService();
      const vehicle = vehicleRow({ approvalStatus: "APPROVED" });
      prisma.driver.findUnique.mockResolvedValue(
        driverRow({ isOnline: true, isAvailable: false, vehicle }),
      );
      prisma.ride.count.mockResolvedValue(1);
      prisma.driver.update.mockResolvedValue(
        driverRow({ isOnline: true, isAvailable: false, vehicle }),
      );

      await service.updateStatus("user-1", { isAvailable: true });

      expect(prisma.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { isOnline: true, isAvailable: false, status: "BUSY" },
        }),
      );
    });
  });

  describe("updateLocation", () => {
    it("stores the coordinates and returns them with a timestamp", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(driverRow());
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
