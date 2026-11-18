import { ROLES_KEY } from "../../src/auth/decorators/roles.decorator";
import { PaymentsController } from "../../src/payments/payments.controller";
import type { StripeConnectService } from "../../src/payments/stripe-connect.service";

jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

jest.mock("../../src/payments/payments.service", () => ({
  PaymentsService: class PaymentsService {},
}));

jest.mock("../../src/payments/stripe-webhook.service", () => ({
  StripeWebhookService: class StripeWebhookService {},
}));

function createController() {
  const paymentsService = {
    createIntent: jest.fn(),
    getPendingPayment: jest.fn(),
    getPayment: jest.fn(),
  };
  const stripeWebhookService = { handle: jest.fn() };
  const stripeCardService = {
    createSetupIntent: jest
      .fn()
      .mockResolvedValue({
        clientSecret: "seti_secret_1",
        publishableKey: "pk_test_123",
      }),
    getSavedCard: jest.fn().mockResolvedValue({
      card: { brand: "visa", last4: "4242" },
    }),
  };
  const connect = {
    getDriverIdForUser: jest.fn().mockResolvedValue("driver-1"),
    ensureAccount: jest.fn().mockResolvedValue({ accountId: "acct_existing" }),
    createOnboardingLink: jest
      .fn()
      .mockResolvedValue({ url: "https://connect.stripe.com/setup" }),
    getStatus: jest.fn().mockResolvedValue({
      accountId: null,
      onboarded: false,
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: false,
    }),
  };

  return {
    controller: new PaymentsController(
      paymentsService as never,
      stripeWebhookService as never,
      connect as unknown as StripeConnectService,
      stripeCardService as never
    ),
    connect,
    stripeCardService,
  };
}

const driverUser = {
  id: "user-1",
  email: "driver@example.com",
  role: "DRIVER" as const,
};

const riderUser = {
  id: "user-2",
  email: "rider@example.com",
  role: "RIDER" as const,
};

describe("PaymentsController card setup endpoints", () => {
  it("requires the RIDER role and delegates setup intent creation", async () => {
    const { controller, stripeCardService } = createController();

    expect(Reflect.getMetadata(ROLES_KEY, controller.createSetupIntent)).toEqual([
      "RIDER",
    ]);
    await expect(controller.createSetupIntent(riderUser)).resolves.toEqual({
      clientSecret: "seti_secret_1",
      publishableKey: "pk_test_123",
    });
    expect(stripeCardService.createSetupIntent).toHaveBeenCalledWith(
      "user-2",
      "rider@example.com",
    );
  });

  it("requires the RIDER role and returns the saved card", async () => {
    const { controller, stripeCardService } = createController();

    expect(Reflect.getMetadata(ROLES_KEY, controller.getSavedCard)).toEqual([
      "RIDER",
    ]);
    await expect(controller.getSavedCard(riderUser)).resolves.toEqual({
      card: { brand: "visa", last4: "4242" },
    });
    expect(stripeCardService.getSavedCard).toHaveBeenCalledWith("user-2");
  });
});

describe("PaymentsController payout endpoints", () => {
  it("requires the DRIVER role for both payout endpoints", () => {
    const { controller } = createController();

    expect(Reflect.getMetadata(ROLES_KEY, controller.createPayoutAccount)).toEqual([
      "DRIVER",
    ]);
    expect(Reflect.getMetadata(ROLES_KEY, controller.getPayoutStatus)).toEqual([
      "DRIVER",
    ]);
  });

  it("ensures an account and returns its onboarding link", async () => {
    const { controller, connect } = createController();

    await expect(controller.createPayoutAccount(driverUser)).resolves.toEqual({
      url: "https://connect.stripe.com/setup",
    });
    expect(connect.getDriverIdForUser).toHaveBeenCalledWith("user-1");
    expect(connect.ensureAccount).toHaveBeenCalledWith(
      "driver-1",
      "driver@example.com"
    );
    expect(connect.createOnboardingLink).toHaveBeenCalledWith(
      "driver-1",
      "",
      ""
    );
  });

  it("delegates payout status to the connected driver", async () => {
    const { controller, connect } = createController();

    await expect(controller.getPayoutStatus(driverUser)).resolves.toEqual({
      accountId: null,
      onboarded: false,
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: false,
    });
    expect(connect.getDriverIdForUser).toHaveBeenCalledWith("user-1");
    expect(connect.getStatus).toHaveBeenCalledWith("driver-1");
  });
});
