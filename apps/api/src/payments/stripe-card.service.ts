import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type Stripe from "stripe";

import { DomainException } from "../common/exceptions/domain.exception";
import type { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type {
  SavedCardResponse,
  SetupIntentResponse,
} from "./payments.types";
import { STRIPE_CLIENT } from "./stripe.provider";

export interface ChargeCard {
  customerId: string;
  paymentMethodId: string;
}

@Injectable()
export class StripeCardService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STRIPE_CLIENT) private readonly stripe: Stripe,
    private readonly config: ConfigService,
  ) {}

  async createSetupIntent(
    userId: string,
    email: string,
  ): Promise<SetupIntentResponse> {
    const customerId = await this.ensureCustomer(userId, email);
    const setupIntent = await this.stripe.setupIntents.create({
      customer: customerId,
      usage: "off_session",
      metadata: { userId },
    });

    if (!setupIntent.client_secret) {
      throw this.stripeError("SetupIntent did not include a client secret");
    }

    const publishableKey = this.config.get<string>("STRIPE_PUBLISHABLE_KEY");
    if (!publishableKey) {
      throw this.stripeError("Stripe is not configured");
    }

    return {
      clientSecret: setupIntent.client_secret,
      publishableKey,
    };
  }

  async getSavedCard(userId: string): Promise<SavedCardResponse> {
    const user = await this.findUser(userId);

    if (
      !user.stripePaymentMethodId ||
      !user.cardBrand ||
      !user.cardLast4
    ) {
      return { card: null };
    }

    return {
      card: { brand: user.cardBrand, last4: user.cardLast4 },
    };
  }

  async verifySetupIntent(
    userId: string,
    setupIntentId: string,
  ): Promise<SavedCardResponse> {
    const setupIntent =
      await this.stripe.setupIntents.retrieve(setupIntentId);
    const customerId =
      typeof setupIntent.customer === "string"
        ? setupIntent.customer
        : setupIntent.customer?.id;
    const user = await this.findUser(userId);

    if (setupIntent.metadata?.userId !== userId) {
      throw new DomainException(
        403,
        "SETUP_INTENT_OWNER_MISMATCH",
        "This card setup does not belong to you",
      );
    }

    if (
      setupIntent.status !== "succeeded" ||
      !setupIntent.payment_method
    ) {
      throw new DomainException(
        409,
        "SETUP_INTENT_NOT_SUCCEEDED",
        "Card setup is not complete",
      );
    }

    if (
      user.stripeCustomerId &&
      customerId &&
      customerId !== user.stripeCustomerId
    ) {
      throw new DomainException(
        403,
        "SETUP_INTENT_OWNER_MISMATCH",
        "This card setup does not belong to you",
      );
    }

    await this.recordSetupIntent(setupIntent);

    return this.getSavedCard(userId);
  }

  async getChargeCard(userId: string): Promise<ChargeCard | null> {
    const user = await this.findUser(userId);

    if (!user.stripeCustomerId || !user.stripePaymentMethodId) {
      return null;
    }

    return {
      customerId: user.stripeCustomerId,
      paymentMethodId: user.stripePaymentMethodId,
    };
  }

  async recordSetupIntent(
    setupIntent: Stripe.SetupIntent,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const userId = setupIntent.metadata?.userId;
    const paymentMethodId =
      typeof setupIntent.payment_method === "string"
        ? setupIntent.payment_method
        : setupIntent.payment_method?.id;
    const customerId =
      typeof setupIntent.customer === "string"
        ? setupIntent.customer
        : setupIntent.customer?.id;

    if (!userId || !paymentMethodId) {
      return;
    }

    const user = await (tx ?? this.prisma).user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return;
    }

    const paymentMethod =
      await this.stripe.paymentMethods.retrieve(paymentMethodId);
    const card = paymentMethod.card;

    if (!card) {
      return;
    }

    await (tx ?? this.prisma).user.updateMany({
      where: { id: userId },
      data: {
        ...(customerId ? { stripeCustomerId: customerId } : {}),
        stripePaymentMethodId: paymentMethodId,
        cardBrand: card.brand,
        cardLast4: card.last4,
      },
    });
  }

  private async ensureCustomer(userId: string, email: string): Promise<string> {
    const user = await this.findUser(userId);

    if (user.stripeCustomerId) {
      return user.stripeCustomerId;
    }

    const customer = await this.stripe.customers.create({
      email,
      metadata: { userId },
    });

    await this.prisma.user.update({
      where: { id: userId },
      data: { stripeCustomerId: customer.id },
    });

    return customer.id;
  }

  private async findUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new DomainException(
        404,
        "USER_NOT_FOUND",
        "User not found",
      );
    }

    return user;
  }

  private stripeError(message: string): DomainException {
    return new DomainException(500, "STRIPE_NOT_CONFIGURED", message);
  }
}
