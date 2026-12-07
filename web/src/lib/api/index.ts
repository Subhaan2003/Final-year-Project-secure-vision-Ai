import { config } from "@/lib/config";
import { tokenStore } from "@/lib/auth/token-store";
import { createApiClient } from "./client";
import type { TokenResponse } from "./types";

/** POST /auth/refresh — the httpOnly refresh cookie authenticates the call. */
async function refreshAccessToken(): Promise<string | null> {
  const response = await fetch(`${config.apiBaseUrl}/auth/refresh`, {
    method: "POST",
    headers: { Accept: "application/json" },
    credentials: "include",
  });
  if (!response.ok) return null;
  const body = (await response.json()) as TokenResponse;
  tokenStore.set(body.access_token);
  return body.access_token;
}

/** The app-wide API client. Screens call endpoint functions, not this directly. */
export const api = createApiClient({
  baseUrl: config.apiBaseUrl,
  getAccessToken: tokenStore.get,
  refreshAccessToken,
  onAuthFailure: tokenStore.clear,
});

export { ApiError } from "./errors";
