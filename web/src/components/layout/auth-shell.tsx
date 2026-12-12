import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { ThemeSwitch } from "@/lib/theme/theme-switch";

/**
 * Public sign-in screens (PID01 structure): a brand panel on the left and the
 * form card on the right. Stacks on narrow screens (logo, then the card).
 *
 * Every sign-in page (login, 2FA, forgot / reset / set password, account
 * locked) always uses the dark glass look, in both themes (DESIGN.md section 5):
 * `auth-dark` switches the tokens to the dark theme and `auth-card` is the
 * dark glass card. The background picture is shown when the file exists;
 * otherwise the plain dark background is used.
 */
export function AuthShell({ loginBackground, children }: { loginBackground: string | null; children: ReactNode }) {
  const picture = loginBackground !== null;
  const style = picture ? ({ "--login-image": `url("${loginBackground}")` } as CSSProperties) : undefined;

  return (
    <div
      className={`auth-dark relative grid min-h-full flex-1 bg-surface-sunken text-text lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] ${
        picture ? "login-backdrop" : ""
      }`}
      style={style}
      data-login-backdrop={picture || undefined}
    >
      <section className="flex flex-col justify-between gap-10 px-6 pt-8 pb-2 sm:px-12 lg:py-12">
        <Link href="/login" className="flex items-center gap-3 self-start">
          <ShieldCheck className="size-7 text-on-video" aria-hidden="true" />
          <span className="text-base font-semibold tracking-wide text-on-video">SECURE VISION AI</span>
        </Link>
        <div className="hidden max-w-lg lg:block">
          <p className="glass-pill inline-block rounded-full px-3 py-1 text-xs font-medium tracking-wider text-on-video/85 uppercase">
            Intelligence. With oversight.
          </p>
          <h2 className="mt-6 text-4xl leading-tight font-semibold tracking-tight text-on-video">
            Your home.
            <br />A clearer perspective.
          </h2>
          <p className="mt-6 text-base text-on-video/75">
            Monitoring for the places that matter. You review the signals. You make the decisions.
          </p>
        </div>
        <ol className="hidden space-y-3 text-sm text-on-video/75 lg:block">
          {[
            "Connect compatible IP / RTSP cameras",
            "Video is processed on a machine in your home",
            "Review potential detections, on your terms",
          ].map((t, i) => (
            <li key={t}>
              <span className="mr-2 font-mono font-medium text-on-video tabular-nums">0{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
      </section>
      <main className="flex items-center justify-center px-4 py-8 sm:px-8 sm:py-16">
        <div className="auth-card w-full max-w-md rounded-[var(--radius-card)] p-6 sm:p-8">{children}</div>
      </main>
      <div className="absolute top-4 right-4">
        <ThemeSwitch surface="glass-pill" />
      </div>
    </div>
  );
}
