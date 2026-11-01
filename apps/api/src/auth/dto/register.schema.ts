import { z } from "zod";
import { emailSchema, passwordSchema, phoneSchema } from "./password.schema";

export const registerSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters long")
    .max(100, "Full name must be at most 100 characters long"),
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
  role: z.enum(["RIDER", "DRIVER"]).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
