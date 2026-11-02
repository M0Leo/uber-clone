import { z } from "zod";

export const createVehicleSchema = z.object({
  make: z
    .string()
    .trim()
    .min(1, "Make is required")
    .max(50, "Make must be at most 50 characters long"),
  model: z
    .string()
    .trim()
    .min(1, "Model is required")
    .max(50, "Model must be at most 50 characters long"),
  color: z
    .string()
    .trim()
    .min(1, "Color is required")
    .max(30, "Color must be at most 30 characters long"),
  plateNumber: z
    .string()
    .trim()
    .min(1, "Plate number is required")
    .max(20, "Plate number must be at most 20 characters long"),
});

export type CreateVehicleInput = z.infer<typeof createVehicleSchema>;
