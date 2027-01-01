# Sprint 3 mobile login screen: commented code reference

> **Documentation only — not executable implementation.** The code below is commented out and does not run from this file.
>
> **The code was written by Muhammad Talha.** It is copied unchanged from branch `sprint-3` (commit `f242d4f`, pull request #13). Shahbaz Khan added this reference file only. The working code stays in the source files named below.

Related stories: UP-01 (secure login), UP-08 (account lock), UP-10 (two-factor step).

## `mobile/src/app/(auth)/login.tsx`

The login route. It shows the form inside the shared sign-in layout and opens the Account locked screen when the account is locked.

```tsx
// import { useRouter } from "expo-router";
// import { AuthShell } from "@/components/auth-shell";
// import { lockedRoute } from "@/features/auth/account-locked";
// import { LoginForm } from "@/features/auth/login-form";
//
// export default function LoginScreen() {
//   const router = useRouter();
//   return (
//     <AuthShell>
//       <LoginForm onLocked={(error, email) => router.push(lockedRoute(error, email))} />
//     </AuthShell>
//   );
// }
```

## `mobile/src/features/auth/login-form.tsx`

The login form: email and password checks, error messages, the call to `login()`, and the move to the two-factor step when it is needed.

```tsx
// import { zodResolver } from "@hookform/resolvers/zod";
// import { useRouter } from "expo-router";
// import { useRef, useState, type ComponentRef } from "react";
// import { Controller, useForm } from "react-hook-form";
// import { Pressable, TextInput, View } from "react-native";
// import { z } from "zod";
// import { Alert } from "@/components/ui/alert";
// import { Button } from "@/components/ui/button";
// import { Text } from "@/components/ui/text";
// import { TextField } from "@/components/ui/text-field";
// import { ApiError } from "@/lib/api/errors";
// import { useAuth, type SignOutReason } from "@/lib/auth/auth-context";
// import { size } from "@/theme/tokens";
//
// /** Same rules and messages as web/src/features/auth/login-form.tsx. */
// const schema = z.object({
//   email: z.string().trim().min(1, "Enter your email.").pipe(z.email("Enter a valid email address.")),
//   password: z.string().min(1, "Enter your password."),
// });
// type FormValues = z.infer<typeof schema>;
//
// const reasonMessages: Record<Exclude<SignOutReason, null>, string> = {
//   expired: "Your session has expired. Please sign in again.",
//   manual: "You have signed out.",
// };
//
// export function loginErrorMessage(error: unknown): string {
//   if (error instanceof ApiError) {
//     if (error.code === "INVALID_CREDENTIALS") return "Email or password is incorrect.";
//     if (error.code === "ACCOUNT_DEACTIVATED") return error.message;
//     if (error.code === "NETWORK_ERROR") return error.message;
//   }
//   return "Sign-in failed. Please try again.";
// }
//
// export function LoginForm({ onLocked }: { onLocked?: (error: ApiError, email: string) => void }) {
//   const router = useRouter();
//   const { login, signOutReason } = useAuth();
//   const [formError, setFormError] = useState<string | null>(null);
//   const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
//
//   const {
//     control,
//     handleSubmit,
//     getValues,
//     formState: { errors, isSubmitting },
//   } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "" } });
//
//   const submitForm = handleSubmit(async ({ email, password }) => {
//     setFormError(null);
//     try {
//       const outcome = await login(email, password);
//       if (outcome === "totpRequired") router.push("/two-factor");
//     } catch (error) {
//       if (error instanceof ApiError && error.code === "ACCOUNT_LOCKED" && onLocked) {
//         onLocked(error, email);
//         return;
//       }
//       setFormError(error instanceof ApiError && error.code === "ACCOUNT_LOCKED" ? error.message : loginErrorMessage(error));
//     }
//   });
//
//   return (
//     <View style={{ gap: 16 }}>
//       <View style={{ gap: 4 }}>
//         <Text variant="screenTitle">Welcome back</Text>
//         <Text tone="muted">Sign in to your secure workspace.</Text>
//       </View>
//
//       {signOutReason && !formError ? <Alert tone="info">{reasonMessages[signOutReason]}</Alert> : null}
//       {formError ? <Alert tone="error">{formError}</Alert> : null}
//
//       <Controller
//         control={control}
//         name="email"
//         render={({ field }) => (
//           <TextField
//             label="Email"
//             value={field.value}
//             onChangeText={field.onChange}
//             onBlur={field.onBlur}
//             error={errors.email?.message}
//             keyboardType="email-address"
//             autoCapitalize="none"
//             autoCorrect={false}
//             autoComplete="email"
//             textContentType="username"
//             returnKeyType="next"
//             submitBehavior="submit"
//             onSubmitEditing={() => passwordRef.current?.focus()}
//           />
//         )}
//       />
//       <Controller
//         control={control}
//         name="password"
//         render={({ field }) => (
//           <TextField
//             ref={passwordRef}
//             label="Password"
//             password
//             value={field.value}
//             onChangeText={field.onChange}
//             onBlur={field.onBlur}
//             error={errors.password?.message}
//             autoCapitalize="none"
//             autoComplete="current-password"
//             textContentType="password"
//             returnKeyType="go"
//             onSubmitEditing={() => void submitForm()}
//           />
//         )}
//       />
//
//       <Pressable
//         accessibilityRole="link"
//         onPress={() => {
//           const email = getValues("email").trim();
//           router.push({ pathname: "/forgot-password", params: email ? { email } : {} });
//         }}
//         style={{ alignSelf: "flex-end", minHeight: size.touchTarget, justifyContent: "center" }}
//       >
//         <Text variant="label" tone="accent">
//           Forgot password?
//         </Text>
//       </Pressable>
//
//       <Button title="Sign in" loading={isSubmitting} onPress={() => void submitForm()} />
//
//       <Text variant="small" tone="muted" style={{ textAlign: "center" }}>
//         Accounts are created by the administrator. There is no public sign-up.
//       </Text>
//     </View>
//   );
// }
```

## `mobile/src/components/auth-shell.tsx`

The layout around the form: the logo and the card.

```tsx
// import { ShieldCheck } from "lucide-react-native";
// import type { ReactNode } from "react";
// import { View } from "react-native";
// import { Screen } from "@/components/ui/screen";
// import { Text } from "@/components/ui/text";
// import { useTheme } from "@/theme/theme";
// import { radius, space } from "@/theme/tokens";
//
// /**
//  * Sign-in screens (DESIGN.md 5 "Auth pages", mobile): only the logo above the card,
//  * card full width minus 16px each side. Always dark (see ForceDarkTheme in the layout).
//  */
// export function AuthShell({ children }: { children: ReactNode }) {
//   const { color } = useTheme();
//   return (
//     <Screen centered>
//       <View
//         accessible
//         accessibilityLabel="Secure Vision AI"
//         style={{ flexDirection: "row", alignItems: "center", gap: space.md, alignSelf: "center" }}
//       >
//         <ShieldCheck size={28} strokeWidth={1.5} color={color.text} />
//         <Text variant="sectionTitle" style={{ letterSpacing: 1 }}>
//           SECURE VISION AI
//         </Text>
//       </View>
//       <View
//         style={{
//           backgroundColor: color.surface,
//           borderColor: color.border,
//           borderWidth: 1,
//           borderRadius: radius.card,
//           padding: space.xl,
//           gap: space.lg,
//         }}
//       >
//         {children}
//       </View>
//     </Screen>
//   );
// }
```

## Tests for the working code

`mobile/__tests__/login.test.tsx`
