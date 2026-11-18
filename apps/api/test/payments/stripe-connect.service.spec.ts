import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type Stripe from "stripe";
import { StripeConnectService } from "../../src/payments/stripe-connect.service";

jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

const schema = readFileSync(
  resolve(__dirname, "../../prisma/schema.prisma"),
  "utf8"
);

function modelBody(name: string): string {
  return schema.match(new RegExp(`model ${name}\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1] ?? "";
}

describe("Stripe Connect schema", () => {
  it("exposes connected-account fields and a transfer id", () => {
    const driver = modelBody("Driver");
    const payment = modelBody("Payment");

    expect(driver).toMatch(/stripeAccountId\s+String\?\s+@unique/);
    expect(driver).toMatch(/chargesEnabled\s+Boolean\s+@default\(false\)/);
    expect(driver).toMatch(/payoutsEnabled\s+Boolean\s+@default\(false\)/);
    expect(driver).toMatch(/detailsSubmitted\s+Boolean\s+@default\(false\)/);
    expect(payment).toMatch(/stripeTransferId\s+String\?/);
  });
});

function driverRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "driver-1",
    stripeAccountId: "acct_existing",
    chargesEnabled: false,
    payoutsEnabled: true,
    detailsSubmitted: false,
    ...overrides,
  };
}

function createService(
  driver = driverRow(),
  configOverrides: Record<string, string> = {}
) {
  const prisma = {
    driver: {
      findUnique: jest.fn().mockResolvedValue(driver),
      update: jest
        .fn()
        .mockImplementation(async ({ data }) => ({ ...driver, ...data })),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const stripe = {
    accounts: {
      create: jest.fn().mockResolvedValue({ id: "acct_new" }),
      retrieve: jest.fn().mockResolvedValue({
        charges_enabled: true,
        payouts_enabled: true,
        details_submitted: true,
      }),
    },
    accountLinks: {
      create: jest.fn().mockResolvedValue({ url: "https://connect.stripe.com/setup" }),
    },
    v2: {
      core: {
        accounts: {
          create: jest.fn().mockResolvedValue({ id: "acct_new" }),
        },
      },
    },
  };
  const config = {
    get: jest.fn((key: string) => {
      if (key in configOverrides) {
        return configOverrides[key];
      }

      if (key === "STRIPE_CONNECT_REFRESH_URL") {
        return "http://localhost:3000/driver/earnings?connect=refresh";
      }

      if (key === "STRIPE_CONNECT_RETURN_URL") {
        return "http://localhost:3000/driver/earnings?connect=return";
      }

      return undefined;
    }),
  };

  return {
    service: new StripeConnectService(
      prisma as never,
      stripe as unknown as Stripe,
      config as never
    ),
    prisma,
    stripe,
  };
}

describe("StripeConnectService", () => {
  it("resolves a driver profile id from an auth user id", async () => {
    const { service, prisma } = createService();

    await expect(service.getDriverIdForUser("user-1")).resolves.toBe(
      "driver-1"
    );
    expect(prisma.driver.findUnique).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      select: { id: true },
    });
  });

  it("reuses an existing connected account without creating another", async () => {
    const { service, stripe, prisma } = createService();

    await expect(
      service.ensureAccount("driver-1", "driver@example.com")
    ).resolves.toEqual({ accountId: "acct_existing" });
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(prisma.driver.update).not.toHaveBeenCalled();
  });

  it("creates a v2 Express-dashboard recipient account for destination charges", async () => {
    const { service, stripe, prisma } = createService(
      driverRow({ stripeAccountId: null })
    );

    await expect(
      service.ensureAccount("driver-1", "driver@example.com")
    ).resolves.toEqual({ accountId: "acct_new" });
    expect(stripe.v2.core.accounts.create).toHaveBeenCalledWith({
      contact_email: "driver@example.com",
      dashboard: "express",
      identity: { country: "US", entity_type: "individual" },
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
      metadata: { driverId: "driver-1" },
    });
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(prisma.driver.update).toHaveBeenCalledWith({
      where: { id: "driver-1" },
      data: { stripeAccountId: "acct_new" },
    });
  });

  it("uses the configured country for v2 connected accounts", async () => {
    const { service, stripe } = createService(
      driverRow({ stripeAccountId: null }),
      { STRIPE_CONNECT_COUNTRY: "DE" }
    );

    await service.ensureAccount("driver-1", "driver@example.com");

    expect(stripe.v2.core.accounts.create).toHaveBeenCalledWith(
      expect.objectContaining({
        identity: { country: "DE", entity_type: "individual" },
      })
    );
  });

  it("creates an onboarding link for the driver's account", async () => {
    const { service, stripe } = createService();

    await expect(
      service.createOnboardingLink(
        "driver-1",
        "https://app.test/return",
        "https://app.test/refresh"
      )
    ).resolves.toEqual({ url: "https://connect.stripe.com/setup" });
    expect(stripe.accountLinks.create).toHaveBeenCalledWith({
      account: "acct_existing",
      refresh_url: "https://app.test/refresh",
      return_url: "https://app.test/return",
      type: "account_onboarding",
    });
  });

  it("merges Stripe's live account flags into the stored status", async () => {
    const { service, stripe } = createService();

    await expect(service.getStatus("driver-1")).resolves.toEqual({
      accountId: "acct_existing",
      onboarded: true,
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
    });
    expect(stripe.accounts.retrieve).toHaveBeenCalledWith("acct_existing");
  });

  it("falls back to stored flags when Stripe has no live account", async () => {
    const { service, stripe } = createService(
      driverRow({
        stripeAccountId: null,
        chargesEnabled: true,
        payoutsEnabled: true,
        detailsSubmitted: true,
      })
    );

    await expect(service.getStatus("driver-1")).resolves.toEqual({
      accountId: null,
      onboarded: true,
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
    });
    expect(stripe.accounts.retrieve).not.toHaveBeenCalled();
  });

  it("syncs account flags only to the matching driver, idempotently", async () => {
    const { service, prisma } = createService();
    const status = {
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
    };

    await service.syncAccount("acct_existing", status);
    await service.syncAccount("acct_existing", status);

    expect(prisma.driver.updateMany).toHaveBeenCalledTimes(2);
    expect(prisma.driver.updateMany).toHaveBeenNthCalledWith(1, {
      where: { stripeAccountId: "acct_existing" },
      data: status,
    });
    expect(prisma.driver.updateMany).toHaveBeenNthCalledWith(2, {
      where: { stripeAccountId: "acct_existing" },
      data: status,
    });
  });
});
