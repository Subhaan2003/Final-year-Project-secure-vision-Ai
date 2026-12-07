import { z } from "zod";
import { fullNameSchema, phoneSchema } from "./homeowner";

/**
 * Profile fields a user may edit themselves (UP-05). Phone is required for
 * Homeowners and optional for Administrators. Email is not editable here.
 */
export function profileSchema(phoneRequired: boolean) {
  return z
    .object({
      full_name: fullNameSchema,
      phone: phoneRequired ? phoneSchema : z.union([z.literal(""), phoneSchema]),
    })
    .strict();
}

export type ProfileValues = z.output<ReturnType<typeof profileSchema>>;
