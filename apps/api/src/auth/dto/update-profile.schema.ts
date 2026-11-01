import { z } from "zod";
import { phoneSchema } from "./password.schema";

export const updateProfileSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters long")
      .max(100, "Full name must be at most 100 characters long")
      .optional(),
    phone: phoneSchema.optional(),
    photoUrl: z.union([z.url("Enter a valid URL").max(2048), z.null()]).optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Provide at least one field to update",
  });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
