import { z } from "zod";

const configSchema = z.object({
  apiMode: z.enum(["mock", "live"]),
  apiBaseUrl: z
    .url({ protocol: /^https?$/ })
    .transform((url) => url.replace(/\/+$/, "")),
});

export type AppConfig = z.infer<typeof configSchema>;
export type ApiMode = AppConfig["apiMode"];

export const DEFAULT_API_BASE_URL = "http://localhost:8000/api/v1";

/**
 * Validates the public environment settings. Throws on invalid values so a
 * misconfigured build fails loudly instead of silently calling the wrong API.
 */
export function parseConfig(env: {
  NEXT_PUBLIC_API_MODE?: string;
  NEXT_PUBLIC_API_BASE_URL?: string;
}): AppConfig {
  const result = configSchema.safeParse({
    apiMode: env.NEXT_PUBLIC_API_MODE || "mock",
    apiBaseUrl: env.NEXT_PUBLIC_API_BASE_URL || DEFAULT_API_BASE_URL,
  });
  if (!result.success) {
    throw new Error(`Invalid web configuration: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}

// Each variable is referenced explicitly so Next.js inlines it at build time.
export const config: AppConfig = parseConfig({
  NEXT_PUBLIC_API_MODE: process.env.NEXT_PUBLIC_API_MODE,
  NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL,
});

/** Absolute URL for an API path such as "/auth/login". */
export function apiUrl(path: string, baseUrl: string = config.apiBaseUrl): string {
  return `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
}
