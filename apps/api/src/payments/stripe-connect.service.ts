import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type Stripe from "stripe";

import { DomainException } from "../common/exceptions/domain.exception";
import { PrismaService } from "../prisma/prisma.service";
import { readStripeConnectUrls } from "./payments.config";
import { STRIPE_CLIENT } from "./stripe.provider";

export interface StripeConnectStatus {
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
}

export interface StripeConnectStatusResponse extends StripeConnectStatus {
  accountId: string | null;
  onboarded: boolean;
}

@Injectable()
export class StripeConnectService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STRIPE_CLIENT) private readonly stripe: Stripe,
    private readonly config: ConfigService
  ) {}

  async getDriverIdForUser(userId: string): Promise<string> {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!driver) {
      throw new DomainException(
        404,
        "DRIVER_PROFILE_NOT_FOUND",
        "Driver profile not found"
      );
    }

    return driver.id;
  }

  async ensureAccount(
    driverId: string,
    email: string
  ): Promise<{ accountId: string }> {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: { stripeAccountId: true },
    });

    if (!driver) {
      throw new DomainException(
        404,
        "DRIVER_PROFILE_NOT_FOUND",
        "Driver profile not found"
      );
    }

    if (driver.stripeAccountId) {
      return { accountId: driver.stripeAccountId };
    }

    const country = this.config.get<string>("STRIPE_CONNECT_COUNTRY") || "US";
    const account = await this.stripe.v2.core.accounts.create({
      contact_email: email,
      dashboard: "express",
      identity: { country, entity_type: "individual" },
      configuration: {
        recipient: {
          capabilities: {
            stripe_balance: {
              stripe_transfers: { requested: true },
            },
          },
        },
      },
      defaults: {
        responsibilities: {
          fees_collector: "application",
          losses_collector: "application",
        },
      },
      metadata: { driverId },
    });

    await this.prisma.driver.update({
      where: { id: driverId },
      data: { stripeAccountId: account.id },
    });

    return { accountId: account.id };
  }

  async createOnboardingLink(
    driverId: string,
    returnUrl: string,
    refreshUrl: string
  ): Promise<{ url: string }> {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: { stripeAccountId: true },
    });

    if (!driver) {
      throw new DomainException(
        404,
        "DRIVER_PROFILE_NOT_FOUND",
        "Driver profile not found"
      );
    }

    if (!driver.stripeAccountId) {
      throw new DomainException(
        409,
        "CONNECT_ACCOUNT_REQUIRED",
        "Driver has no connected Stripe account"
      );
    }

    const defaults = readStripeConnectUrls(this.config);
    const resolvedReturnUrl = returnUrl || defaults.returnUrl;
    const resolvedRefreshUrl = refreshUrl || defaults.refreshUrl;

    if (!resolvedReturnUrl || !resolvedRefreshUrl) {
      throw new DomainException(
        500,
        "STRIPE_CONNECT_NOT_CONFIGURED",
        "Stripe Connect return URLs are not configured"
      );
    }

    const link = await this.stripe.accountLinks.create({
      account: driver.stripeAccountId,
      refresh_url: resolvedRefreshUrl,
      return_url: resolvedReturnUrl,
      type: "account_onboarding",
    });

    return { url: link.url };
  }

  async getStatus(driverId: string): Promise<StripeConnectStatusResponse> {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: {
        stripeAccountId: true,
        chargesEnabled: true,
        payoutsEnabled: true,
        detailsSubmitted: true,
      },
    });

    if (!driver) {
      throw new DomainException(
        404,
        "DRIVER_PROFILE_NOT_FOUND",
        "Driver profile not found"
      );
    }

    let status: StripeConnectStatus = {
      chargesEnabled: driver.chargesEnabled,
      payoutsEnabled: driver.payoutsEnabled,
      detailsSubmitted: driver.detailsSubmitted,
    };

    if (driver.stripeAccountId) {
      try {
        const account = await this.stripe.accounts.retrieve(
          driver.stripeAccountId
        );

        status = {
          chargesEnabled: account.charges_enabled ?? status.chargesEnabled,
          payoutsEnabled: account.payouts_enabled ?? status.payoutsEnabled,
          detailsSubmitted:
            account.details_submitted ?? status.detailsSubmitted,
        };
      } catch {
        // A transient Stripe read failure must not hide the last synced flags.
      }
    }

    return {
      accountId: driver.stripeAccountId,
      ...status,
      onboarded:
        status.chargesEnabled &&
        status.payoutsEnabled &&
        status.detailsSubmitted,
    };
  }

  async syncAccount(
    accountId: string,
    status: StripeConnectStatus
  ): Promise<void> {
    await this.prisma.driver.updateMany({
      where: { stripeAccountId: accountId },
      data: {
        chargesEnabled: status.chargesEnabled,
        payoutsEnabled: status.payoutsEnabled,
        detailsSubmitted: status.detailsSubmitted,
      },
    });
  }
}
