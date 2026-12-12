import type { Metadata } from "next";
import { PlatformSettingsPage } from "@/features/settings/platform-settings";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Platform settings · Secure Vision AI" };

export default function SettingsPage() {
  return <PlatformSettingsPage />;
}
