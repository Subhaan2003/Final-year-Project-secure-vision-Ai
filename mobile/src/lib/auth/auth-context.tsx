import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as authApi from "@/lib/api/auth";
import { session } from "@/lib/api";
import { queryClient } from "@/lib/query";
import type { MeResponse } from "@/lib/api/types";
import { tokenStorage } from "./token-storage";

export type AuthStatus = "loading" | "signedOut" | "signedIn";
/** Why the user is on the sign-in screen: shown there as a short message. */
export type SignOutReason = "manual" | "expired" | null;
export type LoginOutcome = "signedIn" | "totpRequired";

interface AuthState {
  status: AuthStatus;
  me: MeResponse | null;
  signOutReason: SignOutReason;
  /** Set between a correct password and the 2FA code (UP-10). */
  pendingMfaToken: string | null;
  login: (email: string, password: string) => Promise<LoginOutcome>;
  verifyTotp: (code: string) => Promise<void>;
  /** Drops a 2FA step that expired, so the user starts again. */
  cancelTotp: () => void;
  logout: () => Promise<void>;
  /** Shows changed profile details (UP-05) without asking the server again. */
  applyMe: (profile: MeResponse) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [me, setMe] = useState<MeResponse | null>(null);
  const [signOutReason, setSignOutReason] = useState<SignOutReason>(null);
  const [pendingMfaToken, setPendingMfaToken] = useState<string | null>(null);
  const statusRef = useRef(status);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const clearSession = useCallback((reason: SignOutReason) => {
    session.setAccessToken(null);
    void tokenStorage.clear();
    // The next person to sign in on this phone must not see this user's cameras.
    queryClient.clear();
    setMe(null);
    setPendingMfaToken(null);
    setSignOutReason(reason);
    setStatus("signedOut");
  }, []);

  const startSession = useCallback(async (accessToken: string) => {
    session.setAccessToken(accessToken);
    await tokenStorage.save(accessToken);
    const profile = await authApi.getMe();
    setMe(profile);
    setPendingMfaToken(null);
    setSignOutReason(null);
    setStatus("signedIn");
  }, []);

  // On start: reuse a saved token if the API still accepts it.
  useEffect(() => {
    let active = true;
    (async () => {
      const saved = await tokenStorage.load();
      if (!saved) {
        if (active) setStatus("signedOut");
        return;
      }
      session.setAccessToken(saved);
      try {
        const profile = await authApi.getMe();
        if (!active) return;
        setMe(profile);
        setStatus("signedIn");
      } catch {
        if (active) clearSession(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [clearSession]);

  // The access token lasts 15 minutes. When the API refuses it, sign out.
  useEffect(
    () =>
      session.onUnauthorized(() => {
        if (statusRef.current === "signedIn") clearSession("expired");
      }),
    [clearSession],
  );

  const login = useCallback(
    async (email: string, password: string): Promise<LoginOutcome> => {
      const res = await authApi.login({ email, password });
      if (res.status === "totp_required") {
        setPendingMfaToken(res.mfa_token);
        return "totpRequired";
      }
      await startSession(res.access_token);
      return "signedIn";
    },
    [startSession],
  );

  const verifyTotp = useCallback(
    async (code: string) => {
      if (!pendingMfaToken) throw new Error("No sign-in waiting for a code.");
      const res = await authApi.loginWithTotp({ mfa_token: pendingMfaToken, code });
      await startSession(res.access_token);
    },
    [pendingMfaToken, startSession],
  );

  const cancelTotp = useCallback(() => setPendingMfaToken(null), []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Signed out on this phone either way.
    }
    clearSession("manual");
  }, [clearSession]);

  const applyMe = useCallback((profile: MeResponse) => setMe(profile), []);

  const value = useMemo<AuthState>(
    () => ({ status, me, signOutReason, pendingMfaToken, login, verifyTotp, cancelTotp, logout, applyMe }),
    [status, me, signOutReason, pendingMfaToken, login, verifyTotp, cancelTotp, logout, applyMe],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth must be used inside AuthProvider");
  return auth;
}
