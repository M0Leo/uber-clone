import { z } from "zod";

export const verifySetupIntentSchema = z.object({
  setupIntentId: z.string().min(1),
});

export type VerifySetupIntentInput = z.infer<typeof verifySetupIntentSchema>;
