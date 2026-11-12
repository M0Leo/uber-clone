import { z } from "zod";

export const updateDriverStatusSchema = z
  .object({
    isOnline: z.boolean().optional(),
    isAvailable: z.boolean().optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  })
  .refine(
    (data) =>
      data.isOnline !== undefined ||
      data.isAvailable !== undefined ||
      data.latitude !== undefined ||
      data.longitude !== undefined,
    { message: "Provide at least one field to update" },
  )
  .refine(
    (data) =>
      (data.latitude === undefined) === (data.longitude === undefined),
    { message: "Provide both latitude and longitude" },
  );

export type UpdateDriverStatusInput = z.infer<typeof updateDriverStatusSchema>;
