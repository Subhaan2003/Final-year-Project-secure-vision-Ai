import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

/**
 * Public sign-in screens (PID01 structure): a brand panel on the left and the
 * form card on the right. Stacks on narrow screens (logo, then the card).
 *
 * Every sign-in page (login, 2FA, forgot / reset / set password, account
 * locked) always uses the dark glass look (DESIGN.md section 5), so they have
 * no theme switch; the switch is in the app after sign-in.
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
      <section className="flex min-w-0 flex-col justify-between gap-10 px-6 pt-8 pb-2 sm:px-12 lg:py-12">
        <Link href="/login" className="flex items-center gap-3 self-start">
          <ShieldCheck className="size-7 text-on-video" aria-hidden="true" />
          <span className="text-base font-semibold tracking-wide text-on-video">SECURE VISION AI</span>
        </Link>
        {/* Text never wider than the panel (28rem at most), and long words wrap instead of spilling out. */}
        <div className="hidden w-full max-w-md min-w-0 break-words lg:my-auto lg:block">
          <p className="glass-pill inline-block max-w-full rounded-full px-3 py-1 text-xs font-medium tracking-wider text-on-video/85 uppercase">
            AI-powered home security
          </p>
          <h2 className="mt-6 text-4xl leading-tight font-semibold tracking-tight text-on-video">
            See what matters.
            <br />
            Act when it counts.
          </h2>
          <p className="mt-6 text-base text-on-video/75">
            Monitoring for the places that matter.
            <br />
            You review the signals. You make the decisions.
          </p>
        </div>
      </section>
      <main className="flex items-center justify-center px-4 py-8 sm:px-8 sm:py-16">
        <div className="auth-card w-full max-w-md rounded-[var(--radius-card)] p-6 sm:p-8">{children}</div>
      </main>
    </div>
  );
}
