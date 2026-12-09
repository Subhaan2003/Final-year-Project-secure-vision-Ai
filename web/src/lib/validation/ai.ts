import { z } from "zod";

/** The four AI features (fixed project scope), switchable per camera (CM-05). */
export const AI_FEATURES = [
  {
    key: "person_tracking",
    label: "Person detection and tracking",
    description: "Detects people and follows them within this camera using temporary IDs. No identity matching.",
  },
  {
    key: "unauthorized_entry",
    label: "Potential unauthorized entry",
    description:
      "Flags a tracked person entering a restricted zone or crossing a boundary line you draw. Needs person tracking.",
  },
  {
    key: "suspicious_activity",
    label: "Suspicious activity",
    description:
      "Face-obscured or masked person (for your review) and loitering over 60 seconds in a zone. Needs person tracking.",
  },
  {
    key: "fire_smoke",
    label: "Fire and smoke",
    description: "Flags visual signs of possible fire or smoke. Works on its own, without person tracking.",
  },
] as const;

export type AiFeatureKey = (typeof AI_FEATURES)[number]["key"];

/** Features that work on tracked people and so need person tracking on. */
export const NEEDS_PERSON_TRACKING: AiFeatureKey[] = ["unauthorized_entry", "suspicious_activity"];

export const aiFeaturesSchema = z
  .object({
    person_tracking: z.boolean(),
    unauthorized_entry: z.boolean(),
    suspicious_activity: z.boolean(),
    fire_smoke: z.boolean(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.person_tracking) return;
    for (const key of NEEDS_PERSON_TRACKING) {
      if (v[key]) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: "Turn on person detection and tracking first.",
        });
      }
    }
  });

export type AiFeatures = z.output<typeof aiFeaturesSchema>;

/** Defaults for a new camera. */
export const DEFAULT_AI_FEATURES: AiFeatures = {
  person_tracking: true,
  unauthorized_entry: true,
  suspicious_activity: true,
  fire_smoke: true,
};
