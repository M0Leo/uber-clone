import { VehiclesService } from "../../src/vehicles/vehicles.service";

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

const now = new Date("2026-11-02T10:00:00.000Z");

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

function createPrismaMock() {
  return {
    driver: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    vehicle: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    ride: {
      count: jest.fn(),
    },
    $transaction: jest.fn((operations: Promise<unknown>[]) =>
      Promise.all(operations),
    ),
  };
}

function createService() {
  const prisma = createPrismaMock();
  const service = new VehiclesService(prisma as never);
  return { prisma, service };
}

async function expectDomainError(
  promise: Promise<unknown>,
  code: string,
  message: string,
): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    response: expect.objectContaining({ code, message }),
  });
}

describe("VehiclesService", () => {
  describe("createVehicle", () => {
    it("creates a pending vehicle for the authenticated driver", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
      prisma.vehicle.findUnique.mockResolvedValue(null);
      prisma.vehicle.create.mockResolvedValue(
        vehicleRow({ approvalStatus: "PENDING" }),
      );

      const result = await service.createVehicle("user-1", {
        make: "Toyota",
        model: "Corolla",
        color: "White",
        plateNumber: "ABC-123",
      });

      expect(result).toEqual({
        id: "vehicle-1",
        driverId: "driver-1",
        make: "Toyota",
        model: "Corolla",
        color: "White",
        plateNumber: "ABC-123",
        approvalStatus: "PENDING",
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      });
      expect(prisma.driver.findUnique).toHaveBeenCalledWith({
        where: { userId: "user-1" },
        select: { id: true },
      });
      expect(prisma.vehicle.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            driverId: "driver-1",
            make: "Toyota",
            model: "Corolla",
            color: "White",
            plateNumber: "ABC-123",
            approvalStatus: "PENDING",
          },
        }),
      );
    });

    it("rejects a second vehicle for the same driver", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
      prisma.vehicle.findUnique.mockResolvedValue({ id: "vehicle-1" });

      await expectDomainError(
        service.createVehicle("user-1", {
          make: "Toyota",
          model: "Corolla",
          color: "White",
          plateNumber: "ABC-123",
        }),
        "VEHICLE_EXISTS",
        "Driver already has a vehicle",
      );
      expect(prisma.vehicle.create).not.toHaveBeenCalled();
    });

    it("rejects a plate number that is already registered", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
      prisma.vehicle.findUnique.mockResolvedValue(null);
      prisma.vehicle.create.mockRejectedValue({
        code: "P2002",
        meta: { target: ["plateNumber"] },
      });

      await expectDomainError(
        service.createVehicle("user-1", {
          make: "Toyota",
          model: "Corolla",
          color: "White",
          plateNumber: "ABC-123",
        }),
        "PLATE_TAKEN",
        "Plate number already registered",
      );
    });

    it("requires a driver profile", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(null);

      await expectDomainError(
        service.createVehicle("user-1", {
          make: "Toyota",
          model: "Corolla",
          color: "White",
          plateNumber: "ABC-123",
        }),
        "DRIVER_PROFILE_NOT_FOUND",
        "Driver profile not found",
      );
    });
  });

  describe("getVehicle", () => {
    it("returns the authenticated driver's vehicle", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
      prisma.vehicle.findUnique.mockResolvedValue(vehicleRow());

      const result = await service.getVehicle("user-1");

      expect(result).toMatchObject({
        id: "vehicle-1",
        driverId: "driver-1",
        plateNumber: "ABC-123",
        approvalStatus: "APPROVED",
      });
      expect(prisma.vehicle.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { driverId: "driver-1" } }),
      );
    });

    it("throws not found when the driver has no vehicle", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
      prisma.vehicle.findUnique.mockResolvedValue(null);

      await expectDomainError(
        service.getVehicle("user-1"),
        "VEHICLE_NOT_FOUND",
        "Vehicle not found",
      );
    });

    it("requires a driver profile", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue(null);

      await expectDomainError(
        service.getVehicle("user-1"),
        "DRIVER_PROFILE_NOT_FOUND",
        "Driver profile not found",
      );
    });
  });

  describe("updateVehicle", () => {
    it("updates the vehicle, resets approval, and forces the driver offline", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
      prisma.vehicle.findUnique.mockResolvedValue({ id: "vehicle-1" });
      prisma.ride.count.mockResolvedValue(0);
      prisma.vehicle.update.mockResolvedValue(
        vehicleRow({ model: "Camry", approvalStatus: "PENDING" }),
      );
      prisma.driver.update.mockResolvedValue({});

      const result = await service.updateVehicle("user-1", {
        model: "Camry",
      });

      expect(result.model).toBe("Camry");
      expect(result.approvalStatus).toBe("PENDING");
      expect(prisma.vehicle.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { driverId: "driver-1" },
          data: { model: "Camry", approvalStatus: "PENDING" },
        }),
      );
      expect(prisma.driver.update).toHaveBeenCalledWith({
        where: { id: "driver-1" },
        data: { isOnline: false, isAvailable: false, status: "OFFLINE" },
      });
      expect(prisma.$transaction).toHaveBeenCalled();
    });

    it("refuses to change the vehicle during an active ride", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
      prisma.vehicle.findUnique.mockResolvedValue({ id: "vehicle-1" });
      prisma.ride.count.mockResolvedValue(1);

      await expectDomainError(
        service.updateVehicle("user-1", { color: "Black" }),
        "DRIVER_HAS_ACTIVE_RIDE",
        "Cannot change vehicle during an active ride",
      );
      expect(prisma.vehicle.update).not.toHaveBeenCalled();
      expect(prisma.driver.update).not.toHaveBeenCalled();
    });

    it("rejects a plate number that is already registered", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
      prisma.vehicle.findUnique.mockResolvedValue({ id: "vehicle-1" });
      prisma.ride.count.mockResolvedValue(0);
      prisma.vehicle.update.mockRejectedValue({
        code: "P2002",
        meta: { target: ["plateNumber"] },
      });
      prisma.driver.update.mockResolvedValue({});

      await expectDomainError(
        service.updateVehicle("user-1", { plateNumber: "XYZ-999" }),
        "PLATE_TAKEN",
        "Plate number already registered",
      );
    });

    it("throws not found when the driver has no vehicle", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
      prisma.vehicle.findUnique.mockResolvedValue(null);

      await expectDomainError(
        service.updateVehicle("user-1", { color: "Black" }),
        "VEHICLE_NOT_FOUND",
        "Vehicle not found",
      );
    });
  });

  describe("approveVehicleForDevelopment", () => {
    it("approves the driver's vehicle without admin tooling", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
      prisma.vehicle.findUnique.mockResolvedValue({
        id: "vehicle-1",
        approvalStatus: "PENDING",
      });
      prisma.vehicle.update.mockResolvedValue(
        vehicleRow({ approvalStatus: "APPROVED" }),
      );

      const result = await service.approveVehicleForDevelopment("user-1");

      expect(result.approvalStatus).toBe("APPROVED");
      expect(prisma.vehicle.update).toHaveBeenCalledWith({
        where: { driverId: "driver-1" },
        data: { approvalStatus: "APPROVED" },
      });
    });

    it("throws not found when the driver has no vehicle", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
      prisma.vehicle.findUnique.mockResolvedValue(null);

      await expectDomainError(
        service.approveVehicleForDevelopment("user-1"),
        "VEHICLE_NOT_FOUND",
        "Vehicle not found",
      );
    });
  });

  describe("deleteVehicle", () => {
    it("removes the vehicle and forces the driver offline", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
      prisma.vehicle.findUnique.mockResolvedValue({ id: "vehicle-1" });
      prisma.ride.count.mockResolvedValue(0);
      prisma.vehicle.delete.mockResolvedValue(vehicleRow());
      prisma.driver.update.mockResolvedValue({});

      await service.deleteVehicle("user-1");

      expect(prisma.vehicle.delete).toHaveBeenCalledWith({
        where: { driverId: "driver-1" },
      });
      expect(prisma.driver.update).toHaveBeenCalledWith({
        where: { id: "driver-1" },
        data: { isOnline: false, isAvailable: false, status: "OFFLINE" },
      });
      expect(prisma.$transaction).toHaveBeenCalled();
    });

    it("refuses to remove the vehicle during an active ride", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
      prisma.vehicle.findUnique.mockResolvedValue({ id: "vehicle-1" });
      prisma.ride.count.mockResolvedValue(1);

      await expectDomainError(
        service.deleteVehicle("user-1"),
        "DRIVER_HAS_ACTIVE_RIDE",
        "Cannot change vehicle during an active ride",
      );
      expect(prisma.vehicle.delete).not.toHaveBeenCalled();
      expect(prisma.driver.update).not.toHaveBeenCalled();
    });

    it("throws not found when the driver has no vehicle", async () => {
      const { prisma, service } = createService();
      prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
      prisma.vehicle.findUnique.mockResolvedValue(null);

      await expectDomainError(
        service.deleteVehicle("user-1"),
        "VEHICLE_NOT_FOUND",
        "Vehicle not found",
      );
    });
  });
});
