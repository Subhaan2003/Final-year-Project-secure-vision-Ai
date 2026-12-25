/**
 * App settings from mobile/.env.local (see .env.example). EXPO_PUBLIC_ values are
 * built into the app, so they must never hold secrets.
 */
export type ApiMode = "mock" | "live";

const MOCK_BASE_URL = "https://mock.securevision.invalid/api/v1";

export function apiMode(): ApiMode {
  return process.env.EXPO_PUBLIC_API_MODE === "live" ? "live" : "mock";
}

/** Base URL of the FastAPI API, with /api/v1 and no trailing slash. */
export function apiBaseUrl(): string {
  if (apiMode() === "mock") return MOCK_BASE_URL;
  const url = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();
  return (url || "http://localhost:8000/api/v1").replace(/\/+$/, "");
}

/** Web app address for pages the phone opens in the browser (forgot password). */
export function webUrl(): string | null {
  const url = process.env.EXPO_PUBLIC_WEB_URL?.trim();
  return url ? url.replace(/\/+$/, "") : null;
}
