import { apiRequest } from "./api-client"
import type {
  CreatePaymentResponse,
  PaymentStatusResponse,
  PayoutAccountResponse,
  PayoutStatusResponse,
  PendingPaymentResponse,
  SavedCardResponse,
  SetupIntentResponse,
} from "./payment-types"

export const paymentsApi = {
  createIntent(rideId: string, token: string) {
    return apiRequest<CreatePaymentResponse>("/payments", {
      method: "POST",
      body: { rideId },
      token,
    })
  },

  pending(token: string) {
    return apiRequest<PendingPaymentResponse>("/payments/pending", { token })
  },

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

  get(paymentId: string, token: string) {
    return apiRequest<PaymentStatusResponse>(`/payments/${paymentId}`, {
      token,
    })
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
