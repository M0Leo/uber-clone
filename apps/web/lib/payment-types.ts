import type { Ride, RidePayment } from "./ride-types"

export interface CreatePaymentResponse {
  paymentId: string
  rideId: string
  attempt: number
  amount: string
  currency: string
  status: RidePayment["status"]
  clientSecret: string
  publishableKey: string
}

export interface PaymentStatusResponse {
  payment: RidePayment
}

export interface PendingPaymentResponse {
  payment: RidePayment | null
  ride: Ride | null
}

export const paymentKeys = {
  all: ["payments"] as const,
  pending: () => [...paymentKeys.all, "pending"] as const,
  detail: (paymentId: string | null | undefined) =>
    [...paymentKeys.all, "detail", paymentId] as const,
}
