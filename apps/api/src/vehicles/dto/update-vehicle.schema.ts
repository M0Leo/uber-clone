import { z } from "zod";

export const updateVehicleSchema = z
  .object({
    make: z
      .string()
      .trim()
      .min(1, "Make is required")
      .max(50, "Make must be at most 50 characters long")
      .optional(),
    model: z
      .string()
      .trim()
      .min(1, "Model is required")
      .max(50, "Model must be at most 50 characters long")
      .optional(),
    color: z
      .string()
      .trim()
      .min(1, "Color is required")
      .max(30, "Color must be at most 30 characters long")
      .optional(),
    plateNumber: z
      .string()
      .trim()
      .min(1, "Plate number is required")
      .max(20, "Plate number must be at most 20 characters long")
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update",
  });

export type UpdateVehicleInput = z.infer<typeof updateVehicleSchema>;
