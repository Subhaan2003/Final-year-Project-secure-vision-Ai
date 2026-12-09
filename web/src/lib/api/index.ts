import { config } from "@/lib/config";
import { tokenStore } from "@/lib/auth/token-store";
import { createApiClient } from "./client";
import { readyFetch } from "./ready";
import type { TokenResponse } from "./types";

/**
 * POST /auth/refresh — the httpOnly refresh cookie authenticates the call.
 * Stores and returns the new access token, or null if the session is over.
 */
export async function refreshAccessToken(): Promise<string | null> {
  try {
    const response = await readyFetch(`${config.apiBaseUrl}/auth/refresh`, {
      method: "POST",
      headers: { Accept: "application/json" },
      credentials: "include",
    });
    if (!response.ok) return null;
    const body = (await response.json()) as TokenResponse;
    tokenStore.set(body.access_token);
    return body.access_token;
  } catch {
    return null;
  }
}

/** The app-wide API client. Screens call endpoint functions, not this directly. */
export const api = createApiClient({
  baseUrl: config.apiBaseUrl,
  getAccessToken: tokenStore.get,
  refreshAccessToken,
  onAuthFailure: tokenStore.clear,
  fetchImpl: readyFetch,
});

export { ApiError } from "./errors";
