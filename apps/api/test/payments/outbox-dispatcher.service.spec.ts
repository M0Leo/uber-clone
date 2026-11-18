import { ConfigService } from "@nestjs/config";

import { OutboxDispatcherService } from "../../src/payments/outbox-dispatcher.service";
import { PAYMENT_QUEUE } from "../../src/payments/payments.types";

jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

function outboxRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "event-1",
    eventKey: "payment:payment-1:receipt",
    type: "payment.receipt",
    payload: { paymentId: "payment-1", rideId: "ride-1" },
    status: "PENDING",
    attempts: 0,
    availableAt: new Date("2026-11-18T10:00:00.000Z"),
    lastError: null,
    publishedAt: null,
    createdAt: new Date("2026-11-18T10:00:00.000Z"),
    updatedAt: new Date("2026-11-18T10:00:00.000Z"),
    ...overrides,
  };
}

function createService(events: ReturnType<typeof outboxRow>[] = [outboxRow()]) {
  const prisma = {
    outboxEvent: {
      findMany: jest.fn().mockResolvedValue(events),
      updateMany: jest.fn().mockResolvedValue({ count: events.length }),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  const queue = {
    add: jest.fn().mockResolvedValue({ id: "job-1" }),
    close: jest.fn().mockResolvedValue(undefined),
  };
  const config = {
    get: jest.fn((key: string) => {
      if (key === "PAYMENTS_OUTBOX_POLL_MS") return 1000;
      if (key === "PAYMENTS_JOB_ATTEMPTS") return 5;
      return undefined;
    }),
  };
  const service = new OutboxDispatcherService(
    prisma as never,
    queue as never,
    config as unknown as ConfigService
  );

  return { service, prisma, queue, config };
}

describe("OutboxDispatcherService", () => {
  it("claims and publishes pending events", async () => {
    const { service, prisma, queue } = createService();

    await service.dispatchPending();

    expect(prisma.outboxEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: "PENDING",
          availableAt: { lte: expect.any(Date) },
        },
        orderBy: { availableAt: "asc" },
        take: 20,
      })
    );
    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["event-1"] }, status: "PENDING" },
      data: { status: "PROCESSING" },
    });
    expect(queue.add).toHaveBeenCalledWith(
      "payment.receipt",
      { paymentId: "payment-1", rideId: "ride-1" },
      expect.objectContaining({
        jobId: "event-1",
        attempts: 5,
        backoff: { type: "exponential", delay: 5000 },
      })
    );
    expect(prisma.outboxEvent.update).toHaveBeenCalledWith({
      where: { id: "event-1" },
      data: { status: "PUBLISHED", publishedAt: expect.any(Date) },
    });
  });

  it("returns failed publishes to pending with backoff", async () => {
    const { service, prisma, queue } = createService();
    queue.add.mockRejectedValue(new Error("redis down"));

    await service.dispatchPending();

    expect(prisma.outboxEvent.update).toHaveBeenCalledWith({
      where: { id: "event-1" },
      data: expect.objectContaining({
        status: "PENDING",
        attempts: 1,
        lastError: "redis down",
        availableAt: expect.any(Date),
      }),
    });
  });

  it("stops retrying events that exhausted their attempts", async () => {
    const { service, prisma, queue } = createService([
      outboxRow({ attempts: 5 }),
    ]);

    await service.dispatchPending();

    expect(queue.add).not.toHaveBeenCalled();
    expect(prisma.outboxEvent.update).toHaveBeenCalledWith({
      where: { id: "event-1" },
      data: expect.objectContaining({ status: "FAILED", attempts: 5 }),
    });
  });

  it("recovers stale processing rows on startup", async () => {
    const { service, prisma } = createService([]);

    await service.onModuleInit();
    await service.onModuleDestroy();

    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledWith({
      where: { status: "PROCESSING" },
      data: { status: "PENDING", availableAt: expect.any(Date) },
    });
  });
});
