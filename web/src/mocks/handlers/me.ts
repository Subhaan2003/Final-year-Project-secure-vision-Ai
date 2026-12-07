import { http, HttpResponse } from "msw";
import { apiUrl } from "@/lib/config";
import type { ChangePasswordRequest, MeResponse } from "@/lib/api/types";
import { fieldErrors } from "@/lib/validation/fields";
import { passwordProblem } from "@/lib/validation/password";
import { profileSchema } from "@/lib/validation/profile";
import { getDb, saveDb, toUser, type MockUser } from "../db";
import { apiError, authenticate, readJson, REFRESH_COOKIE, revokeAllSessions, validationError } from "../http";

export function meResponse(user: MockUser): MeResponse {
  return {
    user: toUser(user),
    session_idle_timeout_minutes: getDb().settings.session_idle_timeout_minutes,
  };
}

function bearer(request: Request): string {
  const header = request.headers.get("Authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

export const meHandlers = [
  http.get(apiUrl("/me"), ({ request }) => {
    const user = authenticate(request);
    if (user instanceof Response) return user;
    return HttpResponse.json<MeResponse>(meResponse(user));
  }),

  http.patch(apiUrl("/me"), async ({ request }) => {
    const user = authenticate(request);
    if (user instanceof Response) return user;
    const body = await readJson<Record<string, unknown>>(request);
    if ("email" in body) {
      return validationError({ email: "Only an Administrator can change your email address." });
    }
    const parsed = profileSchema(user.role === "Homeowner").partial().safeParse(body);
    if (!parsed.success) return validationError(fieldErrors(parsed.error));
    Object.assign(user, parsed.data);
    saveDb();
    return HttpResponse.json<MeResponse>(meResponse(user));
  }),

  http.post(apiUrl("/me/password"), async ({ request, cookies }) => {
    const user = authenticate(request);
    if (user instanceof Response) return user;
    const body = await readJson<ChangePasswordRequest>(request);
    if (typeof body.current_password !== "string" || body.current_password !== user.password) {
      return apiError(400, "INVALID_CURRENT_PASSWORD", "Your current password is not correct.", {
        fields: { current_password: "Your current password is not correct." },
      });
    }
    const problem = passwordProblem(body.new_password);
    if (problem) return validationError({ new_password: problem });
    if (body.new_password === body.current_password) {
      return validationError({ new_password: "Choose a password different from your current one." });
    }
    user.password = body.new_password!;
    // Stay signed in here; every other session must sign in again.
    revokeAllSessions(user.id, { accessToken: bearer(request), refreshToken: cookies[REFRESH_COOKIE] });
    saveDb();
    return new HttpResponse(null, { status: 204 });
  }),
];
