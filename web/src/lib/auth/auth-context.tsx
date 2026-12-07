"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { refreshAccessToken } from "@/lib/api";
import * as authApi from "@/lib/api/endpoints/auth";
import type { MeResponse, Role, TokenResponse } from "@/lib/api/types";
import { tokenStore } from "./token-store";
import { useIdleTimeout } from "./use-idle-timeout";

export type AuthStatus = "loading" | "signedIn" | "signedOut";
/** Why the user was signed out, so the login page can explain it. */
export type SignOutReason = "manual" | "idle" | "expired" | null;
export type LoginOutcome = "signedIn" | "totpRequired";

export interface AuthContextValue {
  status: AuthStatus;
  me: MeResponse | null;
  signOutReason: SignOutReason;
  /** Set between a password login and the TOTP step (UP-10). */
  pendingMfaToken: string | null;
  login(email: string, password: string): Promise<LoginOutcome>;
  /** Stores tokens from a finished login and loads the user. */
  acceptTokens(tokens: TokenResponse): Promise<void>;
  logout(reason?: Exclude<SignOutReason, null>): Promise<void>;
  reloadMe(): Promise<void>;
  clearPendingMfa(): void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

/** Home page for each role after sign-in. */
export function homePathFor(role: Role): string {
  return role === "Administrator" ? "/admin/homeowners" : "/homeowner/properties";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [me, setMe] = useState<MeResponse | null>(null);
  const [signOutReason, setSignOutReason] = useState<SignOutReason>(null);
  const [pendingMfaToken, setPendingMfaToken] = useState<string | null>(null);
  const started = useRef(false);
  // Mirrors `status` for event listeners; updated before tokens change.
  const statusRef = useRef<AuthStatus>("loading");

  const signedOut = useCallback(
    (reason: SignOutReason) => {
      const wasSignedIn = statusRef.current === "signedIn";
      statusRef.current = "signedOut";
      tokenStore.clear();
      // Drop cached private data only when a session actually ends. Clearing
      // during the initial check would cancel public queries (e.g. the reset
      // link check) that are already running.
      if (wasSignedIn) queryClient.clear();
      setMe(null);
      setSignOutReason(reason);
      setStatus("signedOut");
    },
    [queryClient],
  );

  const loadMe = useCallback(async () => {
    const data = await authApi.getMe();
    statusRef.current = "signedIn";
    setMe(data);
    setSignOutReason(null);
    setStatus("signedIn");
  }, []);

  // On first load, restore the session from the refresh cookie if possible.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const token = tokenStore.get() ?? (await refreshAccessToken());
      if (!token) return signedOut(null);
      try {
        await loadMe();
      } catch {
        signedOut(null);
      }
    })();
  }, [loadMe, signedOut]);

  // If the API client gives up on refreshing, the session is over.
  useEffect(
    () =>
      tokenStore.subscribe((token) => {
        if (token === null && statusRef.current === "signedIn") signedOut("expired");
      }),
    [signedOut],
  );

  const acceptTokens = useCallback(
    async (tokens: TokenResponse) => {
      setPendingMfaToken(null);
      tokenStore.set(tokens.access_token);
      await loadMe();
    },
    [loadMe],
  );

  const login = useCallback(
    async (email: string, password: string): Promise<LoginOutcome> => {
      const result = await authApi.login({ email, password });
      if (result.status === "totp_required") {
        setPendingMfaToken(result.mfa_token);
        return "totpRequired";
      }
      await acceptTokens(result);
      return "signedIn";
    },
    [acceptTokens],
  );

  const logout = useCallback(
    async (reason: Exclude<SignOutReason, null> = "manual") => {
      try {
        await authApi.logout();
      } catch {
        // Signing out locally still works if the server is unreachable.
      }
      signedOut(reason);
    },
    [signedOut],
  );

  useIdleTimeout(
    status === "signedIn" && me ? me.session_idle_timeout_minutes : null,
    () => void logout("idle"),
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      me,
      signOutReason,
      pendingMfaToken,
      login,
      acceptTokens,
      logout,
      reloadMe: loadMe,
      clearPendingMfa: () => setPendingMfaToken(null),
    }),
    [status, me, signOutReason, pendingMfaToken, login, acceptTokens, logout, loadMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
