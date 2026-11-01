import { z } from "zod";

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address").max(255));

export const phoneSchema = z
  .string()
  .trim()
  .regex(
    /^\+?[0-9]{8,15}$/,
    "Enter a valid phone number (8-15 digits, optional leading +)",
  );

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters long")
  .max(128, "Password must be at most 128 characters long")
  .regex(/[A-Za-z]/, "Password must contain at least one letter")
  .regex(/[0-9]/, "Password must contain at least one number");
