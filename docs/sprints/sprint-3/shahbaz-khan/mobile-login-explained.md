# Sprint 3 mobile login: explained code

> **Documentation only.** This file does not run. The working code stays in the source files named below.
>
> **The code was written by Muhammad Talha.** It is copied unchanged from branch `sprint-3` (commit `f242d4f`, pull request #13). Shahbaz Khan added this file with the explanatory comments only.

New comments start with `// >>` or `{/* >> ... */}`. All other comments are part of the original code.

Related stories: UP-01 (secure login), UP-03 (role-based access), UP-08 (account lock), UP-10 (two-factor step).

## How login works

1. The user enters an email and password and presses **Sign in** (`login-form.tsx`).
2. Zod checks both fields on the phone.
3. `login()` in `auth-context.tsx` sends `POST /auth/login` through `api/auth.ts` and `client.ts`.
4. The server answers:
   - **Correct:** an access token that lasts 15 minutes.
   - **2FA is on:** the app opens `/two-factor`.
   - **Wrong password:** "Email or password is incorrect."
   - **5 failed attempts:** the account is locked for 15 minutes and the app opens `/locked`.
5. The token is saved in the phone's encrypted storage, `GET /me` returns the user's role, and the user goes to their start screen (`home.ts`).

## `mobile/src/app/(auth)/login.tsx`

The login route. It checks nothing itself; it only places the form inside the sign-in layout.

````tsx
// >> useRouter moves the user from one screen to another (Expo Router).
import { useRouter } from "expo-router";
import { AuthShell } from "@/components/auth-shell";
import { lockedRoute } from "@/features/auth/account-locked";
import { LoginForm } from "@/features/auth/login-form";

// >> Expo Router makes routes from file names: login.tsx = /login.
export default function LoginScreen() {
  const router = useRouter();
  return (
    // >> AuthShell is the logo and card layout shared by all sign-in screens.
    <AuthShell>
      {/* >> If the account gets locked, open /locked with the unlock time and the typed email. */}
      <LoginForm onLocked={(error, email) => router.push(lockedRoute(error, email))} />
    </AuthShell>
  );
}
````

## `mobile/src/app/(auth)/_layout.tsx`

The parent of all sign-in screens. It keeps signed-in users away from them.

````tsx
import { Redirect, Stack } from "expo-router";
import { useAuth } from "@/lib/auth/auth-context";
import { homePathFor } from "@/lib/auth/home";
import { ForceDarkTheme, useTheme } from "@/theme/theme";

// >> A stack: screens open on top of each other. The default header is off.
function AuthStack() {
  const { color } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}

/** Sign-in screens: always dark (DESIGN.md 5), and closed to signed-in users. */
export default function AuthLayout() {
  const { status, me } = useAuth();
  // >> Already signed in: go to the start screen for this role.
  if (status === "signedIn") return <Redirect href={homePathFor(me?.user.role)} />;
  return (
    // >> Sign-in screens always use the dark theme (DESIGN.md).
    <ForceDarkTheme>
      <AuthStack />
    </ForceDarkTheme>
  );
}
````

## `mobile/src/components/auth-shell.tsx`

The look of the login screen: logo on top, card below.

````tsx
import { ShieldCheck } from "lucide-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";
import { Screen } from "@/components/ui/screen";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/theme/theme";
import { radius, space } from "@/theme/tokens";

/**
 * Sign-in screens (DESIGN.md 5 "Auth pages", mobile): only the logo above the card,
 * card full width minus 16px each side. Always dark (see ForceDarkTheme in the layout).
 */
// >> children = whatever goes inside the card, here the LoginForm.
export function AuthShell({ children }: { children: ReactNode }) {
  const { color } = useTheme();
  return (
    // >> Screen handles the safe area and the keyboard; centered puts the content in the middle.
    <Screen centered>
      <View
        // >> A screen reader reads the logo and name as one item.
        accessible
        accessibilityLabel="Secure Vision AI"
        style={{ flexDirection: "row", alignItems: "center", gap: space.md, alignSelf: "center" }}
      >
        <ShieldCheck size={28} strokeWidth={1.5} color={color.text} />
        <Text variant="sectionTitle" style={{ letterSpacing: 1 }}>
          SECURE VISION AI
        </Text>
      </View>
      <View
        style={{
          // >> Colours come from the theme tokens, never typed as hex values here.
          backgroundColor: color.surface,
          borderColor: color.border,
          borderWidth: 1,
          borderRadius: radius.card,
          padding: space.xl,
          gap: space.lg,
        }}
      >
        {/* >> The login form appears here. */}
        {children}
      </View>
    </Screen>
  );
}
````

## `mobile/src/features/auth/login-form.tsx`

The main file. It takes the email and password, checks them, calls `login()` and shows errors.

````tsx
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "expo-router";
import { useRef, useState, type ComponentRef } from "react";
import { Controller, useForm } from "react-hook-form";
import { Pressable, TextInput, View } from "react-native";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { ApiError } from "@/lib/api/errors";
import { useAuth, type SignOutReason } from "@/lib/auth/auth-context";
import { size } from "@/theme/tokens";

/** Same rules and messages as web/src/features/auth/login-form.tsx. */
// >> Zod rules, checked on the phone BEFORE anything is sent to the server.
const schema = z.object({
  email: z.string().trim().min(1, "Enter your email.").pipe(z.email("Enter a valid email address.")),
  password: z.string().min(1, "Enter your password."),
});
// >> The TypeScript type is made from the schema, so it is not written twice.
type FormValues = z.infer<typeof schema>;

// >> Why the user is back on this screen: the session expired, or they signed out.
const reasonMessages: Record<Exclude<SignOutReason, null>, string> = {
  expired: "Your session has expired. Please sign in again.",
  manual: "You have signed out.",
};

// >> Turns a backend error code into a simple message for the user.
export function loginErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    // >> Security: never say whether the email or the password was wrong, so nobody can find out which emails are registered.
    if (error.code === "INVALID_CREDENTIALS") return "Email or password is incorrect.";
    if (error.code === "ACCOUNT_DEACTIVATED") return error.message;
    if (error.code === "NETWORK_ERROR") return error.message;
  }
  return "Sign-in failed. Please try again.";
}

export function LoginForm({ onLocked }: { onLocked?: (error: ApiError, email: string) => void }) {
  const router = useRouter();
  // >> login() comes from auth-context. The form does not call the API itself.
  const { login, signOutReason } = useAuth();
  // >> An error for the whole form (such as a wrong password). Field errors are separate.
  const [formError, setFormError] = useState<string | null>(null);
  // >> Used to move to the password field when Next is pressed on the keyboard.
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  const {
    control,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  // >> react-hook-form holds the values and errors; zodResolver applies the rules above.
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "" } });

  // >> handleSubmit checks the rules first. The code inside runs only if they pass.
  const submitForm = handleSubmit(async ({ email, password }) => {
    setFormError(null);
    try {
      // >> The backend connection starts here: form -> auth-context -> api/auth.ts -> client.ts -> FastAPI.
      const outcome = await login(email, password);
      // >> The password is correct but 2FA is on: open the 6-digit code screen.
      if (outcome === "totpRequired") router.push("/two-factor");
    } catch (error) {
      // >> The account is locked (HTTP 423): open the locked screen instead of showing a message.
      if (error instanceof ApiError && error.code === "ACCOUNT_LOCKED" && onLocked) {
        onLocked(error, email);
        return;
      }
      setFormError(error instanceof ApiError && error.code === "ACCOUNT_LOCKED" ? error.message : loginErrorMessage(error));
    }
  });

  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 4 }}>
        <Text variant="screenTitle">Welcome back</Text>
        <Text tone="muted">Sign in to your secure workspace.</Text>
      </View>

      {/* >> The expired or signed-out message, shown only when there is no newer error. */}
      {signOutReason && !formError ? <Alert tone="info">{reasonMessages[signOutReason]}</Alert> : null}
      {/* >> The error from the server, above the fields. */}
      {formError ? <Alert tone="error">{formError}</Alert> : null}

      <Controller
        control={control}
        // >> Controller connects a TextField to react-hook-form. This is the email field.
        name="email"
        render={({ field }) => (
          <TextField
            label="Email"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            // >> The field's own error, shown under it.
            error={errors.email?.message}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="username"
            returnKeyType="next"
            submitBehavior="submit"
            // >> Next on the keyboard moves to the password field.
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
        )}
      />
      <Controller
        control={control}
        // >> The password field.
        name="password"
        render={({ field }) => (
          <TextField
            ref={passwordRef}
            // >> The 'password' prop below hides the text and adds a Show/Hide button.
            label="Password"
            password
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.password?.message}
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            // >> Go on the keyboard also submits the form.
            onSubmitEditing={() => void submitForm()}
          />
        )}
      />

      <Pressable
        // >> The forgot-password link. The typed email goes with it, so it is not typed again.
        accessibilityRole="link"
        onPress={() => {
          const email = getValues("email").trim();
          router.push({ pathname: "/forgot-password", params: email ? { email } : {} });
        }}
        style={{ alignSelf: "flex-end", minHeight: size.touchTarget, justifyContent: "center" }}
      >
        <Text variant="label" tone="accent">
          Forgot password?
        </Text>
      </Pressable>

      {/* >> The button is disabled while loading, so the request is not sent twice. */}
      <Button title="Sign in" loading={isSubmitting} onPress={() => void submitForm()} />

      {/* >> There is no public sign-up: the Administrator creates accounts. */}
      <Text variant="small" tone="muted" style={{ textAlign: "center" }}>
        Accounts are created by the administrator. There is no public sign-up.
      </Text>
    </View>
  );
}
````

## `mobile/src/lib/auth/auth-context.tsx`

Holds the sign-in state for the whole app. Any screen can read it with `useAuth()`.

````tsx
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as authApi from "@/lib/api/auth";
import { session } from "@/lib/api";
import { queryClient } from "@/lib/query";
import type { MeResponse } from "@/lib/api/types";
import { tokenStorage } from "./token-storage";

// >> loading = still checking, signedOut = not signed in, signedIn = signed in.
export type AuthStatus = "loading" | "signedOut" | "signedIn";
/** Why the user is on the sign-in screen: shown there as a short message. */
export type SignOutReason = "manual" | "expired" | null;
// >> A correct password has two outcomes: signed in, or a 2FA code is needed.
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

// >> Context gives this data to every screen without passing props.
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [me, setMe] = useState<MeResponse | null>(null);
  const [signOutReason, setSignOutReason] = useState<SignOutReason>(null);
  const [pendingMfaToken, setPendingMfaToken] = useState<string | null>(null);
  // >> The ref always has the latest status, so the 401 listener does not read an old value.
  const statusRef = useRef(status);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  // >> Everything sign-out needs: remove the token, clear the cache, change the status.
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

  // >> The steps after a successful login, in this order:
  const startSession = useCallback(async (accessToken: string) => {
    // >> 1) Keep the token in memory, so the next API calls send it.
    session.setAccessToken(accessToken);
    // >> 2) Save it in the phone's encrypted storage, so reopening the app keeps the session.
    await tokenStorage.save(accessToken);
    // >> 3) GET /me returns the user's name and role.
    const profile = await authApi.getMe();
    setMe(profile);
    setPendingMfaToken(null);
    setSignOutReason(null);
    // >> 4) The layouts now let the user in.
    setStatus("signedIn");
  }, []);

  // On start: reuse a saved token if the API still accepts it.
  useEffect(() => {
    let active = true;
    (async () => {
      // >> When the app starts: is there a saved token?
      const saved = await tokenStorage.load();
      if (!saved) {
        if (active) setStatus("signedOut");
        return;
      }
      session.setAccessToken(saved);
      try {
        // >> Ask the server whether it still works; do not trust the phone alone.
        const profile = await authApi.getMe();
        if (!active) return;
        setMe(profile);
        setStatus("signedIn");
      } catch {
        // >> The token was refused or the server was not reached: clear the session and show sign-in.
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
      // >> Any API call that gets a 401 signs the user out with the 'session expired' message.
      session.onUnauthorized(() => {
        if (statusRef.current === "signedIn") clearSession("expired");
      }),
    [clearSession],
  );

  const login = useCallback(
    async (email: string, password: string): Promise<LoginOutcome> => {
      // >> Send the email and password to the backend.
      const res = await authApi.login({ email, password });
      // >> 2FA is on: there is no access token yet, only an mfa_token. Keep it for the 2FA step.
      if (res.status === "totp_required") {
        setPendingMfaToken(res.mfa_token);
        return "totpRequired";
      }
      // >> 2FA is off: the access token has arrived, so start the session.
      await startSession(res.access_token);
      return "signedIn";
    },
    [startSession],
  );

  // >> The second step: send the mfa_token and the 6-digit code, then start the session.
  const verifyTotp = useCallback(
    async (code: string) => {
      if (!pendingMfaToken) throw new Error("No sign-in waiting for a code.");
      const res = await authApi.loginWithTotp({ mfa_token: pendingMfaToken, code });
      await startSession(res.access_token);
    },
    [pendingMfaToken, startSession],
  );

  const cancelTotp = useCallback(() => setPendingMfaToken(null), []);

  // >> Tell the server. Even without a connection, the phone still signs out.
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

// >> Screens use this hook. Outside AuthProvider it fails with a clear error.
export function useAuth(): AuthState {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth must be used inside AuthProvider");
  return auth;
}
````

## `mobile/src/lib/api/auth.ts`

The API calls for sign-in and the account. For login, see `login`, `loginWithTotp`, `logout` and `getMe`; the other functions belong to other screens.

````ts
import { api } from "./index";
import type {
  ChangePasswordRequest,
  DisableTotpRequest,
  LoginRequest,
  LoginResponse,
  MeResponse,
  TokenResponse,
  TotpLoginRequest,
  TotpSetupResponse,
  UpdatePreferencesRequest,
  UpdateProfileRequest,
  User,
} from "./types";

/** POST /auth/login: email + password. May ask for a 2FA code next (UP-01, UP-10). */
export function login(body: LoginRequest): Promise<LoginResponse> {
  // >> auth: false = send no token, because there is none before login.
  return api.post<LoginResponse>("/auth/login", body, { auth: false });
}

/** POST /auth/login/totp: the 2FA step for accounts that have it on. */
export function loginWithTotp(body: TotpLoginRequest): Promise<TokenResponse & { user: User }> {
  // >> The 2FA step. There is no access token here yet either.
  return api.post<TokenResponse & { user: User }>("/auth/login/totp", body, { auth: false });
}

/** POST /auth/logout: ends the session on the server. */
export function logout(): Promise<void> {
  // >> client.ts adds the token, so the server knows which session to end.
  return api.post<void>("/auth/logout");
}

/** GET /me: the signed-in user. */
export function getMe(): Promise<MeResponse> {
  // >> The server uses the token to find the user and their role.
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

/** UP-10: two-factor authentication on or off for the signed-in user (as on the web). */
export const totpApi = {
  /** Starts setup: a new secret and the otpauth:// link for an authenticator app. */
  setup: () => api.post<TotpSetupResponse>("/me/totp/setup"),
  /** Confirms setup with a code from the app; 2FA is on from then on. */
  enable: (code: string) => api.post<MeResponse>("/me/totp/enable", { code }),
  /** Turns 2FA off; needs the password and a current code. */
  disable: (body: DisableTotpRequest) => api.post<MeResponse>("/me/totp/disable", body),
};

/**
 * POST /auth/password/forgot (UP-07): emails a single-use reset link that expires
 * after 15 minutes. Always succeeds, so it never reveals whether an email exists.
 */
export function requestPasswordReset(email: string): Promise<void> {
  return api.post<void>("/auth/password/forgot", { email }, { auth: false });
}
````

## `mobile/src/lib/api/client.ts`

Sends the actual HTTP requests. Every API call in the app goes through this file.

````ts
import { ApiError, toApiError } from "./errors";

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export interface RequestOptions {
  body?: unknown;
  /** Send the access token. Default: true. */
  auth?: boolean;
}

export interface ApiClientOptions {
  baseUrl: string;
  getAccessToken: () => string | null;
  /**
   * Called when the API refuses the access token (401). The mobile app cannot use
   * the web's httpOnly refresh cookie, so it signs the user out instead.
   */
  onUnauthorized?: () => void;
  fetchImpl?: typeof fetch;
}

export interface ApiClient {
  get<T>(path: string, options?: Omit<RequestOptions, "body">): Promise<T>;
  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  patch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  put<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  delete<T>(path: string, options?: RequestOptions): Promise<T>;
}

export function createApiClient(opts: ApiClientOptions): ApiClient {
  // >> fetchImpl can be the real fetch or a mock, so demo mode and tests run without a server.
  const doFetch = opts.fetchImpl ?? ((input, init) => fetch(input, init));

  async function request<T>(method: HttpMethod, path: string, options: RequestOptions = {}): Promise<T> {
    // >> By default every request sends the token. Calls such as login turn it off.
    const useAuth = options.auth ?? true;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    const token = useAuth ? opts.getAccessToken() : null;
    // >> The Bearer token header: this is how the backend identifies the user.
    if (token) headers.Authorization = `Bearer ${token}`;

    let response: Response;
    try {
      // >> Full address = base URL + path, such as .../api/v1 + /auth/login.
      response = await doFetch(`${opts.baseUrl}${path.startsWith("/") ? path : `/${path}`}`, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
    } catch {
      // >> The request never reached the server (no connection or a wrong address).
      throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the server. Check your connection.");
    }

    // >> 401 = the token is invalid or expired, so auth-context signs the user out. A wrong password at login also gives 401 but is not handled here, because login uses auth: false.
    if (response.status === 401 && useAuth) opts.onUnauthorized?.();
    // >> 204 = success with an empty answer (such as logout).
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = undefined;
    }
    // >> Any error status becomes an ApiError, which the catch in login-form.tsx receives.
    if (!response.ok) throw toApiError(response.status, body);
    return body as T;
  }

  return {
    get: (path, options) => request("GET", path, options),
    post: (path, body, options) => request("POST", path, { ...options, body }),
    patch: (path, body, options) => request("PATCH", path, { ...options, body }),
    put: (path, body, options) => request("PUT", path, { ...options, body }),
    delete: (path, options) => request("DELETE", path, options),
  };
}
````

## `mobile/src/lib/api/index.ts`

Keeps the token in memory and creates the `api` client.

````ts
import { apiBaseUrl, apiMode } from "@/lib/config";
import { mockFetch } from "@/mocks/server";
import { createApiClient } from "./client";

/**
 * The signed-in session's access token. Kept in memory for API calls; the auth
 * context also saves it in the phone's secure storage (expo-secure-store).
 */
// >> Private to this module: other files reach it only through session.
let accessToken: string | null = null;
const unauthorizedListeners = new Set<() => void>();

export const session = {
  getAccessToken: () => accessToken,
  setAccessToken: (token: string | null) => {
    accessToken = token;
  },
  /** Runs `listener` whenever the API refuses the token. Returns an unsubscribe. */
  onUnauthorized: (listener: () => void) => {
    unauthorizedListeners.add(listener);
    return () => {
      unauthorizedListeners.delete(listener);
    };
  },
};

/** The phone's fetch, or the in-app mock API in mock mode. */
// >> mock mode = the fake server inside the app. live mode = the real network (FastAPI).
export const appFetch: typeof fetch = apiMode() === "mock" ? mockFetch : (input, init) => fetch(input, init);

// >> The whole app uses this one client.
export const api = createApiClient({
  baseUrl: apiBaseUrl(),
  getAccessToken: session.getAccessToken,
  onUnauthorized: () => unauthorizedListeners.forEach((listener) => listener()),
  fetchImpl: appFetch,
});
````

## `mobile/src/lib/config.ts`

Decides whether the app uses demo data or the real backend.

````ts
/**
 * App settings from mobile/.env.local (see .env.example). EXPO_PUBLIC_ values are
 * built into the app, so they must never hold secrets.
 */
export type ApiMode = "mock" | "live";

const MOCK_BASE_URL = "https://mock.securevision.invalid/api/v1";

export function apiMode(): ApiMode {
  // >> The default is mock. For the real backend set EXPO_PUBLIC_API_MODE=live in .env.local.
  return process.env.EXPO_PUBLIC_API_MODE === "live" ? "live" : "mock";
}

/** Base URL of the FastAPI API, with /api/v1 and no trailing slash. */
export function apiBaseUrl(): string {
  if (apiMode() === "mock") return MOCK_BASE_URL;
  // >> A phone cannot reach the computer's 'localhost'; use the computer's Wi-Fi address.
  const url = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();
  return (url || "http://localhost:8000/api/v1").replace(/\/+$/, "");
}
````

## `mobile/src/lib/auth/token-storage.ts`

Keeps the token safe on the phone.

````ts
import * as SecureStore from "expo-secure-store";

/**
 * The access token is kept in the phone's encrypted storage (Keychain / Keystore),
 * never in AsyncStorage, so reopening the app within 15 minutes keeps the session.
 */
const KEY = "sv.access_token";

export const tokenStorage = {
  // >> Read the token when the app starts. On a problem return null, so the user signs in again.
  load: async (): Promise<string | null> => {
    try {
      return await SecureStore.getItemAsync(KEY);
    } catch {
      return null;
    }
  },
  // >> SecureStore uses the Keychain (iPhone) or Keystore (Android). AsyncStorage is not encrypted.
  save: (token: string) => SecureStore.setItemAsync(KEY, token).catch(() => undefined),
  // >> Delete the token on sign-out.
  clear: () => SecureStore.deleteItemAsync(KEY).catch(() => undefined),
};
````

## `mobile/src/lib/auth/home.ts`

Where each role goes after sign-in.

````ts
import type { Role } from "@/lib/api/types";

/** Where each role starts after sign-in (as the web's homePathFor). */
export function homePathFor(role: Role | undefined): "/homeowners" | "/cameras" {
  // >> Administrator -> the Homeowners list, Homeowner -> Cameras.
  return role === "Administrator" ? "/homeowners" : "/cameras";
}
````
