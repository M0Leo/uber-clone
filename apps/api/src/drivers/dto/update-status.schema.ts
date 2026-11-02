import { z } from "zod";

export const updateDriverStatusSchema = z
  .object({
    isOnline: z.boolean().optional(),
    isAvailable: z.boolean().optional(),
  })
  .refine(
    (data) => data.isOnline !== undefined || data.isAvailable !== undefined,
    { message: "Provide at least one field to update" },
  );

export type UpdateDriverStatusInput = z.infer<typeof updateDriverStatusSchema>;
