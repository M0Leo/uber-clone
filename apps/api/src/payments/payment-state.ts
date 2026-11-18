import type { PaymentStatus } from "../generated/prisma/client";

const ALLOWED_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  PENDING: ["PROCESSING", "SUCCEEDED", "FAILED", "CANCELLED"],
  PROCESSING: ["SUCCEEDED", "FAILED", "CANCELLED"],
  SUCCEEDED: ["REFUNDED", "PARTIALLY_REFUNDED"],
  FAILED: ["SUCCEEDED", "CANCELLED"],
  CANCELLED: ["SUCCEEDED"],
  REFUNDED: [],
  PARTIALLY_REFUNDED: ["REFUNDED"],
};

export function canTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  return from !== to && ALLOWED_TRANSITIONS[from].includes(to);
}
