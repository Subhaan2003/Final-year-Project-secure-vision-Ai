import { http, HttpResponse } from "msw";
import { apiUrl } from "@/lib/config";
import type {
  ChangePasswordRequest,
  DisableTotpRequest,
  MeResponse,
  TotpSetupResponse,
} from "@/lib/api/types";
import { fieldErrors } from "@/lib/validation/fields";
import { passwordProblem } from "@/lib/validation/password";
import { profileSchema } from "@/lib/validation/profile";
import { clock } from "../clock";
import { getDb, saveDb, toUser, type MockUser } from "../db";
import {
  apiError,
  authenticate,
  readJson,
  REFRESH_COOKIE,
  revokeAllSessions,
  validationError,
} from "../http";
import { generateTotpSecret, otpauthUri, verifyTotp } from "../totp";

export function meResponse(user: MockUser): MeResponse {
  return {
    user: toUser(user),
    preferences: { ...user.preferences },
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

  http.post(apiUrl("/me/totp/setup"), ({ request }) => {
    const user = authenticate(request);
    if (user instanceof Response) return user;
    if (user.totp_enabled) return apiError(409, "CONFLICT", "Two-factor authentication is already on.");
    user.totp_pending_secret = generateTotpSecret();
    saveDb();
    return HttpResponse.json<TotpSetupResponse>({
      secret: user.totp_pending_secret,
      otpauth_uri: otpauthUri(user.totp_pending_secret, user.email),
    });
  }),

  http.post(apiUrl("/me/totp/enable"), async ({ request }) => {
    const user = authenticate(request);
    if (user instanceof Response) return user;
    if (user.totp_enabled) return apiError(409, "CONFLICT", "Two-factor authentication is already on.");
    if (!user.totp_pending_secret) {
      return apiError(409, "CONFLICT", "Start the setup again to get a new QR code.");
    }
    const { code } = await readJson<{ code: string }>(request);
    if (!(await verifyTotp(user.totp_pending_secret, String(code ?? "").trim(), clock.now()))) {
      return apiError(400, "INVALID_TOTP_CODE", "The code is not correct.", {
        fields: { code: "The code is not correct. Check the time on your phone and try again." },
      });
    }
    user.totp_secret = user.totp_pending_secret;
    user.totp_pending_secret = null;
    user.totp_enabled = true;
    saveDb();
    return HttpResponse.json<MeResponse>(meResponse(user));
  }),

  http.post(apiUrl("/me/totp/disable"), async ({ request }) => {
    const user = authenticate(request);
    if (user instanceof Response) return user;
    if (!user.totp_enabled || !user.totp_secret) {
      return apiError(409, "CONFLICT", "Two-factor authentication is already off.");
    }
    const body = await readJson<DisableTotpRequest>(request);
    const fields: Record<string, string> = {};
    if (body.password !== user.password) fields.password = "Your password is not correct.";
    if (!(await verifyTotp(user.totp_secret, String(body.code ?? "").trim(), clock.now()))) {
      fields.code = "The code is not correct.";
    }
    if (Object.keys(fields).length) {
      return apiError(400, "VALIDATION_ERROR", "Check your password and code.", { fields });
    }
    user.totp_enabled = false;
    user.totp_secret = null;
    saveDb();
    return HttpResponse.json<MeResponse>(meResponse(user));
  }),

  /** LM-06: remember the live layout for the next login. */
  http.patch(apiUrl("/me/preferences"), async ({ request }) => {
    const user = authenticate(request);
    if (user instanceof Response) return user;
    const body = await readJson<{ live_layout: string }>(request);
    if (body.live_layout !== "1x1" && body.live_layout !== "2x2") {
      return validationError({ live_layout: "Choose 1x1 or 2x2." });
    }
    user.preferences.live_layout = body.live_layout;
    saveDb();
    return HttpResponse.json<MeResponse>(meResponse(user));
  }),
];
