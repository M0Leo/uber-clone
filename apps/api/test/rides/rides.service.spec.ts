import { Prisma } from "../../src/generated/prisma/client";
import { RidesService } from "../../src/rides/rides.service";

jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

const now = new Date("2026-11-04T12:00:00.000Z");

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
  return {
    id: "driver-1",
    userId: "user-1",
    licenseNumber: "LIC-123",
    isOnline: true,
    isAvailable: true,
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
    estimatedDistance: new Prisma.Decimal("8.40"),
    estimatedDuration: 22,
    estimatedFare: new Prisma.Decimal("96.00"),
    actualDistance: null,
    actualDuration: null,
    finalFare: null,
    surgeMultiplier: new Prisma.Decimal("1.00"),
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
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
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
    },
    driver: {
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
  const service = new RidesService(
    prisma as never,
    config as never,
    routing as never,
  );

  return { prisma, tx, service };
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
};

function driverActions(service: RidesService): DriverActions {
  return service as unknown as DriverActions;
}

async function expectDomainError(
  promise: Promise<unknown>,
  code: string,
): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    response: expect.objectContaining({ code }),
  });
}

describe("RidesService driver actions", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  describe("acceptRide", () => {
    it("claims an open ride and makes the driver unavailable", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.driver.updateMany.mockResolvedValue({ count: 1 });
      tx.ride.findFirst.mockResolvedValue(null);
      tx.ride.findUnique.mockResolvedValue(
        rideRow({
          status: "REQUESTED",
          driverId: null,
          acceptedAt: null,
          driver: null,
        }),
      );
      tx.ride.updateMany.mockResolvedValue({ count: 1 });
      tx.ride.findUniqueOrThrow.mockResolvedValue(rideRow());

      const result = await driverActions(service).acceptRide(
        "user-1",
        "ride-1",
      );

      expect(result).toMatchObject({
        id: "ride-1",
        status: "ACCEPTED",
        driverId: "driver-1",
        acceptedAt: now.toISOString(),
      });
      expect(tx.driver.updateMany).toHaveBeenCalledWith({
        where: { id: "driver-1", isOnline: true, isAvailable: true },
        data: { isAvailable: false },
      });
      expect(tx.ride.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: "ride-1",
            status: "REQUESTED",
            driverId: null,
          }),
          data: expect.objectContaining({
            driverId: "driver-1",
            status: "ACCEPTED",
          }),
        }),
      );
    });

    it("rejects an unavailable driver", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(
        driverRow({ isAvailable: false }),
      );

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1"),
        "DRIVER_NOT_AVAILABLE",
      );
      expect(tx.ride.updateMany).not.toHaveBeenCalled();
    });

    it("rejects a driver without an approved vehicle", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(
        driverRow({ vehicle: vehicleRow({ approvalStatus: "PENDING" }) }),
      );

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1"),
        "DRIVER_NOT_AVAILABLE",
      );
      expect(tx.ride.updateMany).not.toHaveBeenCalled();
    });

    it("rejects a driver who already has an active ride", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.driver.updateMany.mockResolvedValue({ count: 1 });
      tx.ride.findFirst.mockResolvedValue({ id: "active-ride" });

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1"),
        "DRIVER_NOT_AVAILABLE",
      );
      expect(tx.ride.updateMany).not.toHaveBeenCalled();
    });

    it("reports a lost race when another driver claims the ride first", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.driver.updateMany.mockResolvedValue({ count: 1 });
      tx.ride.findFirst.mockResolvedValue(null);
      tx.ride.findUnique.mockResolvedValue(
        rideRow({
          status: "REQUESTED",
          driverId: null,
          acceptedAt: null,
          driver: null,
        }),
      );
      tx.ride.updateMany.mockResolvedValue({ count: 0 });

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1"),
        "RIDE_NOT_AVAILABLE",
      );
      expect(tx.ride.findUniqueOrThrow).not.toHaveBeenCalled();
    });

    it("rejects an accept after the offer deadline", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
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

    it("rejects an accept when the fare changed", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
      );
      tx.rideOffer.findUnique.mockResolvedValue(offerRow());

      await expectDomainError(
        driverActions(service).acceptRide("user-1", "ride-1", 90),
        "RIDE_OFFER_CHANGED",
      );
      expect(tx.ride.updateMany).not.toHaveBeenCalled();
    });

    it("rejects an already resolved offer", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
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

    it("marks the offer accepted on a successful accept", async () => {
      jest.useFakeTimers().setSystemTime(now);
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
      );
      tx.rideOffer.findUnique.mockResolvedValue(offerRow());
      tx.driver.updateMany.mockResolvedValue({ count: 1 });
      tx.ride.findFirst.mockResolvedValue(null);
      tx.ride.updateMany.mockResolvedValue({ count: 1 });
      tx.ride.findUniqueOrThrow.mockResolvedValue(rideRow());

      await driverActions(service).acceptRide("user-1", "ride-1", 96);

      expect(tx.rideOffer.update).toHaveBeenCalledWith({
        where: { id: "offer-1" },
        data: { resolution: "ACCEPTED", resolvedAt: expect.any(Date) },
      });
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

      const result = await driverActions(service).openOffer(
        "user-1",
        "ride-1",
      );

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

      const result = await driverActions(service).openOffer(
        "user-1",
        "ride-1",
      );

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

      const result = await driverActions(service).openOffer(
        "user-1",
        "ride-1",
      );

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

    it("marks a rejected offer as resolved", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(driverRow());
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
      );
      tx.rideOffer.findUnique.mockResolvedValue(offerRow());

      await driverActions(service).declineOffer(
        "user-1",
        "ride-1",
        "REJECTED",
      );

      expect(tx.rideOffer.update).toHaveBeenCalledWith({
        where: { id: "offer-1" },
        data: { resolution: "REJECTED", resolvedAt: expect.any(Date) },
      });
    });

    it("does not hide a newer fare when declining an old offer", async () => {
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

      await driverActions(service).declineOffer(
        "user-1",
        "ride-1",
        "REJECTED",
      );

      expect(tx.rideOffer.update).not.toHaveBeenCalled();
    });

    it("lets an offline driver decline an offer", async () => {
      const { tx, service } = createService();
      tx.driver.findUnique.mockResolvedValue(
        driverRow({ isOnline: false, isAvailable: false }),
      );
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ status: "REQUESTED", driverId: null, acceptedAt: null }),
      );
      tx.rideOffer.findUnique.mockResolvedValue(offerRow());

      await driverActions(service).declineOffer(
        "user-1",
        "ride-1",
        "EXPIRED",
      );

      expect(tx.rideOffer.update).toHaveBeenCalledWith({
        where: { id: "offer-1" },
        data: { resolution: "EXPIRED", resolvedAt: expect.any(Date) },
      });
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

      const result = await driverActions(service).startRide(
        "user-1",
        "ride-1",
      );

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
      tx.ride.findUnique.mockResolvedValue(
        rideRow({ driverId: "driver-2" }),
      );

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
    it("completes the trip, creates a pending payment, and restores availability", async () => {
      const { tx, service } = createService();
      const inProgressRide = rideRow({
        status: "IN_PROGRESS",
        startedAt: now,
      });
      const payment = paymentRow();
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
        status: "PENDING",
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
            status: "PENDING",
          }),
        }),
      );
      expect(tx.driver.update).toHaveBeenCalledWith({
        where: { id: "driver-1" },
        data: {
          totalRides: { increment: 1 },
          isAvailable: true,
        },
      });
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
});
