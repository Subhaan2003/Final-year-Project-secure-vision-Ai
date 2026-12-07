import { api } from "@/lib/api";
import type { LoginRequest, LoginResponse, MeResponse } from "@/lib/api/types";

/** POST /auth/login — email + password. May ask for a TOTP code next. */
export function login(body: LoginRequest): Promise<LoginResponse> {
  return api.post<LoginResponse>("/auth/login", body, { auth: false });
}

/** POST /auth/logout — revokes the refresh session and clears its cookie. */
export function logout(): Promise<void> {
  return api.post<void>("/auth/logout", undefined, { auth: false });
}

/** GET /me — the signed-in user and session settings. */
export function getMe(): Promise<MeResponse> {
  return api.get<MeResponse>("/me");
}
