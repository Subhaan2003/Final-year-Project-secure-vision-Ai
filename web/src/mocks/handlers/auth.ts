import { http, HttpResponse } from "msw";
import { apiUrl } from "@/lib/config";
import type {
  LoginRequest,
  LoginResponse,
  TokenResponse,
  TotpLoginRequest,
} from "@/lib/api/types";
import { clock, MINUTE } from "../clock";
import { findUserByEmail, getDb, newToken, saveDb, toUser, type MockUser } from "../db";
import {
  apiError,
  clearRefreshCookie,
  issueAccessToken,
  issueRefreshCookie,
  readJson,
  REFRESH_COOKIE,
  validationError,
} from "../http";
import { checkLocked, recordFailedLogin, recordSuccessfulLogin } from "../lockout";
import { verifyTotp } from "../totp";

export const MFA_TOKEN_TTL_MS = 5 * MINUTE;

const mfaExpired = () =>
  apiError(401, "MFA_EXPIRED", "Your sign-in attempt has expired. Please sign in again.");

const invalidCredentials = () =>
  apiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");

const deactivated = () =>
  apiError(
    403,
    "ACCOUNT_DEACTIVATED",
    "This account has been deactivated. Please contact the administrator.",
  );

/** Finishes a login: issues tokens and the refresh cookie. */
export function completeLogin(user: MockUser): HttpResponse<LoginResponse> {
  const tokens = issueAccessToken(user);
  const cookie = issueRefreshCookie(user);
  return HttpResponse.json<LoginResponse>(
    { status: "ok", user: toUser(user), ...tokens },
    { headers: { "Set-Cookie": cookie } },
  );
}

export const authHandlers = [
  http.post(apiUrl("/auth/login"), async ({ request }) => {
    const body = await readJson<LoginRequest>(request);
    const fields: Record<string, string> = {};
    if (typeof body.email !== "string" || !body.email.trim()) fields.email = "Email is required.";
    if (typeof body.password !== "string" || !body.password) fields.password = "Password is required.";
    if (Object.keys(fields).length) return validationError(fields);

    const user = findUserByEmail(body.email!);
    if (!user) return invalidCredentials();

    const locked = checkLocked(user);
    if (locked) return locked;

    if (!user.password || user.password !== body.password) {
      const lockedNow = recordFailedLogin(user);
      saveDb();
      return lockedNow ?? invalidCredentials();
    }
    if (user.status === "deactivated") return deactivated();

    if (user.totp_enabled) {
      // The failure count is only reset once the 2FA code is also correct.
      const mfa_token = newToken();
      getDb().mfaTokens.push({
        token: mfa_token,
        user_id: user.id,
        expires_at: clock.now() + MFA_TOKEN_TTL_MS,
      });
      saveDb();
      return HttpResponse.json<LoginResponse>({ status: "totp_required", mfa_token });
    }
    recordSuccessfulLogin(user);
    return completeLogin(user);
  }),

  http.post(apiUrl("/auth/login/totp"), async ({ request }) => {
    const body = await readJson<TotpLoginRequest>(request);
    const db = getDb();
    const pending = db.mfaTokens.find((t) => t.token === body.mfa_token);
    if (!pending || pending.expires_at <= clock.now()) return mfaExpired();
    const user = db.users.find((u) => u.id === pending.user_id);
    if (!user || user.status !== "active" || !user.totp_secret) return mfaExpired();
    const locked = checkLocked(user);
    if (locked) return locked;

    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!(await verifyTotp(user.totp_secret, code, clock.now()))) {
      // Wrong codes count toward the same 5-attempt lockout as passwords.
      const lockedNow = recordFailedLogin(user);
      saveDb();
      return lockedNow ?? apiError(401, "INVALID_TOTP_CODE", "The code is not correct.");
    }
    db.mfaTokens = db.mfaTokens.filter((t) => t !== pending);
    recordSuccessfulLogin(user);
    return completeLogin(user);
  }),

  http.post(apiUrl("/auth/refresh"), ({ cookies }) => {
    const db = getDb();
    const token = cookies[REFRESH_COOKIE];
    const session = db.refreshSessions.find((s) => s.token === token);
    const user = session && db.users.find((u) => u.id === session.user_id);
    if (!session || session.expires_at <= clock.now() || !user || user.status !== "active") {
      return apiError(401, "UNAUTHORIZED", "Please sign in.", undefined);
    }
    // Rotate the refresh token on every use.
    db.refreshSessions = db.refreshSessions.filter((s) => s !== session);
    const cookie = issueRefreshCookie(user);
    return HttpResponse.json<TokenResponse>(issueAccessToken(user), {
      headers: { "Set-Cookie": cookie },
    });
  }),

  http.post(apiUrl("/auth/logout"), ({ request, cookies }) => {
    const db = getDb();
    const refresh = cookies[REFRESH_COOKIE];
    const header = request.headers.get("Authorization") ?? "";
    const access = header.startsWith("Bearer ") ? header.slice(7) : "";
    db.refreshSessions = db.refreshSessions.filter((s) => s.token !== refresh);
    db.accessTokens = db.accessTokens.filter((s) => s.token !== access);
    saveDb();
    return new HttpResponse(null, { status: 204, headers: { "Set-Cookie": clearRefreshCookie } });
  }),
];
