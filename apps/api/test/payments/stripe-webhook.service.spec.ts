import { ConfigService } from "@nestjs/config";
import type Stripe from "stripe";
import { Prisma } from "../../src/generated/prisma/client";
import { StripeWebhookService } from "../../src/payments/stripe-webhook.service";
import type { StripeConnectService } from "../../src/payments/stripe-connect.service";

jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

jest.mock("../../src/realtime/realtime.gateway", () => ({
  RealtimeGateway: class RealtimeGateway {},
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
    stripePaymentIntentId: "pi_1",
    failureReason: null,
    processedAt: null,
    createdAt: new Date("2026-11-18T10:00:00.000Z"),
    updatedAt: new Date("2026-11-18T10:00:00.000Z"),
    ...overrides,
  };
}

function intent(object: Record<string, unknown> = {}) {
  return {
    id: "pi_1",
    object: "payment_intent",
    metadata: { paymentId: "payment-1", rideId: "ride-1", attempt: "1" },
    last_payment_error: null,
    ...object,
  };
}

function event(
  id: string,
  type: string,
  data: Record<string, unknown>
): Stripe.Event {
  return { id, type, data: { object: data } } as unknown as Stripe.Event;
}

function setupIntent(object: Record<string, unknown> = {}) {
  return {
    id: "seti_1",
    object: "setup_intent",
    customer: "cus_existing",
    payment_method: "pm_1",
    metadata: { userId: "user-1" },
    ...object,
  };
}

function createService() {
  const tx = {
    stripeEvent: {
      create: jest
        .fn()
        .mockImplementation(async ({ data }) => ({ ...data })),
    },
    payment: {
      findFirst: jest.fn().mockResolvedValue(paymentRow()),
      update: jest
        .fn()
        .mockImplementation(async ({ data }) => ({ ...paymentRow(), ...data })),
    },
    outboxEvent: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
  };
  const prisma = {
    $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
      callback(tx)
    ),
  };
  const stripe = {
    webhooks: {
      constructEvent: jest.fn(),
    },
  };
  const config = {
    get: jest.fn((key: string) =>
      key === "STRIPE_WEBHOOK_SECRET" ? "whsec_test" : undefined
    ),
  };
  const realtime = { emitPaymentUpdated: jest.fn() };
  const connect = { syncAccount: jest.fn().mockResolvedValue(undefined) };
  const card = { recordSetupIntent: jest.fn().mockResolvedValue(undefined) };
  const service = new StripeWebhookService(
    prisma as never,
    stripe as never,
    config as unknown as ConfigService,
    realtime as never,
    connect as unknown as StripeConnectService,
    card as never
  );

  return { service, tx, stripe, realtime, connect, card };
}

function validEvent(next: Stripe.Event) {
  const { service, stripe, tx, realtime, connect, card } = createService();
  stripe.webhooks.constructEvent.mockReturnValue(next);
  return { service, stripe, tx, realtime, connect, card };
}

const raw = Buffer.from("{}");

describe("StripeWebhookService.handle", () => {
  it("rejects an invalid signature without writing anything", async () => {
    const { service, stripe, tx } = createService();
    stripe.webhooks.constructEvent.mockImplementation(() => {
      throw new Error("invalid signature");
    });

    await expect(service.handle(raw, "bad")).rejects.toMatchObject({
      response: expect.objectContaining({ code: "INVALID_STRIPE_SIGNATURE" }),
    });
    expect(tx.stripeEvent.create).not.toHaveBeenCalled();
    expect(tx.payment.update).not.toHaveBeenCalled();
  });

  it("syncs connected account flags from account.updated", async () => {
    const { service, tx, connect, realtime } = validEvent(
      event("evt_connect", "account.updated", {
        id: "acct_1",
        charges_enabled: true,
        payouts_enabled: true,
        details_submitted: true,
      })
    );

    await service.handle(raw, "sig");

    expect(tx.stripeEvent.create).toHaveBeenCalledWith({
      data: { id: "evt_connect", type: "account.updated" },
    });
    expect(connect.syncAccount).toHaveBeenCalledWith("acct_1", {
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
    });
    expect(tx.payment.update).not.toHaveBeenCalled();
    expect(realtime.emitPaymentUpdated).not.toHaveBeenCalled();
  });

  it("ignores a redelivered account.updated event", async () => {
    const { service, tx, connect } = validEvent(
      event("evt_connect", "account.updated", {
        id: "acct_1",
        charges_enabled: true,
        payouts_enabled: true,
        details_submitted: true,
      })
    );
    tx.stripeEvent.create.mockRejectedValue({
      code: "P2002",
      meta: { target: ["StripeEvent_id_key"] },
    });

    await service.handle(raw, "sig");

    expect(connect.syncAccount).not.toHaveBeenCalled();
  });

  it("records account.updated for an account with no driver", async () => {
    const { service, tx, connect } = validEvent(
      event("evt_unknown", "account.updated", {
        id: "acct_unknown",
        charges_enabled: false,
        payouts_enabled: false,
        details_submitted: false,
      })
    );

    await service.handle(raw, "sig");

    expect(connect.syncAccount).toHaveBeenCalledWith(
      "acct_unknown",
      expect.objectContaining({ chargesEnabled: false })
    );
    expect(tx.payment.findFirst).not.toHaveBeenCalled();
  });

  it("records a card from setup_intent.succeeded", async () => {
    const { service, tx, card, realtime } = validEvent(
      event("evt_setup", "setup_intent.succeeded", setupIntent())
    );

    await service.handle(raw, "sig");

    expect(tx.stripeEvent.create).toHaveBeenCalledWith({
      data: { id: "evt_setup", type: "setup_intent.succeeded" },
    });
    expect(card.recordSetupIntent).toHaveBeenCalledWith(
      expect.objectContaining({ id: "seti_1" }),
      expect.anything()
    );
    expect(tx.payment.update).not.toHaveBeenCalled();
    expect(realtime.emitPaymentUpdated).not.toHaveBeenCalled();
  });

  it("ignores a redelivered setup_intent.succeeded event", async () => {
    const { service, tx, card } = validEvent(
      event("evt_setup", "setup_intent.succeeded", setupIntent())
    );
    tx.stripeEvent.create.mockRejectedValue({
      code: "P2002",
      meta: { target: ["StripeEvent_id_key"] },
    });

    await service.handle(raw, "sig");

    expect(card.recordSetupIntent).not.toHaveBeenCalled();
  });

  it("ignores a setup intent without a rider id", async () => {
    const { service, tx, card } = validEvent(
      event(
        "evt_setup_invalid",
        "setup_intent.succeeded",
        setupIntent({ metadata: {} })
      )
    );

    await service.handle(raw, "sig");

    expect(tx.stripeEvent.create).not.toHaveBeenCalled();
    expect(card.recordSetupIntent).not.toHaveBeenCalled();
  });

  it("marks a payment succeeded and enqueues the success outbox events", async () => {
    const { service, tx, realtime } = validEvent(
      event("evt_1", "payment_intent.succeeded", intent())
    );

    await service.handle(raw, "sig");

    expect(tx.payment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "payment-1" },
        data: expect.objectContaining({
          status: "SUCCEEDED",
          processedAt: expect.any(Date),
        }),
      })
    );
    expect(tx.outboxEvent.createMany).toHaveBeenCalledWith({
      skipDuplicates: true,
      data: expect.arrayContaining([
        expect.objectContaining({
          eventKey: "payment:payment-1:earnings",
          type: "payment.earnings",
        }),
        expect.objectContaining({
          eventKey: "payment:payment-1:receipt",
          type: "payment.receipt",
        }),
        expect.objectContaining({
          eventKey: "payment:payment-1:notify-rider",
          type: "payment.notify.rider",
        }),
        expect.objectContaining({
          eventKey: "payment:payment-1:notify-driver",
          type: "payment.notify.driver",
        }),
      ]),
    });
    expect(tx.outboxEvent.createMany.mock.calls[0][0].data).toHaveLength(4);
    expect(realtime.emitPaymentUpdated).toHaveBeenCalledWith(
      "rider-1",
      "driver-1",
      {
        paymentId: "payment-1",
        rideId: "ride-1",
        status: "SUCCEEDED",
      }
    );
  });

  it("treats a redelivered event as a no-op", async () => {
    const { service, tx, realtime } = validEvent(
      event("evt_1", "payment_intent.succeeded", intent())
    );
    tx.stripeEvent.create.mockRejectedValue({
      code: "P2002",
      meta: { target: ["StripeEvent_id_key"] },
    });

    await expect(service.handle(raw, "sig")).resolves.toBeUndefined();
    expect(tx.payment.update).not.toHaveBeenCalled();
    expect(tx.outboxEvent.createMany).not.toHaveBeenCalled();
    expect(realtime.emitPaymentUpdated).not.toHaveBeenCalled();
  });

  it("does not downgrade a succeeded payment to processing", async () => {
    const { service, tx, realtime } = validEvent(
      event("evt_2", "payment_intent.processing", intent())
    );
    tx.payment.findFirst.mockResolvedValue(paymentRow({ status: "SUCCEEDED" }));

    await service.handle(raw, "sig");

    expect(tx.payment.update).not.toHaveBeenCalled();
    expect(tx.outboxEvent.createMany).not.toHaveBeenCalled();
    expect(realtime.emitPaymentUpdated).not.toHaveBeenCalled();
  });

  it("marks a failed payment and enqueues only the rider notification", async () => {
    const { service, tx } = validEvent(
      event(
        "evt_3",
        "payment_intent.payment_failed",
        intent({
          last_payment_error: { message: "Your card was declined." },
        })
      )
    );

    await service.handle(raw, "sig");

    expect(tx.payment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "FAILED",
          failureReason: "Your card was declined.",
        }),
      })
    );
    expect(tx.outboxEvent.createMany.mock.calls[0][0].data).toHaveLength(1);
    expect(tx.outboxEvent.createMany).toHaveBeenCalledWith({
      skipDuplicates: true,
      data: [
        expect.objectContaining({
          eventKey: "payment:payment-1:notify-rider-failed",
          type: "payment.notify.rider-failed",
        }),
      ],
    });
  });

  it("marks a canceled payment as CANCELLED", async () => {
    const { service, tx } = validEvent(
      event("evt_4", "payment_intent.canceled", intent())
    );

    await service.handle(raw, "sig");

    expect(tx.payment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "CANCELLED" }),
      })
    );
  });

  it.each([
    [12000, "REFUNDED"],
    [6000, "PARTIALLY_REFUNDED"],
  ])("marks a charge refunded amount %s as %s", async (refunded, status) => {
    const { service, tx } = validEvent(
      event("evt_5", "charge.refunded", {
        id: "ch_1",
        object: "charge",
        payment_intent: "pi_1",
        amount: 12000,
        amount_refunded: refunded,
      })
    );
    tx.payment.findFirst.mockResolvedValue(
      paymentRow({ status: "SUCCEEDED" })
    );

    await service.handle(raw, "sig");

    expect(tx.payment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status }),
      })
    );
  });

  it("defers a refund event that arrives before payment success", async () => {
    const { service, tx, realtime } = validEvent(
      event("evt_early_refund", "charge.refunded", {
        id: "ch_2",
        object: "charge",
        payment_intent: "pi_1",
        amount: 12000,
        amount_refunded: 12000,
      })
    );
    tx.payment.findFirst.mockResolvedValue(paymentRow({ status: "PENDING" }));

    await expect(service.handle(raw, "sig")).rejects.toMatchObject({
      response: expect.objectContaining({ code: "PAYMENT_REFUND_NOT_READY" }),
    });
    expect(tx.payment.update).not.toHaveBeenCalled();
    expect(tx.outboxEvent.createMany).not.toHaveBeenCalled();
    expect(realtime.emitPaymentUpdated).not.toHaveBeenCalled();
  });
});
