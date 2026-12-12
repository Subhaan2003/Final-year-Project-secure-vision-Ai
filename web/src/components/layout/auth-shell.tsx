"use client";

import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { ThemeSwitch } from "@/lib/theme/theme-switch";

/** The sign-in screens that show the login background (the 2FA step is part of signing in). */
const BACKDROP_PATHS = new Set(["/login", "/login/2fa"]);

/**
 * Public sign-in screens (PID01 structure): a brand panel on the left and the
 * form card on the right. Stacks on narrow screens. Theme switch top-right.
 *
 * On the login page, when the background picture exists, the whole screen
 * shows it (cover, centred) under a dark overlay; the brand text turns light
 * and the form card becomes glass. Otherwise the normal background is used.
 */
export function AuthShell({ loginBackground, children }: { loginBackground: string | null; children: ReactNode }) {
  const pathname = usePathname();
  const backdrop = loginBackground !== null && BACKDROP_PATHS.has(pathname);
  const style = backdrop ? ({ "--login-image": `url("${loginBackground}")` } as CSSProperties) : undefined;

  const text = backdrop ? "text-on-video" : "text-text";
  const muted = backdrop ? "text-on-video/75" : "text-text-muted";

  return (
    <div
      className={`grid min-h-full flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] ${backdrop ? "login-backdrop" : ""}`}
      style={style}
      data-login-backdrop={backdrop || undefined}
    >
      <section
        className={`flex flex-col justify-between gap-10 border-b px-6 py-8 sm:px-12 lg:border-r lg:border-b-0 lg:py-12 ${
          backdrop ? "border-on-video/10 bg-transparent" : "border-border bg-surface"
        }`}
      >
        <Link href="/login" className="flex items-center gap-3 self-start">
          <ShieldCheck className={`size-7 ${text}`} aria-hidden="true" />
          <span className={`text-base font-semibold tracking-wide ${text}`}>SECURE VISION AI</span>
        </Link>
        <div className="hidden max-w-lg lg:block">
          <p
            className={`inline-block rounded-full border px-3 py-1 text-xs font-medium tracking-wider uppercase ${
              backdrop ? "border-on-video/25 bg-on-video/10 text-on-video/85" : "border-border bg-surface-raised text-text-muted"
            }`}
          >
            Intelligence. With oversight.
          </p>
          <h2 className={`mt-6 text-4xl leading-tight font-semibold tracking-tight ${text}`}>
            Your home.
            <br />A clearer perspective.
          </h2>
          <p className={`mt-6 text-base ${muted}`}>
            Monitoring for the places that matter. You review the signals. You make the decisions.
          </p>
        </div>
        <ol className={`hidden space-y-3 text-sm lg:block ${muted}`}>
          {[
            "Connect compatible IP / RTSP cameras",
            "Video is processed on a machine in your home",
            "Review potential detections, on your terms",
          ].map((t, i) => (
            <li key={t}>
              <span className={`mr-2 font-mono font-medium tabular-nums ${text}`}>0{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
      </section>
      <main className={`relative flex items-center justify-center px-4 py-16 sm:px-8 ${backdrop ? "" : "bg-bg"}`}>
        <div className="absolute top-4 right-4">
          <ThemeSwitch />
        </div>
        <div
          className={`w-full max-w-md rounded-[var(--radius-card)] p-8 ${
            backdrop ? "glass-strong shadow-[var(--shadow-lift)]" : "border border-border bg-surface shadow-[var(--shadow-card)]"
          }`}
        >
          {children}
        </div>
      </main>
    </div>
  );
}
