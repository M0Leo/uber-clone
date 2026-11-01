import { z } from "zod";

export const refreshSchema = z
  .object({
    refreshToken: z.string().min(1, "Refresh token is required").optional(),
  })
  .optional();

export type RefreshInput = z.infer<typeof refreshSchema>;
