import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { ThemeSwitch } from "@/lib/theme/theme-switch";

/**
 * Public sign-in screens (PID01 structure): a brand panel on the left and the
 * form card on the right. Stacks on narrow screens. Theme switch top-right.
 */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-full flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="flex flex-col justify-between gap-10 border-b border-border bg-surface px-6 py-8 sm:px-12 lg:border-r lg:border-b-0 lg:py-12">
        <Link href="/login" className="flex items-center gap-3 self-start">
          <ShieldCheck className="size-7 text-text" aria-hidden="true" />
          <span className="text-base font-semibold tracking-wide text-text">SECURE VISION AI</span>
        </Link>
        <div className="hidden max-w-lg lg:block">
          <p className="inline-block rounded-full border border-border bg-surface-raised px-3 py-1 text-xs font-medium tracking-wider text-text-muted uppercase">
            Intelligence. With oversight.
          </p>
          <h2 className="mt-6 text-4xl leading-tight font-semibold tracking-tight text-text">
            Your home.
            <br />A clearer perspective.
          </h2>
          <p className="mt-6 text-base text-text-muted">
            Monitoring for the places that matter. You review the signals. You make the decisions.
          </p>
        </div>
        <ol className="hidden space-y-3 text-sm text-text-muted lg:block">
          {[
            "Connect compatible IP / RTSP cameras",
            "Video is processed on a machine in your home",
            "Review potential detections, on your terms",
          ].map((t, i) => (
            <li key={t}>
              <span className="mr-2 font-mono font-medium text-text tabular-nums">0{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
      </section>
      <main className="relative flex items-center justify-center bg-bg px-4 py-16 sm:px-8">
        <div className="absolute top-4 right-4">
          <ThemeSwitch />
        </div>
        <div className="w-full max-w-md rounded-[var(--radius-card)] border border-border bg-surface p-8 shadow-[var(--shadow-card)]">
          {children}
        </div>
      </main>
    </div>
  );
}
