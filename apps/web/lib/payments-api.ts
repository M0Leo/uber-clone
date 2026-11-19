import { apiRequest } from "./api-client"
import type {
  PayoutAccountResponse,
  PayoutStatusResponse,
  SavedCardResponse,
  SetupIntentResponse,
} from "./payment-types"

export const paymentsApi = {
  createSetupIntent(token: string) {
    return apiRequest<SetupIntentResponse>("/payments/setup-intent", {
      method: "POST",
      token,
    })
  },

  verifySetupIntent(setupIntentId: string, token: string) {
    return apiRequest<SavedCardResponse>("/payments/setup-intent/verify", {
      method: "POST",
      body: { setupIntentId },
      token,
    })
  },

  savedCard(token: string) {
    return apiRequest<SavedCardResponse>("/payments/card", { token })
  },

  createPayoutAccount(token: string) {
    return apiRequest<PayoutAccountResponse>("/payments/payouts/account", {
      method: "POST",
      token,
    })
  },

  payoutStatus(token: string) {
    return apiRequest<PayoutStatusResponse>("/payments/payouts/status", {
      token,
    })
  },
}
