import { ConfigService } from "@nestjs/config";
import Stripe from "stripe";

export const STRIPE_CLIENT = "STRIPE_CLIENT";

export const stripeProvider = {
  provide: STRIPE_CLIENT,
  useFactory: (config: ConfigService): Stripe =>
    new Stripe(config.getOrThrow<string>("STRIPE_SECRET_KEY"), {
      apiVersion: Stripe.API_VERSION,
      maxNetworkRetries: 2,
    }),
  inject: [ConfigService],
};
