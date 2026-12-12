import { z } from "zod";

const configSchema = z.object({
  apiMode: z.enum(["mock", "live"]),
  apiBaseUrl: z
    .url({ protocol: /^https?$/ })
    .transform((url) => url.replace(/\/+$/, "")),
});

export type AppConfig = z.infer<typeof configSchema>;
export type ApiMode = AppConfig["apiMode"];

/** Live mode default: the FastAPI backend on this computer (local development). */
export const DEFAULT_API_BASE_URL = "http://localhost:8000/api/v1";

/**
 * Mock mode default: the site's own address, so a hosted mock build (e.g. on
 * Vercel) never sends anything to localhost. The Mock Service Worker answers
 * these requests inside the browser; nothing is served at this path.
 */
export function mockApiBaseUrl(origin: string | undefined): string {
  return `${origin ?? "http://localhost:3000"}/api/v1`;
}

function browserOrigin(): string | undefined {
  return typeof window !== "undefined" && window.location.origin !== "null" ? window.location.origin : undefined;
}

/**
 * Validates the public environment settings. Throws on invalid values so a
 * misconfigured build fails loudly instead of silently calling the wrong API.
 * With nothing set the app runs in mock mode and needs no backend.
 *
 * Live mode picks the API address in this order:
 * 1. NEXT_PUBLIC_API_BASE_URL (local development: the backend on this computer);
 * 2. NEXT_PUBLIC_SITE_URL set (hosted, e.g. Vercel): this site's own /api/v1,
 *    which next.config.ts forwards to BACKEND_URL, so the browser never calls
 *    the backend directly and the refresh cookie stays on this site;
 * 3. otherwise http://localhost:8000/api/v1.
 */
export function parseConfig(
  env: {
    NEXT_PUBLIC_API_MODE?: string;
    NEXT_PUBLIC_API_BASE_URL?: string;
    NEXT_PUBLIC_SITE_URL?: string;
  },
  /** The page's address in the browser; null on the server. */
  origin: string | null = browserOrigin() ?? null,
): AppConfig {
  const apiMode = env.NEXT_PUBLIC_API_MODE || "mock";
  const siteUrl = env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  let apiBaseUrl = env.NEXT_PUBLIC_API_BASE_URL;
  if (!apiBaseUrl) {
    if (apiMode === "mock") apiBaseUrl = mockApiBaseUrl(origin ?? undefined);
    // In the browser use the address the page was opened on (also right for
    // Vercel preview addresses); on the server, the configured site address.
    else if (siteUrl) apiBaseUrl = `${origin ?? siteUrl}/api/v1`;
    else apiBaseUrl = DEFAULT_API_BASE_URL;
  }
  const result = configSchema.safeParse({ apiMode, apiBaseUrl });
  if (!result.success) {
    throw new Error(`Invalid web configuration: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}

// Each variable is referenced explicitly so Next.js inlines it at build time.
export const config: AppConfig = parseConfig({
  NEXT_PUBLIC_API_MODE: process.env.NEXT_PUBLIC_API_MODE,
  NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
});

/** Absolute URL for an API path such as "/auth/login". */
export function apiUrl(path: string, baseUrl: string = config.apiBaseUrl): string {
  return `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
}
