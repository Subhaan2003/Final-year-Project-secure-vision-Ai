import { z } from "zod";

/**
 * Profile and password rules (UP-05), the same as web/src/lib/validation/homeowner.ts,
 * profile.ts and password.ts: keep them in step. The backend checks them too.
 */
export const fullNameSchema = z
  .string()
  .trim()
  .min(2, "Enter the full name (at least 2 characters).")
  .max(100, "Use at most 100 characters.");

export const phoneSchema = z
  .string()
  .trim()
  .min(1, "Enter a phone number.")
  .regex(/^\+?[0-9][0-9\s-]{6,19}$/, "Enter a valid phone number, e.g. +92 300 1234567.");

/** Phone is required for Homeowners and optional for Administrators. Email is not editable. */
export function profileSchema(phoneRequired: boolean) {
  return z
    .object({
      full_name: fullNameSchema,
      phone: phoneRequired ? phoneSchema : z.union([z.literal(""), phoneSchema]),
    })
    .strict();
}

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const passwordRules = [
  `At least ${PASSWORD_MIN_LENGTH} characters`,
  "At least one letter",
  "At least one number",
] as const;

export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters.`)
  .regex(/[A-Za-z]/, "Include at least one letter.")
  .regex(/\d/, "Include at least one number.");

/** Returns the first policy problem, or null if the password is acceptable. */
export function passwordProblem(password: unknown): string | null {
  const result = newPasswordSchema.safeParse(password);
  return result.success ? null : result.error.issues[0].message;
}

export const SAME_PASSWORD_MESSAGE = "Choose a password different from your current one.";

/** The change-password form (as on the web). */
export const changePasswordSchema = z
  .object({
    current_password: z.string().min(1, "Enter your current password."),
    new_password: newPasswordSchema,
    confirm_password: z.string().min(1, "Confirm your new password."),
  })
  .refine((v) => v.new_password === v.confirm_password, {
    path: ["confirm_password"],
    message: "The passwords do not match.",
  })
  .refine((v) => v.new_password !== v.current_password, { path: ["new_password"], message: SAME_PASSWORD_MESSAGE });
