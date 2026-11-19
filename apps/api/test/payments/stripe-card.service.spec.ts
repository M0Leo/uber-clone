import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { ConfigService } from "@nestjs/config";
import type Stripe from "stripe";

import { StripeCardService } from "../../src/payments/stripe-card.service";

jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "user-1",
    email: "rider@example.com",
    stripeCustomerId: null as string | null,
    stripePaymentMethodId: null as string | null,
    cardBrand: null as string | null,
    cardLast4: null as string | null,
    ...overrides,
  };
}

function createService(overrides: Record<string, unknown> = {}) {
  const user = userRow(overrides);
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue(user),
      update: jest.fn().mockImplementation(async ({ data }) => ({
        ...user,
        ...data,
      })),
      updateMany: jest.fn().mockImplementation(async ({ data }) => {
        Object.assign(user, data);
        return { count: 1 };
      }),
    },
  };
  const stripe = {
    customers: {
      create: jest.fn().mockResolvedValue({ id: "cus_new" }),
    },
    setupIntents: {
      create: jest.fn().mockResolvedValue({
        id: "seti_1",
        client_secret: "seti_secret_1",
      }),
      retrieve: jest.fn(),
    },
    paymentMethods: {
      retrieve: jest.fn().mockResolvedValue({
        id: "pm_1",
        card: { brand: "visa", last4: "4242" },
      }),
    },
  };
  const config = {
    get: jest.fn((key: string) =>
      key === "STRIPE_PUBLISHABLE_KEY" ? "pk_test_123" : undefined
    ),
  };

  const service = new StripeCardService(
    prisma as never,
    stripe as never,
    config as unknown as ConfigService
  );

  return { service, user, prisma, stripe, config };
}

function setupIntent(overrides: Record<string, unknown> = {}) {
  return {
    id: "seti_1",
    object: "setup_intent",
    customer: "cus_existing",
    payment_method: "pm_1",
    metadata: { userId: "user-1" },
    ...overrides,
  } as unknown as Stripe.SetupIntent;
}

describe("rider Stripe card persistence", () => {
  it("declares saved card fields on User", () => {
    const schema = readFileSync(
      resolve(__dirname, "../../prisma/schema.prisma"),
      "utf8",
    );
    const start = schema.indexOf("model User {");
    const end = schema.indexOf("}", start);
    const userModel = schema.slice(start, end);

    expect(userModel).toContain("stripeCustomerId");
    expect(userModel).toContain("stripePaymentMethodId");
    expect(userModel).toContain("cardBrand");
    expect(userModel).toContain("cardLast4");
  });
});

describe("StripeCardService", () => {
  it("reuses an existing Stripe customer", async () => {
    const { service, stripe } = createService({
      stripeCustomerId: "cus_existing",
    });

    await expect(
      service.createSetupIntent("user-1", "rider@example.com"),
    ).resolves.toEqual({
      clientSecret: "seti_secret_1",
      publishableKey: "pk_test_123",
    });
    expect(stripe.customers.create).not.toHaveBeenCalled();
    expect(stripe.setupIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: "cus_existing",
        usage: "off_session",
        metadata: { userId: "user-1" },
      }),
    );
  });

  it("creates and stores a Stripe customer for a new rider", async () => {
    const { service, prisma, stripe } = createService();

    await expect(
      service.createSetupIntent("user-1", "rider@example.com"),
    ).resolves.toEqual({
      clientSecret: "seti_secret_1",
      publishableKey: "pk_test_123",
    });
    expect(stripe.customers.create).toHaveBeenCalledWith({
      email: "rider@example.com",
      metadata: { userId: "user-1" },
    });
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { stripeCustomerId: "cus_new" },
    });
    expect(stripe.setupIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({ customer: "cus_new", usage: "off_session" }),
    );
  });

  it("returns null when no card is saved", async () => {
    const { service } = createService();

    await expect(service.getSavedCard("user-1")).resolves.toEqual({ card: null });
    await expect(service.getChargeCard("user-1")).resolves.toBeNull();
  });

  it("returns saved card display metadata without raw card data", async () => {
    const { service } = createService({
      stripeCustomerId: "cus_existing",
      stripePaymentMethodId: "pm_1",
      cardBrand: "visa",
      cardLast4: "4242",
    });

    await expect(service.getSavedCard("user-1")).resolves.toEqual({
      card: { brand: "visa", last4: "4242" },
    });
    await expect(service.getChargeCard("user-1")).resolves.toEqual({
      customerId: "cus_existing",
      paymentMethodId: "pm_1",
    });
  });

  it("records a saved card from a succeeded setup intent", async () => {
    const { service, prisma, stripe } = createService();

    await service.recordSetupIntent(setupIntent());

    expect(stripe.paymentMethods.retrieve).toHaveBeenCalledWith("pm_1");
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: {
        stripeCustomerId: "cus_existing",
        stripePaymentMethodId: "pm_1",
        cardBrand: "visa",
        cardLast4: "4242",
      },
    });
  });

  it("ignores a setup intent for an unknown rider", async () => {
    const { service, prisma, stripe } = createService();
    prisma.user.findUnique.mockResolvedValue(null);

    await service.recordSetupIntent(setupIntent());

    expect(stripe.paymentMethods.retrieve).not.toHaveBeenCalled();
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });

  it("ignores a setup intent without card metadata", async () => {
    const { service, prisma } = createService();

    await service.recordSetupIntent(
      setupIntent({ metadata: {}, payment_method: null }),
    );

    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });

  it("records the card after verifying a succeeded SetupIntent with Stripe", async () => {
    const { service, prisma, stripe } = createService({
      stripeCustomerId: "cus_existing",
    });
    stripe.setupIntents.retrieve.mockResolvedValue(
      setupIntent({ status: "succeeded" }),
    );
    const verify = (
      service as unknown as {
        verifySetupIntent: (
          userId: string,
          setupIntentId: string,
        ) => Promise<{ card: { brand: string; last4: string } | null }>;
      }
    ).verifySetupIntent.bind(service);

    await expect(verify("user-1", "seti_1")).resolves.toEqual({
      card: { brand: "visa", last4: "4242" },
    });
    expect(stripe.setupIntents.retrieve).toHaveBeenCalledWith("seti_1");
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: {
        stripeCustomerId: "cus_existing",
        stripePaymentMethodId: "pm_1",
        cardBrand: "visa",
        cardLast4: "4242",
      },
    });
  });

  it("rejects a verified SetupIntent that belongs to another rider", async () => {
    const { service, prisma, stripe } = createService({
      stripeCustomerId: "cus_existing",
    });
    stripe.setupIntents.retrieve.mockResolvedValue(
      setupIntent({ status: "succeeded", metadata: { userId: "user-2" } }),
    );
    const verify = (
      service as unknown as {
        verifySetupIntent: (userId: string, setupIntentId: string) => Promise<unknown>;
      }
    ).verifySetupIntent.bind(service);

    await expect(verify("user-1", "seti_1")).rejects.toMatchObject({
      response: expect.objectContaining({
        statusCode: 403,
        code: "SETUP_INTENT_OWNER_MISMATCH",
      }),
    });
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });

  it("rejects a SetupIntent that has not succeeded", async () => {
    const { service, prisma, stripe } = createService({
      stripeCustomerId: "cus_existing",
    });
    stripe.setupIntents.retrieve.mockResolvedValue(
      setupIntent({ status: "requires_action" }),
    );
    const verify = (
      service as unknown as {
        verifySetupIntent: (userId: string, setupIntentId: string) => Promise<unknown>;
      }
    ).verifySetupIntent.bind(service);

    await expect(verify("user-1", "seti_1")).rejects.toMatchObject({
      response: expect.objectContaining({
        statusCode: 409,
        code: "SETUP_INTENT_NOT_SUCCEEDED",
      }),
    });
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });
});
