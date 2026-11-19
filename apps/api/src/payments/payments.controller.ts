import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  RawBodyRequest,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Public } from "../auth/decorators/public.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import type { AuthUser } from "../auth/types/auth-user.type";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import {
  createPaymentSchema,
  type CreatePaymentInput,
  verifySetupIntentSchema,
  type VerifySetupIntentInput,
} from "./dto/payment.schemas";
import { PaymentsService } from "./payments.service";
import {
  StripeConnectService,
  type StripeConnectStatusResponse,
} from "./stripe-connect.service";
import { StripeWebhookService } from "./stripe-webhook.service";
import type {
  CreatePaymentResponse,
  PendingPaymentResponse,
  PaymentStatusResponse,
  SavedCardResponse,
  SetupIntentResponse,
} from "./payments.types";
import { StripeCardService } from "./stripe-card.service";

@Controller("payments")
export class PaymentsController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly stripeWebhookService: StripeWebhookService,
    private readonly stripeConnectService: StripeConnectService,
    private readonly stripeCardService: StripeCardService
  ) {}

  @Post("webhook")
  @Public()
  @HttpCode(HttpStatus.OK)
  handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers("stripe-signature") signature: string
  ): Promise<void> {
    return this.stripeWebhookService.handle(
      req.rawBody ?? Buffer.alloc(0),
      signature
    );
  }

  @Post()
  @Roles("RIDER")
  createIntent(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createPaymentSchema)) dto: CreatePaymentInput
  ): Promise<CreatePaymentResponse> {
    return this.paymentsService.createIntent(user.id, dto.rideId);
  }

  @Post("setup-intent")
  @Roles("RIDER")
  createSetupIntent(
    @CurrentUser() user: AuthUser
  ): Promise<SetupIntentResponse> {
    return this.stripeCardService.createSetupIntent(user.id, user.email);
  }

  @Post("setup-intent/verify")
  @Roles("RIDER")
  verifySetupIntent(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(verifySetupIntentSchema))
    dto: VerifySetupIntentInput
  ): Promise<SavedCardResponse> {
    return this.paymentsService.verifySetupIntent(user.id, dto.setupIntentId);
  }

  @Get("card")
  @Roles("RIDER")
  getSavedCard(@CurrentUser() user: AuthUser): Promise<SavedCardResponse> {
    return this.stripeCardService.getSavedCard(user.id);
  }

  @Get("pending")
  @Roles("RIDER")
  getPendingPayment(
    @CurrentUser() user: AuthUser
  ): Promise<PendingPaymentResponse> {
    return this.paymentsService.getPendingPayment(user.id);
  }

  @Post("payouts/account")
  @Roles("DRIVER")
  async createPayoutAccount(
    @CurrentUser() user: AuthUser
  ): Promise<{ url: string }> {
    const driverId = await this.stripeConnectService.getDriverIdForUser(
      user.id
    );

    await this.stripeConnectService.ensureAccount(driverId, user.email);

    return this.stripeConnectService.createOnboardingLink(driverId, "", "");
  }

  @Get("payouts/status")
  @Roles("DRIVER")
  async getPayoutStatus(
    @CurrentUser() user: AuthUser
  ): Promise<StripeConnectStatusResponse> {
    const driverId = await this.stripeConnectService.getDriverIdForUser(
      user.id
    );

    return this.stripeConnectService.getStatus(driverId);
  }

  @Get(":id")
  @Roles("RIDER")
  getPayment(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string
  ): Promise<PaymentStatusResponse> {
    return this.paymentsService
      .getPayment(user.id, id)
      .then((payment) => ({ payment }));
  }
}
