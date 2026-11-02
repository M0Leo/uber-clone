import { z } from "zod";

export const updateDriverSchema = z
  .object({
    licenseNumber: z
      .string()
      .trim()
      .min(1, "License number is required")
      .max(50, "License number must be at most 50 characters long")
      .optional(),
  })
  .refine((data) => data.licenseNumber !== undefined, {
    message: "Provide at least one field to update",
  });

export type UpdateDriverInput = z.infer<typeof updateDriverSchema>;
