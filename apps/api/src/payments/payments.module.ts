import { Module } from "@nestjs/common";

import { PrismaModule } from "../prisma/prisma.module";
import { PaymentsController } from "./payments.controller";
import { PaymentsService } from "./payments.service";
import { stripeProvider } from "./stripe.provider";
import { StripeWebhookService } from "./stripe-webhook.service";

@Module({
  imports: [PrismaModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, StripeWebhookService, stripeProvider],
})
export class PaymentsModule {}
