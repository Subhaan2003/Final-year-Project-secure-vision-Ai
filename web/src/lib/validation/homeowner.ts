import { z } from "zod";

/** Homeowner fields (UP-02), shared by the forms and the mock API. */
export const fullNameSchema = z
  .string()
  .trim()
  .min(2, "Enter the full name (at least 2 characters).")
  .max(100, "Use at most 100 characters.");

export const emailSchema = z
  .string()
  .trim()
  .min(1, "Enter an email address.")
  .max(254, "Use at most 254 characters.")
  .pipe(z.email("Enter a valid email address."))
  .transform((v) => v.toLowerCase());

export const phoneSchema = z
  .string()
  .trim()
  .min(1, "Enter a phone number.")
  .regex(/^\+?[0-9][0-9\s-]{6,19}$/, "Enter a valid phone number, e.g. +92 300 1234567.");

export const homeownerSchema = z.object({
  full_name: fullNameSchema,
  email: emailSchema,
  phone: phoneSchema,
});

export type HomeownerInput = z.input<typeof homeownerSchema>;
export type HomeownerValues = z.output<typeof homeownerSchema>;

/** Turns zod issues into { field: message } like the API's 422 details. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}
