import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";

import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import type { AuthUser } from "../auth/types/auth-user.type";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import {
  createPaymentSchema,
  type CreatePaymentInput,
} from "./dto/payment.schemas";
import { PaymentsService } from "./payments.service";
import type {
  CreatePaymentResponse,
  PendingPaymentResponse,
  PaymentStatusResponse,
} from "./payments.types";

@Controller("payments")
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  @Roles("RIDER")
  createIntent(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createPaymentSchema)) dto: CreatePaymentInput
  ): Promise<CreatePaymentResponse> {
    return this.paymentsService.createIntent(user.id, dto.rideId);
  }

  @Get("pending")
  @Roles("RIDER")
  getPendingPayment(
    @CurrentUser() user: AuthUser
  ): Promise<PendingPaymentResponse> {
    return this.paymentsService.getPendingPayment(user.id);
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
