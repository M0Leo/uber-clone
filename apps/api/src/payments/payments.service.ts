import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type Stripe from "stripe";

import { DomainException } from "../common/exceptions/domain.exception";
import {
  driverRideInclude,
  type DriverRideRow,
} from "../drivers/driver.select";
import { mapPayment, mapRide } from "../drivers/driver.mapper";
import type { Payment, Ride } from "../drivers/drivers.types";
import type { PaymentStatus as PrismaPaymentStatus } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { readCommissionRate } from "../rides/pricing";
import type {
  CreatePaymentResponse,
  PendingPaymentResponse,
  SavedCardResponse,
} from "./payments.types";
import { STRIPE_CLIENT } from "./stripe.provider";
import { StripeCardService } from "./stripe-card.service";
import { StripeConnectService } from "./stripe-connect.service";

const RETRYABLE_STATUSES: PrismaPaymentStatus[] = ["FAILED", "CANCELLED"];
const PAID_STATUSES: PrismaPaymentStatus[] = [
  "SUCCEEDED",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
];
const ACTIONABLE_STATUSES: PrismaPaymentStatus[] = [
  "PENDING",
  "PROCESSING",
  ...RETRYABLE_STATUSES,
];

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STRIPE_CLIENT) private readonly stripe: Stripe,
    private readonly config: ConfigService,
    private readonly stripeConnect: StripeConnectService,
    private readonly stripeCards: StripeCardService
  ) {}

  async verifySetupIntent(
    userId: string,
    setupIntentId: string
  ): Promise<SavedCardResponse> {
    return this.stripeCards.verifySetupIntent(userId, setupIntentId);
  }

  async createIntent(
    userId: string,
    rideId: string
  ): Promise<CreatePaymentResponse> {
    return this.prisma.$transaction(async (tx) => {
      const ride = await tx.ride.findFirst({
        where: {
          id: rideId,
          riderId: userId,
          status: "COMPLETED",
          paymentMethod: "STRIPE",
        },
        include: { payments: { orderBy: { attempt: "desc" } } },
      });

      if (!ride || !ride.driverId) {
        throw this.notAllowed();
      }

      const latest = ride.payments[0];

      if (latest && PAID_STATUSES.includes(latest.status)) {
        throw this.notAllowed();
      }

      let payment = latest;

      if (!payment || RETRYABLE_STATUSES.includes(payment.status)) {
        const amount = ride.finalFare ?? ride.estimatedFare;
        const commission = amount
          .mul(readCommissionRate(this.config))
          .toDecimalPlaces(2);

        payment = await tx.payment.create({
          data: {
            rideId,
            riderId: userId,
            driverId: ride.driverId,
            attempt: (latest?.attempt ?? 0) + 1,
            amount,
            currency: ride.currency,
            commission,
            driverEarnings: amount.minus(commission),
            method: "STRIPE",
            status: "PENDING",
            stripePaymentIntentId: null,
          },
        });
      }

      let clientSecret: string;

      if (payment.stripePaymentIntentId) {
        const intent = await this.stripe.paymentIntents.retrieve(
          payment.stripePaymentIntentId
        );
        clientSecret = this.requireClientSecret(intent.client_secret);
      } else {
        const connectStatus = await this.stripeConnect.getStatus(ride.driverId);
        const destination =
          connectStatus.onboarded && connectStatus.accountId
            ? {
                transfer_data: { destination: connectStatus.accountId },
                application_fee_amount: this.toMinorUnits(payment.commission),
              }
            : {};

        const savedCard = await this.stripeCards.getChargeCard(userId);
        const baseParams = {
          amount: this.toMinorUnits(payment.amount),
          currency: payment.currency.toLowerCase(),
          metadata: {
            paymentId: payment.id,
            rideId,
            attempt: String(payment.attempt),
          },
          ...destination,
        };

        let intent: Stripe.PaymentIntent;

        try {
          intent = await this.stripe.paymentIntents.create(
            {
              ...baseParams,
              ...(savedCard
                ? {
                    customer: savedCard.customerId,
                    payment_method: savedCard.paymentMethodId,
                    confirm: true,
                    off_session: true,
                  }
                : {}),
            },
            { idempotencyKey: `${rideId}:${payment.attempt}` }
          );
        } catch (error) {
          if (!savedCard || !this.isCardError(error)) {
            throw error;
          }

          intent = await this.stripe.paymentIntents.create(baseParams, {
            idempotencyKey: `${rideId}:${payment.attempt}:fallback`,
          });
        }

        await tx.payment.update({
          where: { id: payment.id },
          data: { stripePaymentIntentId: intent.id },
        });
        clientSecret = this.requireClientSecret(intent.client_secret);
      }

      const publishableKey = this.config.get<string>("STRIPE_PUBLISHABLE_KEY");
      if (!publishableKey) {
        throw new DomainException(
          500,
          "STRIPE_NOT_CONFIGURED",
          "Stripe is not configured"
        );
      }

      return {
        paymentId: payment.id,
        rideId,
        attempt: payment.attempt,
        amount: payment.amount.toFixed(2),
        currency: payment.currency,
        status: payment.status,
        clientSecret,
        publishableKey,
      };
    });
  }

  async chargeSavedCard(
    paymentId: string,
    retryAttempt: number
  ): Promise<void> {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: { ride: true },
    });

    if (!payment) {
      throw new Error(`Payment ${paymentId} not found`);
    }

    if (payment.method !== "STRIPE" || PAID_STATUSES.includes(payment.status)) {
      return;
    }

    const savedCard = await this.stripeCards.getChargeCard(payment.riderId);
    if (!savedCard) {
      throw new Error("No saved card is available for automatic payment");
    }

    const connectStatus = await this.stripeConnect.getStatus(payment.driverId);
    const destination =
      connectStatus.onboarded && connectStatus.accountId
        ? {
            transfer_data: { destination: connectStatus.accountId },
            application_fee_amount: this.toMinorUnits(payment.commission),
          }
        : {};

    const intent = await this.stripe.paymentIntents.create(
      {
        amount: this.toMinorUnits(payment.amount),
        currency: payment.currency.toLowerCase(),
        customer: savedCard.customerId,
        payment_method: savedCard.paymentMethodId,
        confirm: true,
        off_session: true,
        metadata: {
          paymentId: payment.id,
          rideId: payment.rideId,
          attempt: String(payment.attempt),
          retry: String(retryAttempt),
        },
        ...destination,
      },
      {
        idempotencyKey: `${payment.rideId}:${payment.attempt}:charge:${retryAttempt}`,
      }
    );

    await this.prisma.payment.update({
      where: { id: payment.id },
      data: { stripePaymentIntentId: intent.id },
    });
  }

  async getPayment(userId: string, paymentId: string): Promise<Payment> {
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, riderId: userId },
    });

    if (!payment) {
      throw new DomainException(
        404,
        "PAYMENT_NOT_FOUND",
        "Payment not found"
      );
    }

    return mapPayment(payment);
  }

  async getPendingPayment(userId: string): Promise<PendingPaymentResponse> {
    const payment = await this.prisma.payment.findFirst({
      where: {
        riderId: userId,
        method: "STRIPE",
        status: { in: ACTIONABLE_STATUSES },
      },
      orderBy: [{ createdAt: "desc" }, { attempt: "desc" }],
      include: { ride: { include: driverRideInclude } },
    });

    if (!payment) {
      return { payment: null, ride: null };
    }

    const ride = (payment as unknown as { ride: DriverRideRow }).ride;
    return { payment: mapPayment(payment), ride: mapRide(ride) as Ride };
  }

  private notAllowed(): DomainException {
    return new DomainException(
      409,
      "PAYMENT_NOT_ALLOWED",
      "This ride cannot be paid"
    );
  }

  private requireClientSecret(clientSecret: string | null | undefined): string {
    if (!clientSecret) {
      throw new DomainException(
        502,
        "STRIPE_CLIENT_SECRET_MISSING",
        "Stripe did not return a client secret"
      );
    }

    return clientSecret;
  }

  private isCardError(error: unknown): boolean {
    if (typeof error !== "object" || error === null) {
      return false;
    }

    const candidate = error as { type?: unknown; code?: unknown };

    if (candidate.type === "StripeCardError") {
      return true;
    }

    return (
      typeof candidate.code === "string" &&
      [
        "authentication_required",
        "card_declined",
        "expired_card",
        "incorrect_cvc",
        "processing_error",
      ].includes(candidate.code)
    );
  }

  private toMinorUnits(amount: { times: (value: number) => { toNumber: () => number } }): number {
    return Math.round(amount.times(100).toNumber());
  }
}
