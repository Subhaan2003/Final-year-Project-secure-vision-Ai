import { api } from "@/lib/api";
import type {
  ChangePasswordRequest,
  DisableTotpRequest,
  ForgotPasswordRequest,
  LoginRequest,
  LoginResponse,
  MeResponse,
  PasswordTokenInfo,
  ResetPasswordRequest,
  TokenResponse,
  TotpLoginRequest,
  TotpSetupResponse,
  UpdateProfileRequest,
  User,
  UserPreferences,
} from "@/lib/api/types";

/** POST /auth/login — email + password. May ask for a TOTP code next. */
export function login(body: LoginRequest): Promise<LoginResponse> {
  return api.post<LoginResponse>("/auth/login", body, { auth: false });
}

/** POST /auth/login/totp — second step for accounts with 2FA (UP-10). */
export function loginWithTotp(body: TotpLoginRequest): Promise<TokenResponse & { user: User }> {
  return api.post<TokenResponse & { user: User }>("/auth/login/totp", body, { auth: false });
}

/** POST /auth/logout — revokes the refresh session and clears its cookie. */
export function logout(): Promise<void> {
  return api.post<void>("/auth/logout", undefined, { auth: false });
}

/** GET /me — the signed-in user and session settings. */
export function getMe(): Promise<MeResponse> {
  return api.get<MeResponse>("/me");
}

/** POST /auth/password/forgot — always succeeds, so it never reveals whether an email exists. */
export function requestPasswordReset(body: ForgotPasswordRequest): Promise<void> {
  return api.post<void>("/auth/password/forgot", body, { auth: false });
}

/** POST /auth/password/verify — is this reset/set link still valid? */
export function verifyPasswordToken(token: string): Promise<PasswordTokenInfo> {
  return api.post<PasswordTokenInfo>("/auth/password/verify", { token }, { auth: false });
}

/** POST /auth/password/reset — sets the new password and uses up the link. */
export function resetPassword(body: ResetPasswordRequest): Promise<void> {
  return api.post<void>("/auth/password/reset", body, { auth: false });
}

/** PATCH /me — full name and phone (UP-05). */
export function updateProfile(body: UpdateProfileRequest): Promise<MeResponse> {
  return api.patch<MeResponse>("/me", body);
}

/** POST /me/password — needs the current password; signs out other sessions. */
export function changePassword(body: ChangePasswordRequest): Promise<void> {
  return api.post<void>("/me/password", body);
}

/** UP-10: turn authenticator-app 2FA on or off for the signed-in user. */
export const totpApi = {
  setup: () => api.post<TotpSetupResponse>("/me/totp/setup"),
  enable: (code: string) => api.post<MeResponse>("/me/totp/enable", { code }),
  disable: (body: DisableTotpRequest) => api.post<MeResponse>("/me/totp/disable", body),
};

/** PATCH /me/preferences — e.g. the live layout (LM-06). */
export function updatePreferences(body: Partial<UserPreferences>): Promise<MeResponse> {
  return api.patch<MeResponse>("/me/preferences", body);
}
