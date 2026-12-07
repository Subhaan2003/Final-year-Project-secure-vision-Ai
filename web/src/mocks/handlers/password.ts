import { http, HttpResponse } from "msw";
import { z } from "zod";
import { apiUrl } from "@/lib/config";
import type {
  ForgotPasswordRequest,
  PasswordTokenInfo,
  ResetPasswordRequest,
} from "@/lib/api/types";
import { passwordProblem } from "@/lib/validation/password";
import { clock } from "../clock";
import { findUserByEmail, getDb, saveDb, type MockPasswordToken } from "../db";
import { apiError, readJson, revokeAllSessions, validationError } from "../http";
import { sendPasswordLink } from "../mailer";

/** Finds a usable link token, or returns the error response to send. */
function checkToken(token: unknown): MockPasswordToken | Response {
  const db = getDb();
  const found = typeof token === "string" ? db.passwordTokens.find((t) => t.token === token) : null;
  if (!found) return apiError(400, "TOKEN_INVALID", "This link is not valid.");
  if (found.used || found.expires_at <= clock.now()) {
    return apiError(410, "TOKEN_EXPIRED", "This link has expired or has already been used.");
  }
  const user = db.users.find((u) => u.id === found.user_id);
  if (!user || user.status === "deactivated") {
    return apiError(400, "TOKEN_INVALID", "This link is not valid.");
  }
  return found;
}

export const passwordHandlers = [
  http.post(apiUrl("/auth/password/forgot"), async ({ request }) => {
    const body = await readJson<ForgotPasswordRequest>(request);
    if (!z.email().safeParse(typeof body.email === "string" ? body.email.trim() : "").success) {
      return validationError({ email: "Enter a valid email address." });
    }
    const user = findUserByEmail(body.email!);
    // Same response whether or not the account exists (no account enumeration).
    if (user && user.status !== "deactivated") {
      sendPasswordLink(user, user.status === "invited" ? "set" : "reset");
      saveDb();
    }
    return new HttpResponse(null, { status: 202 });
  }),

  http.post(apiUrl("/auth/password/verify"), async ({ request }) => {
    const body = await readJson<{ token: string }>(request);
    const token = checkToken(body.token);
    if (token instanceof Response) return token;
    const user = getDb().users.find((u) => u.id === token.user_id)!;
    return HttpResponse.json<PasswordTokenInfo>({ purpose: token.purpose, email: user.email });
  }),

  http.post(apiUrl("/auth/password/reset"), async ({ request }) => {
    const body = await readJson<ResetPasswordRequest>(request);
    const token = checkToken(body.token);
    if (token instanceof Response) return token;
    const problem = passwordProblem(body.new_password);
    if (problem) return validationError({ new_password: problem });

    const user = getDb().users.find((u) => u.id === token.user_id)!;
    token.used = true;
    user.password = body.new_password!;
    if (user.status === "invited") user.status = "active";
    user.failed_login_count = 0;
    user.locked_until = null;
    revokeAllSessions(user.id);
    saveDb();
    return new HttpResponse(null, { status: 204 });
  }),
];
