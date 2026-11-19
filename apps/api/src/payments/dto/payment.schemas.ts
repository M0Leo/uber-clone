import { z } from "zod";

export const createPaymentSchema = z.object({
  rideId: z.string().uuid(),
});

export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;

export const verifySetupIntentSchema = z.object({
  setupIntentId: z.string().min(1),
});

export type VerifySetupIntentInput = z.infer<typeof verifySetupIntentSchema>;
