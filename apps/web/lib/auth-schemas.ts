import { z } from "zod"

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address").max(255))

const phoneSchema = z
  .string()
  .trim()
  .regex(
    /^\+?[0-9]{8,15}$/,
    "Enter a valid phone number (8-15 digits, optional leading +)",
  )

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters long")
  .max(128, "Password must be at most 128 characters long")
  .regex(/[A-Za-z]/, "Password must contain at least one letter")
  .regex(/[0-9]/, "Password must contain at least one number")

export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(1, "Password is required")
    .max(128, "Password must be at most 128 characters long"),
})

export const registerSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters long")
    .max(100, "Full name must be at most 100 characters long"),
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
  role: z.enum(["RIDER", "DRIVER"]),
})

export type LoginValues = z.infer<typeof loginSchema>
export type RegisterValues = z.infer<typeof registerSchema>

export function toFieldErrors(error: z.ZodError): Record<string, string> {
  return error.issues.reduce<Record<string, string>>((result, issue) => {
    const field = issue.path[0]

    if (typeof field === "string") {
      result[field] ??= issue.message
    }

    return result
  }, {})
}
