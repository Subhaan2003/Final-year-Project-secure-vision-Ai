import Link from "next/link";

/** Centered card layout for the public sign-in screens. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-12">
      <Link href="/login" className="mb-8 flex items-center gap-2 text-lg font-semibold text-ink">
        <span
          aria-hidden="true"
          className="flex size-8 items-center justify-center rounded-md bg-brand-600 text-sm text-white"
        >
          SV
        </span>
        Secure Vision AI
      </Link>
      <div className="w-full max-w-md rounded-lg border border-line bg-surface p-8 shadow-sm">
        {children}
      </div>
    </main>
  );
}
