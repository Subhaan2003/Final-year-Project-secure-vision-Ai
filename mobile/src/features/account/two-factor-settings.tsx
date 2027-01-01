import { zodResolver } from "@hookform/resolvers/zod";
import * as Linking from "expo-linking";
import { useState } from "react";
import { Controller, useForm, type Control } from "react-hook-form";
import { View } from "react-native";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Screen } from "@/components/ui/screen";
import { StatusBadge } from "@/components/ui/status-badge";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { totpApi } from "@/lib/api/auth";
import type { TotpSetupResponse } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import { totpCodeSchema } from "@/features/auth/two-factor-form";
import { useTheme } from "@/theme/theme";
import { fontFamily, radius, space } from "@/theme/tokens";

type Notice = { tone: "success" | "error"; text: string } | null;

const codeOnly = z.object({ code: totpCodeSchema });
const passwordAndCode = z.object({
  password: z.string().min(1, "Enter your password."),
  code: totpCodeSchema,
});

export const NO_AUTHENTICATOR_MESSAGE =
  "No authenticator app opened. Install one (for example Google Authenticator or Microsoft Authenticator), or enter the key by hand.";

/** The 6-digit code from the authenticator app (the same field as the sign-in step). */
function CodeField({ control, error, onDone }: { control: Control<{ code: string }>; error?: string; onDone: () => void }) {
  return (
    <Controller
      control={control}
      name="code"
      render={({ field }) => (
        <TextField
          label="Code from the app"
          value={field.value}
          onChangeText={field.onChange}
          onBlur={field.onBlur}
          error={error}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={7}
          placeholder="123456"
          returnKeyType="done"
          onSubmitEditing={onDone}
          style={{ fontFamily: fontFamily.mono, fontSize: 20, letterSpacing: 6 }}
        />
      )}
    />
  );
}

function Step({ n, children }: { n: number; children: string }) {
  return (
    <View style={{ flexDirection: "row", gap: space.sm }}>
      <Text variant="label">{n}.</Text>
      <Text style={{ flex: 1 }}>{children}</Text>
    </View>
  );
}

/**
 * The phone cannot scan a QR code on its own screen, so setup offers the otpauth://
 * link (opens the authenticator app on this phone) and the key to type by hand. The
 * key lives only in this screen's memory and is gone when the screen closes.
 */
function EnableForm({ setup, onDone }: { setup: TotpSetupResponse; onDone: (n: Notice) => void }) {
  const { color } = useTheme();
  const { applyMe } = useAuth();
  const [openError, setOpenError] = useState<string | null>(null);
  const {
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof codeOnly>, unknown, z.output<typeof codeOnly>>({
    resolver: zodResolver(codeOnly),
    defaultValues: { code: "" },
  });

  const submit = handleSubmit(async ({ code }) => {
    try {
      applyMe(await totpApi.enable(code));
      onDone({ tone: "success", text: "Two-factor authentication is now on." });
    } catch (error) {
      setError("code", { message: apiFieldErrors(error).code ?? errorMessage(error) });
    }
  });

  async function openApp() {
    setOpenError(null);
    try {
      await Linking.openURL(setup.otpauth_uri);
    } catch {
      setOpenError(NO_AUTHENTICATOR_MESSAGE);
    }
  }

  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.sm }}>
        <Step n={1}>Open an authenticator app (Google Authenticator, Microsoft Authenticator, …).</Step>
        <Step n={2}>Tap “Open in authenticator app”, or enter the key below by hand.</Step>
        <Step n={3}>Type the 6-digit code the app shows to confirm.</Step>
      </View>
      <Button title="Open in authenticator app" variant="secondary" onPress={() => void openApp()} />
      {openError && <Alert tone="warning">{openError}</Alert>}
      <View style={{ gap: space.xs }}>
        <Text variant="small" tone="muted">
          Key (press and hold to copy)
        </Text>
        <Text
          selectable
          accessibilityLabel={`Key: ${setup.secret}`}
          style={{
            fontFamily: fontFamily.mono,
            fontSize: 16,
            letterSpacing: 1,
            padding: space.md,
            borderRadius: radius.control,
            backgroundColor: color.surfaceSunken,
          }}
        >
          {setup.secret}
        </Text>
      </View>
      <CodeField control={control} error={errors.code?.message} onDone={() => void submit()} />
      <Button title="Turn on" onPress={() => void submit()} loading={isSubmitting} />
      <Button title="Cancel" variant="secondary" onPress={() => onDone(null)} disabled={isSubmitting} />
    </View>
  );
}

function DisableForm({ onDone }: { onDone: (n: Notice) => void }) {
  const { applyMe } = useAuth();
  const {
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof passwordAndCode>, unknown, z.output<typeof passwordAndCode>>({
    resolver: zodResolver(passwordAndCode),
    defaultValues: { password: "", code: "" },
  });

  const submit = handleSubmit(async (values) => {
    try {
      applyMe(await totpApi.disable(values));
      onDone({ tone: "success", text: "Two-factor authentication is now off." });
    } catch (error) {
      const fields = apiFieldErrors(error);
      if (fields.password) setError("password", { message: fields.password });
      if (fields.code) setError("code", { message: fields.code });
      if (!fields.password && !fields.code) onDone({ tone: "error", text: errorMessage(error) });
    }
  });

  return (
    <View style={{ gap: space.lg }}>
      <Text tone="muted">To turn off two-factor authentication, confirm your password and a current code.</Text>
      <Controller
        control={control}
        name="password"
        render={({ field }) => (
          <TextField
            password
            label="Password"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.password?.message}
            autoComplete="current-password"
            textContentType="password"
            autoCapitalize="none"
          />
        )}
      />
      <CodeField
        control={control as unknown as Control<{ code: string }>}
        error={errors.code?.message}
        onDone={() => void submit()}
      />
      <Button title="Turn off" variant="danger" onPress={() => void submit()} loading={isSubmitting} />
      <Button title="Cancel" variant="secondary" onPress={() => onDone(null)} disabled={isSubmitting} />
    </View>
  );
}

/** UP-10: optional authenticator-app 2FA, turned on or off as on the web. */
export function TwoFactorSettings() {
  const { me } = useAuth();
  const [mode, setMode] = useState<"idle" | "setup" | "disable">("idle");
  const [setup, setSetup] = useState<TotpSetupResponse | null>(null);
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  if (!me) return null;
  const enabled = me.user.totp_enabled;

  const done = (n: Notice) => {
    setNotice(n);
    setMode("idle");
    setSetup(null);
  };

  async function startSetup() {
    setNotice(null);
    setStarting(true);
    try {
      setSetup(await totpApi.setup());
      setMode("setup");
    } catch (error) {
      setNotice({ tone: "error", text: errorMessage(error) });
    } finally {
      setStarting(false);
    }
  }

  return (
    <Screen edges={["left", "right"]}>
      <Text tone="muted">Add a second step to sign-in with a code from an authenticator app on your phone.</Text>
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <Text variant="label">Status:</Text>
          {enabled ? <StatusBadge kind="online" label="On" /> : <StatusBadge kind="offline" label="Off" />}
        </View>
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        {mode === "setup" && setup && <EnableForm setup={setup} onDone={done} />}
        {mode === "disable" && <DisableForm onDone={done} />}
        {mode === "idle" &&
          (enabled ? (
            <Button
              title="Turn off two-factor authentication"
              variant="secondary"
              onPress={() => {
                setNotice(null);
                setMode("disable");
              }}
            />
          ) : (
            <Button title="Set up two-factor authentication" onPress={() => void startSetup()} loading={starting} />
          ))}
      </Card>
    </Screen>
  );
}
