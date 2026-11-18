import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Queue } from "bullmq";

import type { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { PAYMENT_QUEUE } from "./payments.types";

type OutboxRow = {
  id: string;
  type: string;
  payload: Prisma.JsonValue;
  attempts: number;
};

const BATCH_SIZE = 20;
const BACKOFF_DELAY_MS = 5000;

@Injectable()
export class OutboxDispatcherService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxDispatcherService.name);
  private readonly pollMs: number;
  private readonly maxAttempts: number;
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(PAYMENT_QUEUE) private readonly queue: Queue,
    private readonly config: ConfigService
  ) {
    this.pollMs = Number(config.get("PAYMENTS_OUTBOX_POLL_MS") ?? 1000);
    this.maxAttempts = Number(config.get("PAYMENTS_JOB_ATTEMPTS") ?? 5);
  }

  onModuleInit(): void {
    void this.prisma.outboxEvent
      .updateMany({
        where: { status: "PROCESSING" },
        data: { status: "PENDING", availableAt: new Date() },
      })
      .catch((error) => {
        this.logger.error("Failed to recover stale outbox events", error);
      });

    this.timer = setInterval(() => {
      void this.dispatchPending().catch((error) => {
        this.logger.error("Outbox dispatch failed", error);
      });
    }, this.pollMs);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }

    await this.queue.close();
  }

  async dispatchPending(): Promise<void> {
    const events = await this.prisma.outboxEvent.findMany({
      where: { status: "PENDING", availableAt: { lte: new Date() } },
      orderBy: { availableAt: "asc" },
      take: BATCH_SIZE,
    });

    if (events.length === 0) {
      return;
    }

    const claimed = await this.prisma.outboxEvent.updateMany({
      where: { id: { in: events.map((event) => event.id) }, status: "PENDING" },
      data: { status: "PROCESSING" },
    });

    if (claimed.count === 0) {
      return;
    }

    for (const event of events) {
      if (event.attempts >= this.maxAttempts) {
        await this.markFailed(event);
        continue;
      }

      try {
        await this.queue.add(event.type, event.payload, {
          jobId: event.id,
          attempts: this.maxAttempts - event.attempts,
          backoff: { type: "exponential", delay: BACKOFF_DELAY_MS },
        });
        await this.markPublished(event);
      } catch (error) {
        await this.retry(event, error);
      }
    }
  }

  private markPublished(event: OutboxRow): Promise<unknown> {
    return this.prisma.outboxEvent.update({
      where: { id: event.id },
      data: { status: "PUBLISHED", publishedAt: new Date() },
    });
  }

  private markFailed(event: OutboxRow): Promise<unknown> {
    return this.prisma.outboxEvent.update({
      where: { id: event.id },
      data: {
        status: "FAILED",
        attempts: event.attempts,
        lastError: "Outbox event attempt limit reached",
      },
    });
  }

  private retry(event: OutboxRow, error: unknown): Promise<unknown> {
    const attempts = event.attempts + 1;
    const delay = BACKOFF_DELAY_MS * 2 ** event.attempts;

    return this.prisma.outboxEvent.update({
      where: { id: event.id },
      data: {
        status: attempts >= this.maxAttempts ? "FAILED" : "PENDING",
        attempts,
        lastError: this.errorMessage(error),
        availableAt: new Date(Date.now() + delay),
      },
    });
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
