"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { PasswordField, TextField } from "@/components/ui/field";
import { LoadingState } from "@/components/ui/spinner";
import { totpCodeSchema } from "@/features/auth/two-factor-form";
import { totpApi } from "@/lib/api/endpoints/auth";
import type { TotpSetupResponse } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { apiFieldErrors, errorMessage } from "@/lib/format";

type Notice = { tone: "success" | "error"; text: string } | null;

const codeOnly = z.object({ code: totpCodeSchema });
const passwordAndCode = z.object({
  password: z.string().min(1, "Enter your password."),
  code: totpCodeSchema,
});

function QrImage({ uri }: { uri: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    QRCode.toString(uri, { type: "svg", margin: 1, width: 192 }).then((svg) => {
      if (!cancelled) setSrc(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`);
    });
    return () => {
      cancelled = true;
    };
  }, [uri]);
  if (!src) return <div className="size-48 animate-pulse rounded bg-surface-raised" />;
  // eslint-disable-next-line @next/next/no-img-element -- generated data URL
  return <img src={src} alt="QR code for your authenticator app" width={192} height={192} />;
}

function EnableForm({ setup, onDone }: { setup: TotpSetupResponse; onDone: (n: Notice) => void }) {
  const { reloadMe } = useAuth();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof codeOnly>, unknown, z.output<typeof codeOnly>>({
    resolver: zodResolver(codeOnly),
  });
  const onSubmit = handleSubmit(async ({ code }) => {
    try {
      await totpApi.enable(code);
      await reloadMe();
      onDone({ tone: "success", text: "Two-factor authentication is now on." });
    } catch (error) {
      setError("code", { message: apiFieldErrors(error).code ?? errorMessage(error) });
    }
  });
  return (
    <div className="grid gap-6 md:grid-cols-[auto_1fr]">
      <QrImage uri={setup.otpauth_uri} />
      <div className="space-y-4 text-sm">
        <ol className="list-decimal space-y-1 pl-5">
          <li>Open an authenticator app (Google Authenticator, Microsoft Authenticator, …).</li>
          <li>Scan the QR code, or enter the key below by hand.</li>
          <li>Type the 6-digit code the app shows to confirm.</li>
        </ol>
        <p>
          Key: <code className="rounded bg-surface-raised px-2 py-1 font-mono break-all">{setup.secret}</code>
        </p>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <TextField
            label="Code from the app"
            inputMode="numeric"
            autoComplete="one-time-code"
            className="max-w-48"
            error={errors.code?.message}
            {...register("code")}
          />
          <div className="flex gap-2">
            <Button type="submit" loading={isSubmitting}>
              Turn on
            </Button>
            <Button variant="secondary" onClick={() => onDone(null)}>
              Cancel
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

function DisableForm({ onDone }: { onDone: (n: Notice) => void }) {
  const { reloadMe } = useAuth();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof passwordAndCode>, unknown, z.output<typeof passwordAndCode>>({
    resolver: zodResolver(passwordAndCode),
  });
  const onSubmit = handleSubmit(async (values) => {
    try {
      await totpApi.disable(values);
      await reloadMe();
      onDone({ tone: "success", text: "Two-factor authentication is now off." });
    } catch (error) {
      const fields = apiFieldErrors(error);
      if (fields.password) setError("password", { message: fields.password });
      if (fields.code) setError("code", { message: fields.code });
      if (!fields.password && !fields.code) onDone({ tone: "error", text: errorMessage(error) });
    }
  });
  return (
    <form onSubmit={onSubmit} noValidate className="max-w-sm space-y-4">
      <p className="text-sm text-text-muted">
        To turn off two-factor authentication, confirm your password and a current code.
      </p>
      <PasswordField
        label="Password"
        autoComplete="current-password"
        error={errors.password?.message}
        {...register("password")}
      />
      <TextField
        label="Code from the app"
        inputMode="numeric"
        autoComplete="one-time-code"
        error={errors.code?.message}
        {...register("code")}
      />
      <div className="flex gap-2">
        <Button type="submit" variant="danger" loading={isSubmitting}>
          Turn off
        </Button>
        <Button variant="secondary" onClick={() => onDone(null)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** UP-10: optional authenticator-app 2FA for Administrators and Homeowners. */
export function TwoFactorSettings() {
  const { me } = useAuth();
  const [mode, setMode] = useState<"idle" | "setup" | "disable">("idle");
  const [setup, setSetup] = useState<TotpSetupResponse | null>(null);
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  if (!me) return <LoadingState />;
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
    <>
      <PageHeader
        title="Two-factor authentication"
        description="Add a second step to sign-in with a code from an authenticator app on your phone."
      />
      <Card className="max-w-3xl">
        <div className="mb-4 flex items-center gap-2">
          <span className="text-sm font-medium">Status:</span>
          {enabled ? <StatusBadge kind="active" label="On" /> : <StatusBadge kind="offline" label="Off" />}
        </div>
        {notice && (
          <Alert tone={notice.tone} className="mb-4">
            {notice.text}
          </Alert>
        )}
        {mode === "setup" && setup && <EnableForm setup={setup} onDone={done} />}
        {mode === "disable" && <DisableForm onDone={done} />}
        {mode === "idle" &&
          (enabled ? (
            <Button variant="secondary" onClick={() => setMode("disable")}>
              Turn off two-factor authentication
            </Button>
          ) : (
            <Button onClick={startSetup} loading={starting}>
              Set up two-factor authentication
            </Button>
          ))}
      </Card>
    </>
  );
}
