import { z } from "zod";

export const createPaymentSchema = z.object({
  rideId: z.string().uuid(),
});

export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
