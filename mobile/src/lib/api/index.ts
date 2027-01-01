import { apiBaseUrl, apiMode } from "@/lib/config";
import { mockFetch } from "@/mocks/server";
import { createApiClient } from "./client";

/**
 * The signed-in session's access token. Kept in memory for API calls; the auth
 * context also saves it in the phone's secure storage (expo-secure-store).
 */
let accessToken: string | null = null;
const unauthorizedListeners = new Set<() => void>();

export const session = {
  getAccessToken: () => accessToken,
  setAccessToken: (token: string | null) => {
    accessToken = token;
  },
  /** Runs `listener` whenever the API refuses the token. Returns an unsubscribe. */
  onUnauthorized: (listener: () => void) => {
    unauthorizedListeners.add(listener);
    return () => {
      unauthorizedListeners.delete(listener);
    };
  },
};

/** The phone's fetch, or the in-app mock API in mock mode. */
export const appFetch: typeof fetch = apiMode() === "mock" ? mockFetch : (input, init) => fetch(input, init);

export const api = createApiClient({
  baseUrl: apiBaseUrl(),
  getAccessToken: session.getAccessToken,
  onUnauthorized: () => unauthorizedListeners.forEach((listener) => listener()),
  fetchImpl: appFetch,
});
