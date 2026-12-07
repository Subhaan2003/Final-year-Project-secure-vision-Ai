import { ShieldCheck } from "lucide-react";
import Link from "next/link";

/**
 * Public sign-in screens (PID01 structure): a brand panel on the left and the
 * form on a glass card on the right. Stacks on narrow screens.
 */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-full flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="flex flex-col justify-between gap-10 border-b border-line bg-surface px-6 py-8 sm:px-12 lg:border-r lg:border-b-0 lg:py-12">
        <Link href="/login" className="flex items-center gap-3 self-start">
          <ShieldCheck className="size-8 text-link" aria-hidden="true" />
          <span className="text-lg font-semibold tracking-wide text-ink">SECURE VISION AI</span>
        </Link>
        <div className="hidden max-w-lg lg:block">
          <p className="inline-block rounded-[var(--radius-button)] border border-line bg-raised px-2.5 py-1 text-xs font-medium tracking-wider text-muted uppercase">
            Intelligence. With oversight.
          </p>
          <h2 className="mt-6 text-4xl leading-tight font-semibold text-ink lg:text-5xl">
            Your home.
            <br />A clearer perspective.
          </h2>
          <p className="mt-6 text-base text-muted">
            Monitoring for the places that matter. You review the signals. You make the decisions.
          </p>
        </div>
        <ol className="hidden space-y-3 text-sm text-muted lg:block">
          <li>
            <span className="mr-2 font-medium text-ink tabular-nums">01</span>Connect compatible IP / RTSP
            cameras
          </li>
          <li>
            <span className="mr-2 font-medium text-ink tabular-nums">02</span>Video is processed on a machine
            in your home
          </li>
          <li>
            <span className="mr-2 font-medium text-ink tabular-nums">03</span>Review potential detections, on
            your terms
          </li>
        </ol>
      </section>
      <main className="flex items-center justify-center bg-canvas px-4 py-12 sm:px-8">
        <div className="glass w-full max-w-md rounded-[var(--radius-card)] p-8 shadow-[var(--shadow-overlay)]">
          {children}
        </div>
      </main>
    </div>
  );
}
