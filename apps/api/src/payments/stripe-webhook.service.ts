import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type Stripe from "stripe";

import { DomainException } from "../common/exceptions/domain.exception";
import type {
  PaymentStatus,
  Prisma,
} from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { canTransition } from "./payment-state";
import {
  StripeConnectService,
  type StripeConnectStatus,
} from "./stripe-connect.service";
import { STRIPE_CLIENT } from "./stripe.provider";
import { StripeCardService } from "./stripe-card.service";

type EventEffect =
  | {
      kind: "payment";
      paymentId?: string;
      intentId?: string;
      status: PaymentStatus;
      failureReason?: string | null;
    }
  | {
      kind: "connect";
      accountId: string;
      status: StripeConnectStatus;
    }
  | {
      kind: "card";
      setupIntent: Stripe.SetupIntent;
    };

interface TransitionResult {
  paymentId: string;
  rideId: string;
  riderId: string;
  driverId: string;
  status: PaymentStatus;
}

@Injectable()
export class StripeWebhookService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STRIPE_CLIENT) private readonly stripe: Stripe,
    private readonly config: ConfigService,
    private readonly realtime: RealtimeGateway,
    private readonly stripeConnect: StripeConnectService,
    private readonly stripeCard: StripeCardService
  ) {}

  async handle(rawBody: Buffer, signature: string): Promise<void> {
    const webhookSecret = this.config.get<string>("STRIPE_WEBHOOK_SECRET");
    if (!webhookSecret) {
      throw new DomainException(
        500,
        "STRIPE_NOT_CONFIGURED",
        "Stripe webhook secret is not configured"
      );
    }

    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(
        rawBody,
        signature,
        webhookSecret
      );
    } catch {
      throw new DomainException(
        400,
        "INVALID_STRIPE_SIGNATURE",
        "Invalid Stripe webhook signature"
      );
    }

    const effect = this.effectFor(event);
    if (!effect) {
      return;
    }

    const result = await this.prisma.$transaction(async (tx) => {
      try {
        await tx.stripeEvent.create({
          data: { id: event.id, type: event.type },
        });
      } catch (error) {
        if (this.isDuplicateEvent(error)) {
          return null;
        }
        throw error;
      }

      if (effect.kind === "connect") {
        await this.stripeConnect.syncAccount(effect.accountId, effect.status);
        return null;
      }

      if (effect.kind === "card") {
        await this.stripeCard.recordSetupIntent(effect.setupIntent, tx);
        return null;
      }

      const where: Prisma.PaymentWhereInput = { OR: [] };
      if (effect.paymentId) {
        where.OR?.push({ id: effect.paymentId });
      }
      if (effect.intentId) {
        where.OR?.push({ stripePaymentIntentId: effect.intentId });
      }
      if (!where.OR?.length) {
        return null;
      }

      const payment = await tx.payment.findFirst({ where });
      if (!payment || !canTransition(payment.status, effect.status)) {
        const refundBeforeSuccess =
          payment &&
          (effect.status === "REFUNDED" ||
            effect.status === "PARTIALLY_REFUNDED") &&
          (payment.status === "PENDING" || payment.status === "PROCESSING");

        if (refundBeforeSuccess) {
          throw new DomainException(
            503,
            "PAYMENT_REFUND_NOT_READY",
            "Payment has not succeeded yet; refund event will be retried"
          );
        }

        return null;
      }

      const data: Prisma.PaymentUpdateInput = { status: effect.status };
      if (effect.status === "SUCCEEDED") {
        data.processedAt = new Date();
      }
      if (effect.failureReason) {
        data.failureReason = effect.failureReason;
      }

      await tx.payment.update({ where: { id: payment.id }, data });

      const outbox = this.outboxFor(payment.id, payment.rideId, effect.status);
      if (outbox.length > 0) {
        await tx.outboxEvent.createMany({ data: outbox, skipDuplicates: true });
      }

      return {
        paymentId: payment.id,
        rideId: payment.rideId,
        riderId: payment.riderId,
        driverId: payment.driverId,
        status: effect.status,
      } satisfies TransitionResult;
    });

    if (result) {
      this.realtime.emitPaymentUpdated(result.riderId, result.driverId, {
        paymentId: result.paymentId,
        rideId: result.rideId,
        status: result.status,
      });
    }
  }

  private effectFor(event: Stripe.Event): EventEffect | null {
    switch (event.type) {
      case "payment_intent.succeeded":
      case "payment_intent.processing":
      case "payment_intent.canceled": {
        const intent = event.data.object as Stripe.PaymentIntent;
        return {
          kind: "payment",
          paymentId: this.readMetadata(intent.metadata, "paymentId"),
          intentId: intent.id,
          status:
            event.type === "payment_intent.succeeded"
              ? "SUCCEEDED"
              : event.type === "payment_intent.processing"
                ? "PROCESSING"
                : "CANCELLED",
        };
      }
      case "payment_intent.payment_failed": {
        const intent = event.data.object as Stripe.PaymentIntent;
        return {
          kind: "payment",
          paymentId: this.readMetadata(intent.metadata, "paymentId"),
          intentId: intent.id,
          status: "FAILED",
          failureReason:
            intent.last_payment_error?.message ?? "Payment failed",
        };
      }
      case "charge.refunded": {
        const charge = event.data.object as Stripe.Charge;
        const intentId =
          typeof charge.payment_intent === "string"
            ? charge.payment_intent
            : charge.payment_intent?.id;
        return {
          kind: "payment",
          intentId,
          status:
            charge.amount_refunded >= charge.amount
              ? "REFUNDED"
              : "PARTIALLY_REFUNDED",
        };
      }
      case "setup_intent.succeeded": {
        const setupIntent = event.data.object as Stripe.SetupIntent;
        const userId = this.readMetadata(setupIntent.metadata, "userId");
        const paymentMethodId =
          typeof setupIntent.payment_method === "string"
            ? setupIntent.payment_method
            : setupIntent.payment_method?.id;

        if (!userId || !paymentMethodId) {
          return null;
        }

        return { kind: "card", setupIntent };
      }
      case "account.updated": {
        const account = event.data.object as Stripe.Account;
        return {
          kind: "connect",
          accountId: account.id,
          status: {
            chargesEnabled: account.charges_enabled ?? false,
            payoutsEnabled: account.payouts_enabled ?? false,
            detailsSubmitted: account.details_submitted ?? false,
          },
        };
      }
      default:
        return null;
    }
  }

  private outboxFor(
    paymentId: string,
    rideId: string,
    status: PaymentStatus
  ): Prisma.OutboxEventCreateManyInput[] {
    const payload = { paymentId, rideId };

    if (status === "SUCCEEDED") {
      return [
        {
          eventKey: `payment:${paymentId}:earnings`,
          type: "payment.earnings",
          payload,
        },
        {
          eventKey: `payment:${paymentId}:receipt`,
          type: "payment.receipt",
          payload,
        },
        {
          eventKey: `payment:${paymentId}:notify-rider`,
          type: "payment.notify.rider",
          payload,
        },
        {
          eventKey: `payment:${paymentId}:notify-driver`,
          type: "payment.notify.driver",
          payload,
        },
      ];
    }

    if (status === "FAILED") {
      return [
        {
          eventKey: `payment:${paymentId}:notify-rider-failed`,
          type: "payment.notify.rider-failed",
          payload,
        },
      ];
    }

    return [];
  }

  private readMetadata(
    metadata: Stripe.Metadata | null | undefined,
    key: string
  ): string | undefined {
    return metadata?.[key];
  }

  private isDuplicateEvent(error: unknown): boolean {
    return (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: unknown }).code === "P2002"
    );
  }
}
