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

export interface SetupIntentResponse {
  clientSecret: string
  publishableKey: string
}

export interface SavedCardResponse {
  card: { brand: string; last4: string } | null
}

export interface PendingPaymentResponse {
  payment: RidePayment | null
  ride: Ride | null
}

export interface PayoutAccountResponse {
  url: string
}

export interface PayoutStatusResponse {
  accountId: string | null
  onboarded: boolean
  chargesEnabled: boolean
  payoutsEnabled: boolean
  detailsSubmitted: boolean
}

export const payoutKeys = {
  all: ["payouts"] as const,
  status: () => [...payoutKeys.all, "status"] as const,
}

export const paymentKeys = {
  all: ["payments"] as const,
  pending: () => [...paymentKeys.all, "pending"] as const,
  card: () => [...paymentKeys.all, "card"] as const,
  detail: (paymentId: string | null | undefined) =>
    [...paymentKeys.all, "detail", paymentId] as const,
}
