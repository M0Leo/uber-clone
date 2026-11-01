import { z } from "zod";
import { emailSchema } from "./password.schema";

export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(1, "Password is required")
    .max(128, "Password must be at most 128 characters long"),
});

export type LoginInput = z.infer<typeof loginSchema>;
