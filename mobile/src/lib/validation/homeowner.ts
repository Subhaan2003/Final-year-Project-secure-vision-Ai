import { z } from "zod";
import { fullNameSchema, phoneSchema } from "./account";

/**
 * Homeowner fields (UP-02), the same as web/src/lib/validation/homeowner.ts: keep
 * them in step. Full name and phone use the same rules as the profile (UP-05).
 */
export const emailSchema = z
  .string()
  .trim()
  .min(1, "Enter an email address.")
  .max(254, "Use at most 254 characters.")
  .pipe(z.email("Enter a valid email address."))
  .transform((v) => v.toLowerCase());

export const homeownerSchema = z.object({
  full_name: fullNameSchema,
  email: emailSchema,
  phone: phoneSchema,
});

export type HomeownerInput = z.input<typeof homeownerSchema>;
export type HomeownerValues = z.output<typeof homeownerSchema>;
