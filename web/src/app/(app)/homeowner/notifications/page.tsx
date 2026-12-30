import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { NotificationsList } from "@/features/preview/notifications";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Notifications · Secure Vision AI" };

export default function NotificationsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <NotificationsList />
    </Suspense>
  );
}
