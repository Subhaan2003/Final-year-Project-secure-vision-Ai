import { z } from "zod";

/**
 * Password policy shared by the forms and the mock API. The FastAPI backend
 * must enforce the same rules.
 */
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

/** New password + confirmation, used by reset, set and change-password forms. */
export const newPasswordWithConfirmSchema = z
  .object({
    new_password: newPasswordSchema,
    confirm_password: z.string().min(1, "Confirm your new password."),
  })
  .refine((v) => v.new_password === v.confirm_password, {
    path: ["confirm_password"],
    message: "The passwords do not match.",
  });
