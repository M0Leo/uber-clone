import type { Payment, Ride } from "../drivers/drivers.types";

export const PAYMENT_QUEUE = "PAYMENT_QUEUE";

export interface CreatePaymentResponse {
  paymentId: string;
  rideId: string;
  attempt: number;
  amount: string;
  currency: string;
  status: Payment["status"];
  clientSecret: string;
  publishableKey: string;
}

export interface PaymentStatusResponse {
  payment: Payment;
}

export interface PendingPaymentResponse {
  payment: Payment | null;
  ride: Ride | null;
}

export interface SetupIntentResponse {
  clientSecret: string;
  publishableKey: string;
}

export interface SavedCardResponse {
  card: { brand: string; last4: string } | null;
}
