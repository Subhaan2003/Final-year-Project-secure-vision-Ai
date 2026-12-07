import { api } from "@/lib/api";
import type { HealthResponse } from "@/lib/api/types";

/** GET /health — unauthenticated liveness check of the API. */
export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return api.get<HealthResponse>("/health", { auth: false, signal });
}
