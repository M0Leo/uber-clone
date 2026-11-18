import { apiRequest } from "./api-client"
import type {
  CreatePaymentResponse,
  PaymentStatusResponse,
  PendingPaymentResponse,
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

  get(paymentId: string, token: string) {
    return apiRequest<PaymentStatusResponse>(`/payments/${paymentId}`, {
      token,
    })
  },
}
