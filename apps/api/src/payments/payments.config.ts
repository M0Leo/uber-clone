import type { ConfigService } from "@nestjs/config";

export interface StripeConnectUrls {
  refreshUrl: string;
  returnUrl: string;
}

export function readStripeConnectUrls(config: ConfigService): StripeConnectUrls {
  return {
    refreshUrl: config.get<string>("STRIPE_CONNECT_REFRESH_URL") ?? "",
    returnUrl: config.get<string>("STRIPE_CONNECT_RETURN_URL") ?? "",
  };
}
