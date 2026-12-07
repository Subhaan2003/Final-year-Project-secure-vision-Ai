import { http, HttpResponse } from "msw";
import { apiUrl } from "@/lib/config";
import type { HealthResponse } from "@/lib/api/types";

export const systemHandlers = [
  http.get(apiUrl("/health"), () => HttpResponse.json<HealthResponse>({ status: "ok" })),
];
