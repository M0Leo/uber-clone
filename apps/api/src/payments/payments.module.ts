import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue } from "bullmq";

import { PrismaModule } from "../prisma/prisma.module";
import { OutboxDispatcherService } from "./outbox-dispatcher.service";
import {
  createBullConnectionOptions,
  PaymentJobsProcessor,
  POST_PAYMENT_QUEUE,
} from "./payment-jobs.processor";
import { PaymentsController } from "./payments.controller";
import { PaymentsService } from "./payments.service";
import { PAYMENT_QUEUE } from "./payments.types";
import { stripeProvider } from "./stripe.provider";
import { StripeCardService } from "./stripe-card.service";
import { StripeConnectService } from "./stripe-connect.service";
import { StripeWebhookService } from "./stripe-webhook.service";

const paymentQueueProvider = {
  provide: PAYMENT_QUEUE,
  useFactory: (config: ConfigService): Queue =>
    new Queue(POST_PAYMENT_QUEUE, {
      connection: createBullConnectionOptions(config),
    }),
  inject: [ConfigService],
};

@Module({
  imports: [PrismaModule],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    StripeCardService,
    StripeConnectService,
    StripeWebhookService,
    OutboxDispatcherService,
    PaymentJobsProcessor,
    paymentQueueProvider,
    stripeProvider,
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
