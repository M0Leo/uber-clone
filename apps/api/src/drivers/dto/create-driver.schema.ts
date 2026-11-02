import { z } from "zod";

export const createDriverSchema = z.object({
  licenseNumber: z
    .string()
    .trim()
    .min(1, "License number is required")
    .max(50, "License number must be at most 50 characters long"),
});

export type CreateDriverInput = z.infer<typeof createDriverSchema>;
