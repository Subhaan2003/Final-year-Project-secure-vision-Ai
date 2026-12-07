import { http, HttpResponse } from "msw";
import { apiUrl } from "@/lib/config";
import type { MeResponse } from "@/lib/api/types";
import { getDb, toUser, type MockUser } from "../db";
import { authenticate } from "../http";

export function meResponse(user: MockUser): MeResponse {
  return {
    user: toUser(user),
    session_idle_timeout_minutes: getDb().settings.session_idle_timeout_minutes,
  };
}

export const meHandlers = [
  http.get(apiUrl("/me"), ({ request }) => {
    const user = authenticate(request);
    if (user instanceof Response) return user;
    return HttpResponse.json<MeResponse>(meResponse(user));
  }),
];
