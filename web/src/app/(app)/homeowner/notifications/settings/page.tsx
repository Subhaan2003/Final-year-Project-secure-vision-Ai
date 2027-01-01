import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { NotificationSettingsScreen } from "@/features/preview/notifications";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Notification settings · Secure Vision AI" };

export default function NotificationSettingsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <NotificationSettingsScreen />
    </Suspense>
  );
}
