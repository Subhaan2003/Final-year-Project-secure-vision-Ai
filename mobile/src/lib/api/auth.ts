import { api } from "./index";
import type {
  ChangePasswordRequest,
  LoginRequest,
  LoginResponse,
  MeResponse,
  TokenResponse,
  TotpLoginRequest,
  UpdatePreferencesRequest,
  UpdateProfileRequest,
  User,
} from "./types";

/** POST /auth/login: email + password. May ask for a 2FA code next (UP-01, UP-10). */
export function login(body: LoginRequest): Promise<LoginResponse> {
  return api.post<LoginResponse>("/auth/login", body, { auth: false });
}

/** POST /auth/login/totp: the 2FA step for accounts that have it on. */
export function loginWithTotp(body: TotpLoginRequest): Promise<TokenResponse & { user: User }> {
  return api.post<TokenResponse & { user: User }>("/auth/login/totp", body, { auth: false });
}

/** POST /auth/logout: ends the session on the server. */
export function logout(): Promise<void> {
  return api.post<void>("/auth/logout");
}

/** GET /me: the signed-in user. */
export function getMe(): Promise<MeResponse> {
  return api.get<MeResponse>("/me");
}

/** PATCH /me: full name and phone (UP-05). */
export function updateProfile(body: UpdateProfileRequest): Promise<MeResponse> {
  return api.patch<MeResponse>("/me", body);
}

/** POST /me/password: needs the current password; signs out the user's other devices. */
export function changePassword(body: ChangePasswordRequest): Promise<void> {
  return api.post<void>("/me/password", body);
}

/** PATCH /me/preferences: e.g. the live layout, kept across devices (LM-06). */
export function updatePreferences(body: UpdatePreferencesRequest): Promise<MeResponse> {
  return api.patch<MeResponse>("/me/preferences", body);
}
