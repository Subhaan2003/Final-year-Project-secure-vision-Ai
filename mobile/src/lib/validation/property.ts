import { z } from "zod";

/** Property fields (UP-04), the same as web/src/lib/validation/property.ts: keep them in step. */
export const propertySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Enter a name (at least 2 characters), e.g. “Home”.")
      .max(100, "Use at most 100 characters."),
    address: z.string().trim().min(5, "Enter the street address.").max(200, "Use at most 200 characters."),
    city: z.string().trim().min(2, "Enter the city.").max(60, "Use at most 60 characters."),
  })
  .strict();

export type PropertyValues = z.output<typeof propertySchema>;
