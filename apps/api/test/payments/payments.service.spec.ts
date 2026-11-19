import { ConfigService } from "@nestjs/config";
import { Prisma } from "../../src/generated/prisma/client";
import { PaymentsService } from "../../src/payments/payments.service";
import type { StripeConnectService } from "../../src/payments/stripe-connect.service";

jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

jest.mock("../../src/drivers/driver.mapper", () => ({
  mapPayment: jest.fn((payment: unknown) => payment),
  mapRide: jest.fn((ride: unknown) => ride),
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
    status: "PENDING",
    stripePaymentIntentId: null,
    failureReason: null,
    processedAt: null,
    createdAt: new Date("2026-11-18T10:00:00.000Z"),
    updatedAt: new Date("2026-11-18T10:00:00.000Z"),
    ...overrides,
  };
}

function rideRow(payments: ReturnType<typeof paymentRow>[] = [paymentRow()]) {
  return {
    id: "ride-1",
    riderId: "rider-1",
    driverId: "driver-1",
    status: "COMPLETED",
    paymentMethod: "STRIPE",
    currency: "EGP",
    estimatedFare: money("120.00"),
    finalFare: money("120.00"),
    payments,
  };
}

function createService(
  ride: ReturnType<typeof rideRow> | null = rideRow(),
  connectStatus = {
    accountId: null as string | null,
    onboarded: false,
    chargesEnabled: false,
    payoutsEnabled: false,
    detailsSubmitted: false,
  }
) {
  const tx = {
    ride: { findFirst: jest.fn().mockResolvedValue(ride) },
    payment: {
      create: jest.fn(),
      update: jest.fn().mockImplementation(async ({ data }) => ({
        ...paymentRow(),
        ...data,
      })),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
      callback(tx)
    ),
    payment: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn().mockImplementation(async ({ data }) => ({
        ...paymentRow(),
        ...data,
      })),
    },
  };
  const stripe = {
    paymentIntents: {
      create: jest
        .fn()
        .mockResolvedValue({ id: "pi_1", client_secret: "secret_1" }),
      retrieve: jest
        .fn()
        .mockResolvedValue({ id: "pi_existing", client_secret: "secret_existing" }),
    },
  };
  const config = {
    get: jest.fn((key: string) =>
      key === "STRIPE_PUBLISHABLE_KEY" ? "pk_test_123" : undefined
    ),
  };

  const connect = {
    getStatus: jest.fn().mockResolvedValue(connectStatus),
  };
  const cards = {
    getChargeCard: jest.fn().mockResolvedValue(null),
    verifySetupIntent: jest
      .fn()
      .mockResolvedValue({ card: { brand: "visa", last4: "4242" } }),
  };

  const service = new PaymentsService(
    prisma as never,
    stripe as never,
    config as unknown as ConfigService,
    connect as unknown as StripeConnectService,
    cards as never
  );

  return { service, tx, prisma, stripe, config, connect, cards };
}

async function expectDomainError(
  promise: Promise<unknown>,
  statusCode: number,
  code: string
): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    response: expect.objectContaining({ statusCode, code }),
  });
}

describe("PaymentsService.createIntent", () => {
  it("creates a PaymentIntent for a pending attempt without one", async () => {
    const { service, tx, stripe } = createService();

    const result = await service.createIntent("rider-1", "ride-1");

    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 12000,
        currency: "egp",
        metadata: { paymentId: "payment-1", rideId: "ride-1", attempt: "1" },
      }),
      { idempotencyKey: "ride-1:1" }
    );
    expect(tx.payment.update).toHaveBeenCalledWith({
      where: { id: "payment-1" },
      data: { stripePaymentIntentId: "pi_1" },
    });
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      paymentId: "payment-1",
      rideId: "ride-1",
      attempt: 1,
      amount: "120.00",
      currency: "EGP",
      status: "PENDING",
      clientSecret: "secret_1",
      publishableKey: "pk_test_123",
    });
  });

  it("charges a saved rider card off-session when one exists", async () => {
    const { service, stripe, cards, connect } = createService(rideRow(), {
      onboarded: true,
      accountId: "acct_driver",
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
    });
    cards.getChargeCard.mockResolvedValue({
      customerId: "cus_existing",
      paymentMethodId: "pm_1",
    });

    await service.createIntent("rider-1", "ride-1");

    expect(cards.getChargeCard).toHaveBeenCalledWith("rider-1");
    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: "cus_existing",
        payment_method: "pm_1",
        confirm: true,
        off_session: true,
        transfer_data: { destination: "acct_driver" },
        application_fee_amount: 2400,
      }),
      { idempotencyKey: "ride-1:1" }
    );
    expect(connect.getStatus).toHaveBeenCalledWith("driver-1");
  });

  it("falls back to the post-ride form when a saved card needs authentication", async () => {
    const { service, stripe, cards } = createService();
    cards.getChargeCard.mockResolvedValue({
      customerId: "cus_existing",
      paymentMethodId: "pm_1",
    });
    stripe.paymentIntents.create
      .mockRejectedValueOnce({
        type: "StripeCardError",
        code: "authentication_required",
        message: "Authentication is required.",
      })
      .mockResolvedValueOnce({
        id: "pi_fallback",
        client_secret: "secret_fallback",
      });

    const result = await service.createIntent("rider-1", "ride-1");

    expect(stripe.paymentIntents.create).toHaveBeenCalledTimes(2);
    const fallback = stripe.paymentIntents.create.mock.calls[1];
    expect(fallback[0]).not.toHaveProperty("customer");
    expect(fallback[0]).not.toHaveProperty("payment_method");
    expect(fallback[0]).not.toHaveProperty("confirm");
    expect(fallback[0]).not.toHaveProperty("off_session");
    expect(fallback[1]).toEqual({ idempotencyKey: "ride-1:1:fallback" });
    expect(result.clientSecret).toBe("secret_fallback");
  });

  it("does not retry a non-card Stripe error", async () => {
    const { service, stripe, cards } = createService();
    cards.getChargeCard.mockResolvedValue({
      customerId: "cus_existing",
      paymentMethodId: "pm_1",
    });
    stripe.paymentIntents.create.mockRejectedValueOnce(
      new Error("Stripe is down"),
    );

    await expect(
      service.createIntent("rider-1", "ride-1"),
    ).rejects.toThrow("Stripe is down");
    expect(stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
  });

  it("keeps the post-ride card form fallback when no saved card exists", async () => {
    const { service, stripe } = createService();

    await service.createIntent("rider-1", "ride-1");

    const params = stripe.paymentIntents.create.mock.calls[0][0];
    expect(params).not.toHaveProperty("customer");
    expect(params).not.toHaveProperty("payment_method");
    expect(params).not.toHaveProperty("confirm");
    expect(params).not.toHaveProperty("off_session");
    expect(params.client_secret).toBeUndefined();
  });

  it("routes earnings to a ready connected driver with an integer fee", async () => {
    const { service, stripe, connect } = createService(rideRow(), {
      onboarded: true,
      accountId: "acct_driver",
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
    });

    await service.createIntent("rider-1", "ride-1");

    expect(connect.getStatus).toHaveBeenCalledWith("driver-1");
    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        transfer_data: { destination: "acct_driver" },
        application_fee_amount: 2400,
      }),
      { idempotencyKey: "ride-1:1" }
    );
  });

  it("omits destination fields when the driver is not ready", async () => {
    const { service, stripe } = createService();

    await service.createIntent("rider-1", "ride-1");

    const params = stripe.paymentIntents.create.mock.calls[0][0];
    expect(params).not.toHaveProperty("transfer_data");
    expect(params).not.toHaveProperty("application_fee_amount");
  });

  it("reuses an existing PaymentIntent instead of creating another", async () => {
    const { service, stripe, tx, connect } = createService(
      rideRow([paymentRow({ stripePaymentIntentId: "pi_existing" })])
    );

    const result = await service.createIntent("rider-1", "ride-1");

    expect(connect.getStatus).not.toHaveBeenCalled();
    expect(stripe.paymentIntents.retrieve).toHaveBeenCalledWith("pi_existing");
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(result.clientSecret).toBe("secret_existing");
  });

  it("creates a new attempt after a failed attempt without mutating it", async () => {
    const failed = paymentRow({
      id: "payment-1",
      status: "FAILED",
      failureReason: "card_declined",
      stripePaymentIntentId: "pi_failed",
    });
    const { service, tx, stripe } = createService(rideRow([failed]));
    tx.payment.create.mockResolvedValue(
      paymentRow({
        id: "payment-2",
        attempt: 2,
        status: "PENDING",
        stripePaymentIntentId: null,
      })
    );

    const result = await service.createIntent("rider-1", "ride-1");

    expect(tx.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          attempt: 2,
          status: "PENDING",
          stripePaymentIntentId: null,
        }),
      })
    );
    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: { paymentId: "payment-2", rideId: "ride-1", attempt: "2" },
      }),
      { idempotencyKey: "ride-1:2" }
    );
    expect(tx.payment.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "payment-1" } })
    );
    expect(result.attempt).toBe(2);
  });

  it.each([
    ["CASH", rideRow([paymentRow({ method: "CASH" })])],
    ["non-owned", null],
    ["non-completed", rideRow([paymentRow()]) && { ...rideRow(), status: "IN_PROGRESS" }],
    [
      "already paid",
      rideRow([paymentRow({ status: "SUCCEEDED" })]),
    ],
  ])("rejects a %s ride", async (label, ride) => {
    const { service, tx } = createService(
      ride as ReturnType<typeof rideRow> | null
    );

    if (label === "CASH" || label === "non-completed") {
      tx.ride.findFirst.mockResolvedValue(null);
    }

    await expectDomainError(
      service.createIntent("rider-1", "ride-1"),
      409,
      "PAYMENT_NOT_ALLOWED"
    );
    expect(tx.ride.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "ride-1",
          riderId: "rider-1",
          status: "COMPLETED",
          paymentMethod: "STRIPE",
        }),
      })
    );
  });
});

describe("PaymentsService.chargeSavedCard", () => {
  const readyConnect = {
    accountId: "acct_driver",
    onboarded: true,
    chargesEnabled: true,
    payoutsEnabled: true,
    detailsSubmitted: true,
  };

  it("confirms an off-session charge with the saved card", async () => {
    const { service, prisma, stripe, cards, connect } = createService(
      rideRow(),
      readyConnect
    );
    cards.getChargeCard.mockResolvedValue({
      customerId: "cus_existing",
      paymentMethodId: "pm_1",
    });
    prisma.payment.findUnique.mockResolvedValue({
      ...paymentRow(),
      ride: rideRow(),
    });

    await service.chargeSavedCard("payment-1", 0);

    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: "cus_existing",
        payment_method: "pm_1",
        confirm: true,
        off_session: true,
        transfer_data: { destination: "acct_driver" },
        application_fee_amount: 2400,
        metadata: {
          paymentId: "payment-1",
          rideId: "ride-1",
          attempt: "1",
          retry: "0",
        },
      }),
      { idempotencyKey: "ride-1:1:charge:0" }
    );
    expect(prisma.payment.update).toHaveBeenCalledWith({
      where: { id: "payment-1" },
      data: { stripePaymentIntentId: "pi_1" },
    });
    expect(connect.getStatus).toHaveBeenCalledWith("driver-1");
  });

  it("uses the retry attempt in the idempotency key", async () => {
    const { service, prisma, stripe, cards } = createService(
      rideRow(),
      readyConnect
    );
    cards.getChargeCard.mockResolvedValue({
      customerId: "cus_existing",
      paymentMethodId: "pm_1",
    });
    prisma.payment.findUnique.mockResolvedValue({
      ...paymentRow(),
      ride: rideRow(),
    });

    await service.chargeSavedCard("payment-1", 2);

    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.any(Object),
      { idempotencyKey: "ride-1:1:charge:2" }
    );
  });

  it("does not charge a payment that is already paid", async () => {
    const { service, prisma, stripe } = createService();
    prisma.payment.findUnique.mockResolvedValue({
      ...paymentRow({ status: "SUCCEEDED" }),
      ride: rideRow(),
    });

    await service.chargeSavedCard("payment-1", 0);

    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
  });

  it("throws when there is no saved card so the job retries", async () => {
    const { service, prisma, stripe, cards } = createService();
    cards.getChargeCard.mockResolvedValue(null);
    prisma.payment.findUnique.mockResolvedValue({
      ...paymentRow(),
      ride: rideRow(),
    });

    await expect(service.chargeSavedCard("payment-1", 0)).rejects.toThrow(
      "No saved card"
    );
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
  });
});

describe("PaymentsService reads", () => {
  it("returns a payment owned by the rider", async () => {
    const { service, prisma } = createService();
    prisma.payment.findFirst.mockResolvedValue(paymentRow());

    const result = await service.getPayment("rider-1", "payment-1");

    expect(prisma.payment.findFirst).toHaveBeenCalledWith({
      where: { id: "payment-1", riderId: "rider-1" },
    });
    expect(result).toMatchObject({ id: "payment-1", attempt: 1 });
  });

  it("rejects a payment owned by another rider", async () => {
    const { service, prisma } = createService();
    prisma.payment.findFirst.mockResolvedValue(null);

    await expectDomainError(
      service.getPayment("rider-2", "payment-1"),
      404,
      "PAYMENT_NOT_FOUND"
    );
  });

  it("returns the latest actionable payment with its ride", async () => {
    const { service, prisma } = createService();
    const ride = { ...rideRow(), payments: undefined };
    prisma.payment.findFirst.mockResolvedValue({ ...paymentRow(), ride });

    const result = await service.getPendingPayment("rider-1");

    expect(prisma.payment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ riderId: "rider-1" }),
        orderBy: expect.arrayContaining([{ attempt: "desc" }]),
      })
    );
    expect(result.payment).toMatchObject({ id: "payment-1" });
    expect(result.ride).toMatchObject({ id: "ride-1" });
  });

  it("returns null when the rider has no actionable payment", async () => {
    const { service, prisma } = createService();
    prisma.payment.findFirst.mockResolvedValue(null);

    await expect(service.getPendingPayment("rider-1")).resolves.toEqual({
      payment: null,
      ride: null,
    });
  });
});

describe("PaymentsService.verifySetupIntent", () => {
  it("records the saved card through the card service", async () => {
    const { service, cards } = createService();
    const verify = (
      service as unknown as {
        verifySetupIntent: (
          userId: string,
          setupIntentId: string,
        ) => Promise<unknown>;
      }
    ).verifySetupIntent.bind(service);

    await expect(verify("rider-1", "seti_1")).resolves.toEqual({
      card: { brand: "visa", last4: "4242" },
    });
    expect(cards.verifySetupIntent).toHaveBeenCalledWith("rider-1", "seti_1");
  });
});
