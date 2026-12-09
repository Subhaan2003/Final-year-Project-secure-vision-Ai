"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert } from "@/components/ui/alert";
import { ApiError } from "@/lib/api/errors";

/** URL of the locked screen for a 423 ACCOUNT_LOCKED error. */
export function accountLockedPath(error: ApiError): string {
  const until = error.details?.locked_until;
  return typeof until === "string"
    ? `/account-locked?until=${encodeURIComponent(until)}`
    : "/account-locked";
}

const noSubscribe = () => () => {};

/**
 * True only in the browser after hydration. The unlock time depends on the
 * clock, time zone and locale, which differ between the server and the browser.
 */
function useInBrowser(): boolean {
  return useSyncExternalStore(noSubscribe, () => true, () => false);
}

function minutesLeft(untilMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((untilMs - nowMs) / 60_000));
}

/** UP-08: explains the 15-minute lock and when the user can try again. */
export function AccountLocked() {
  const untilParam = useSearchParams().get("until");
  const parsed = untilParam ? Date.parse(untilParam) : NaN;
  const untilMs = Number.isNaN(parsed) ? null : parsed;
  const [now, setNow] = useState(() => Date.now());
  const inBrowser = useInBrowser();

  useEffect(() => {
    if (untilMs === null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [untilMs]);

  const unlocked = inBrowser && untilMs !== null && now >= untilMs;
  const left = untilMs === null ? null : minutesLeft(untilMs, now);
  const at =
    untilMs === null
      ? null
      : new Date(untilMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  return (
    <>
      <h1 className="text-xl font-semibold text-text">Account temporarily locked</h1>
      {unlocked ? (
        <Alert tone="success" className="mt-4">
          The lock has ended. You can try signing in again.
        </Alert>
      ) : (
        <Alert tone="warning" className="mt-4">
          <p>
            For your security, this account was locked after 5 failed sign-in attempts.
          </p>
          <p className="mt-2 font-medium">
            {left === null || !inBrowser
              ? "Please try again in 15 minutes."
              : `Try again in ${left} ${left === 1 ? "minute" : "minutes"} (at ${at}).`}
          </p>
        </Alert>
      )}
      <p className="mt-4 text-sm text-text-muted">
        If you have forgotten your password, you can reset it now. Resetting your password also
        unlocks the account.
      </p>
      <div className="mt-6 flex flex-wrap gap-4 text-sm font-medium">
        <Link href="/login" className="text-accent hover:underline">
          Back to sign in
        </Link>
        <Link href="/forgot-password" className="text-accent hover:underline">
          Reset password
        </Link>
      </div>
    </>
  );
}
