import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { ApiError } from "@/lib/api/errors";
import { webUrl } from "@/lib/config";

/** Route for a 423 ACCOUNT_LOCKED error, carrying the unlock time. */
export function lockedRoute(error: ApiError) {
  const until = error.details?.locked_until;
  return { pathname: "/locked" as const, params: typeof until === "string" ? { until } : {} };
}

function minutesLeft(untilMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((untilMs - nowMs) / 60_000));
}

/** UP-08: explains the 15-minute lock and when the user can try again (same text as web). */
export function AccountLocked({ until, now: nowProp }: { until?: string; now?: () => number }) {
  const router = useRouter();
  const clock = nowProp ?? Date.now;
  const parsed = until ? Date.parse(until) : NaN;
  const untilMs = Number.isNaN(parsed) ? null : parsed;
  const [now, setNow] = useState(clock);

  useEffect(() => {
    if (untilMs === null) return;
    const id = setInterval(() => setNow(clock()), 1000);
    return () => clearInterval(id);
  }, [untilMs, clock]);

  const unlocked = untilMs !== null && now >= untilMs;
  const left = untilMs === null ? null : minutesLeft(untilMs, now);
  const at = untilMs === null ? null : new Date(untilMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const resetUrl = webUrl() ? `${webUrl()}/forgot-password` : null;

  return (
    <View style={{ gap: 16 }}>
      <Text variant="screenTitle">Account temporarily locked</Text>
      {unlocked ? (
        <Alert tone="success">The lock has ended. You can try signing in again.</Alert>
      ) : (
        <Alert tone="warning">
          {"For your security, this account was locked after 5 failed sign-in attempts.\n"}
          {left === null
            ? "Please try again in 15 minutes."
            : `Try again in ${left} ${left === 1 ? "minute" : "minutes"} (at ${at}).`}
        </Alert>
      )}
      {resetUrl ? (
        <>
          <Text variant="small" tone="muted">
            If you have forgotten your password, you can reset it now. Resetting your password also unlocks the
            account.
          </Text>
          <Button title="Reset password" variant="secondary" onPress={() => Linking.openURL(resetUrl)} />
        </>
      ) : null}
      <Button title="Back to sign in" onPress={() => router.replace("/login")} />
    </View>
  );
}
