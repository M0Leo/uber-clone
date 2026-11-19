import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Worker, type Job } from "bullmq";

import type { Payment as PaymentRow } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { PaymentsService } from "./payments.service";

export const POST_PAYMENT_QUEUE = "post-payment";

export function createBullConnectionOptions(config: ConfigService) {
  const url = new URL(
    config.get<string>("REDIS_URL") ?? "redis://localhost:6379"
  );

  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password || undefined,
    maxRetriesPerRequest: null,
  };
}

const HANDLED_JOBS = new Set([
  "payment.charge",
  "payment.earnings",
  "payment.receipt",
  "payment.notify.rider",
  "payment.notify.driver",
  "payment.notify.rider-failed",
]);

@Injectable()
export class PaymentJobsProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaymentJobsProcessor.name);
  private worker?: Worker;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly payments: PaymentsService
  ) {}

  onModuleInit(): void {
    this.worker = new Worker(
      POST_PAYMENT_QUEUE,
      (job) => this.handle(job),
      { connection: createBullConnectionOptions(this.config) }
    );

    this.worker.on("failed", (job, error) => {
      this.logger.error(
        `Post-payment job ${job?.id ?? "unknown"} failed: ${error.message}`
      );

      if (job?.name === "payment.charge") {
        const paymentId = (job.data as { paymentId?: string }).paymentId;
        if (paymentId) {
          void this.markChargeFailed(paymentId, error.message).catch((cause) => {
            this.logger.error(
              `Could not mark charge ${paymentId} as failed`,
              cause
            );
          });
        }
      }
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }

  async handle(job: Job): Promise<void> {
    if (!HANDLED_JOBS.has(job.name)) {
      return;
    }

    const paymentId = (job.data as { paymentId?: string }).paymentId;
    if (!paymentId) {
      throw new Error("Post-payment job is missing paymentId");
    }

    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
    });

    if (!payment) {
      throw new Error(`Payment ${paymentId} not found`);
    }

    switch (job.name) {
      case "payment.charge":
        await this.payments.chargeSavedCard(
          payment.id,
          job.attemptsMade ?? 0
        );
        return;
      case "payment.earnings":
        await this.earnings(payment);
        return;
      case "payment.receipt":
        await this.receipt(payment);
        return;
      case "payment.notify.rider":
        await this.riderNotification(payment);
        return;
      case "payment.notify.driver":
        await this.driverNotification(payment);
        return;
      case "payment.notify.rider-failed":
        await this.failedNotification(payment);
        return;
    }
  }

  async markChargeFailed(
    paymentId: string,
    failureReason: string
  ): Promise<void> {
    await this.prisma.payment.updateMany({
      where: { id: paymentId, status: { in: ["PENDING", "PROCESSING"] } },
      data: { status: "FAILED", failureReason },
    });

    const eventKey = `payment:${paymentId}:notify-rider-failed`;
    const payload = { paymentId };
    await this.prisma.outboxEvent.upsert({
      where: { eventKey },
      create: {
        eventKey,
        type: "payment.notify.rider-failed",
        payload,
      },
      update: {
        type: "payment.notify.rider-failed",
        payload,
      },
    });
  }

  private earnings(payment: PaymentRow): Promise<unknown> {
    const data = {
      driverId: payment.driverId,
      paymentId: payment.id,
      rideId: payment.rideId,
      grossAmount: payment.amount,
      commission: payment.commission,
      netAmount: payment.driverEarnings,
      currency: payment.currency,
    };

    return this.prisma.driverEarning.upsert({
      where: { paymentId: payment.id },
      create: data,
      update: data,
    });
  }

  private receipt(payment: PaymentRow): Promise<unknown> {
    const data = {
      paymentId: payment.id,
      rideId: payment.rideId,
      riderId: payment.riderId,
      amount: payment.amount,
      currency: payment.currency,
      payload: { paymentId: payment.id, rideId: payment.rideId },
    };

    return this.prisma.paymentReceipt.upsert({
      where: { paymentId: payment.id },
      create: data,
      update: data,
    });
  }

  private riderNotification(
    payment: PaymentRow
  ): Promise<unknown> {
    return this.notify(
      payment.riderId,
      `payment:${payment.id}:notify-rider`,
      "PAYMENT_SUCCEEDED",
      "Payment received",
      `We received your ${payment.currency} ${payment.amount.toFixed(2)} payment for ride ${payment.rideId}.`
    );
  }

  private async driverNotification(
    payment: PaymentRow
  ): Promise<void> {
    const driver = await this.prisma.driver.findUnique({
      where: { id: payment.driverId },
      select: { userId: true },
    });

    if (!driver) {
      throw new Error(`Driver ${payment.driverId} not found`);
    }

    await this.notify(
      driver.userId,
      `payment:${payment.id}:notify-driver`,
      "PAYMENT_SUCCEEDED",
      "Payment completed",
      `Your earnings of ${payment.currency} ${payment.driverEarnings.toFixed(2)} for ride ${payment.rideId} were recorded.`
    );
  }

  private failedNotification(
    payment: PaymentRow
  ): Promise<unknown> {
    return this.notify(
      payment.riderId,
      `payment:${payment.id}:notify-rider-failed`,
      "PAYMENT_FAILED",
      "Payment failed",
      `We could not process your ${payment.currency} ${payment.amount.toFixed(2)} payment for ride ${payment.rideId}.`
    );
  }

  private notify(
    userId: string,
    eventKey: string,
    type: "PAYMENT_SUCCEEDED" | "PAYMENT_FAILED",
    title: string,
    body: string
  ): Promise<unknown> {
    return this.prisma.notification.upsert({
      where: { eventKey },
      create: { eventKey, userId, type, title, body },
      update: { title, body },
    });
  }

}
