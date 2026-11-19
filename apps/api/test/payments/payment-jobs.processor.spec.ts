import { ConfigService } from "@nestjs/config";
import { Worker } from "bullmq";
import { Prisma } from "../../src/generated/prisma/client";
import {
  PaymentJobsProcessor,
  POST_PAYMENT_QUEUE,
} from "../../src/payments/payment-jobs.processor";

const mockWorkerHandlers: Record<string, (...args: unknown[]) => void> = {};
const mockWorkerClose = jest.fn();

jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

jest.mock("bullmq", () => ({
  Worker: jest.fn().mockImplementation(() => ({
    on: jest.fn((event: string, handler: (...args: unknown[]) => void) => {
      mockWorkerHandlers[event] = handler;
    }),
    close: mockWorkerClose,
  })),
}));

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

const money = (value: string) => new Prisma.Decimal(value);

function paymentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "payment-1",
    rideId: "ride-1",
    riderId: "rider-1",
    driverId: "driver-1",
    attempt: 1,
    amount: money("120.00"),
    currency: "EGP",
    commission: money("24.00"),
    driverEarnings: money("96.00"),
    method: "STRIPE",
    status: "SUCCEEDED",
    stripePaymentIntentId: "pi_1",
    failureReason: null,
    processedAt: new Date("2026-11-18T10:00:00.000Z"),
    createdAt: new Date("2026-11-18T10:00:00.000Z"),
    updatedAt: new Date("2026-11-18T10:00:00.000Z"),
    ...overrides,
  };
}

function job(
  name: string,
  data: Record<string, unknown> = {},
  attemptsMade = 0
) {
  return { id: "job-1", name, data, attemptsMade } as never;
}

function createService(payment = paymentRow()) {
  const prisma = {
    payment: {
      findUnique: jest.fn().mockResolvedValue(payment),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    outboxEvent: { upsert: jest.fn().mockResolvedValue({}) },
    driver: {
      findUnique: jest.fn().mockResolvedValue({ userId: "driver-user-1" }),
    },
    driverEarning: { upsert: jest.fn().mockResolvedValue({}) },
    paymentReceipt: { upsert: jest.fn().mockResolvedValue({}) },
    notification: { upsert: jest.fn().mockResolvedValue({}) },
  };
  const config = { get: jest.fn().mockReturnValue(undefined) };
  const payments = {
    chargeSavedCard: jest.fn().mockResolvedValue(undefined),
  };
  const processor = new PaymentJobsProcessor(
    prisma as never,
    config as unknown as ConfigService,
    payments as never
  );

  return { processor, prisma, payments };
}

describe("PaymentJobsProcessor", () => {
  it("starts a worker on the post-payment queue", async () => {
    const { processor } = createService();

    await processor.onModuleInit();

    expect(Worker).toHaveBeenCalledWith(
      POST_PAYMENT_QUEUE,
      expect.any(Function),
      expect.objectContaining({ connection: expect.any(Object) })
    );
    expect(mockWorkerHandlers.failed).toBeDefined();

    await processor.onModuleDestroy();
    expect(mockWorkerClose).toHaveBeenCalledTimes(1);
  });

  it("marks a charge as failed from the worker's failed hook", async () => {
    const { processor } = createService(paymentRow({ status: "PENDING" }));
    const markChargeFailed = jest
      .spyOn(processor, "markChargeFailed")
      .mockResolvedValue();
    await processor.onModuleInit();

    mockWorkerHandlers.failed(
      {
        id: "job-1",
        name: "payment.charge",
        data: { paymentId: "payment-1", rideId: "ride-1" },
      },
      new Error("card_declined")
    );

    expect(markChargeFailed).toHaveBeenCalledWith(
      "payment-1",
      "card_declined"
    );
  });

  it("upserts driver earnings from the payment", async () => {
    const { processor, prisma } = createService();

    await processor.handle(job("payment.earnings", { paymentId: "payment-1" }));

    expect(prisma.driverEarning.upsert).toHaveBeenCalledTimes(1);
    const args = prisma.driverEarning.upsert.mock.calls[0][0];
    expect(args.where).toEqual({ paymentId: "payment-1" });
    expect(args.create).toMatchObject({
      driverId: "driver-1",
      paymentId: "payment-1",
      rideId: "ride-1",
      currency: "EGP",
    });
    expect(args.create.grossAmount.toFixed(2)).toBe("120.00");
    expect(args.create.commission.toFixed(2)).toBe("24.00");
    expect(args.create.netAmount.toFixed(2)).toBe("96.00");
    expect(args.update).toMatchObject({
      grossAmount: args.create.grossAmount,
      commission: args.create.commission,
      netAmount: args.create.netAmount,
    });
  });

  it("upserts a rider receipt idempotently", async () => {
    const { processor, prisma } = createService();

    await processor.handle(job("payment.receipt", { paymentId: "payment-1" }));
    await processor.handle(job("payment.receipt", { paymentId: "payment-1" }));

    expect(prisma.paymentReceipt.upsert).toHaveBeenCalledTimes(2);
    expect(prisma.paymentReceipt.upsert.mock.calls[0][0]).toMatchObject({
      where: { paymentId: "payment-1" },
      create: {
        paymentId: "payment-1",
        rideId: "ride-1",
        riderId: "rider-1",
        currency: "EGP",
        payload: { paymentId: "payment-1", rideId: "ride-1" },
      },
    });
  });

  it("creates an idempotent rider success notification", async () => {
    const { processor, prisma } = createService();

    await processor.handle(
      job("payment.notify.rider", { paymentId: "payment-1" })
    );

    expect(prisma.notification.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { eventKey: "payment:payment-1:notify-rider" },
        create: expect.objectContaining({
          userId: "rider-1",
          type: "PAYMENT_SUCCEEDED",
          title: "Payment received",
          body: "We received your EGP 120.00 payment for ride ride-1.",
        }),
      })
    );
  });

  it("records driver earnings without promising payout availability", async () => {
    const { processor, prisma } = createService();

    await processor.handle(
      job("payment.notify.driver", { paymentId: "payment-1" })
    );

    expect(prisma.driver.findUnique).toHaveBeenCalledWith({
      where: { id: "driver-1" },
      select: { userId: true },
    });
    expect(prisma.notification.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { eventKey: "payment:payment-1:notify-driver" },
        create: expect.objectContaining({
          userId: "driver-user-1",
          type: "PAYMENT_SUCCEEDED",
          title: "Payment completed",
          body: "Your earnings of EGP 96.00 for ride ride-1 were recorded.",
        }),
      })
    );
  });

  it("creates a rider failure notification for failed payments", async () => {
    const { processor, prisma } = createService(
      paymentRow({ status: "FAILED", failureReason: "card_declined" })
    );

    await processor.handle(
      job("payment.notify.rider-failed", { paymentId: "payment-1" })
    );

    expect(prisma.notification.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { eventKey: "payment:payment-1:notify-rider-failed" },
        create: expect.objectContaining({
          userId: "rider-1",
          type: "PAYMENT_FAILED",
          title: "Payment failed",
          body: "We could not process your EGP 120.00 payment for ride ride-1.",
        }),
      })
    );
  });

  it("charges a saved card through the payments service", async () => {
    const { processor, payments } = createService(
      paymentRow({ status: "PENDING" })
    );

    await processor.handle(
      job(
        "payment.charge",
        { paymentId: "payment-1", rideId: "ride-1" },
        2
      )
    );

    expect(payments.chargeSavedCard).toHaveBeenCalledWith("payment-1", 2);
  });

  it("marks a charge as failed after all retries are exhausted", async () => {
    const { processor, prisma } = createService(
      paymentRow({ status: "PENDING" })
    );

    await processor.markChargeFailed("payment-1", "card_declined");

    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: "payment-1", status: { in: ["PENDING", "PROCESSING"] } },
      data: { status: "FAILED", failureReason: "card_declined" },
    });
  });

  it("queues a rider notification after the charge exhausts retries", async () => {
    const { processor, prisma } = createService(
      paymentRow({ status: "PENDING" })
    );

    await processor.markChargeFailed("payment-1", "card_declined");

    expect(prisma.outboxEvent.upsert).toHaveBeenCalledWith({
      where: { eventKey: "payment:payment-1:notify-rider-failed" },
      create: {
        eventKey: "payment:payment-1:notify-rider-failed",
        type: "payment.notify.rider-failed",
        payload: { paymentId: "payment-1" },
      },
      update: {
        type: "payment.notify.rider-failed",
        payload: { paymentId: "payment-1" },
      },
    });
  });

  it("ignores unknown job names", async () => {
    const { processor, prisma } = createService();

    await processor.handle(job("payment.unknown", { paymentId: "payment-1" }));

    expect(prisma.payment.findUnique).not.toHaveBeenCalled();
    expect(prisma.notification.upsert).not.toHaveBeenCalled();
  });

  it("throws when the payment for a job is missing so BullMQ can retry", async () => {
    const { processor, prisma } = createService();
    prisma.payment.findUnique.mockResolvedValue(null);

    await expect(
      processor.handle(job("payment.earnings", { paymentId: "payment-1" }))
    ).rejects.toThrow("Payment payment-1 not found");
  });
});
