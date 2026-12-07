import type { Metadata } from "next";
import { PlatformSettingsPage } from "@/features/settings/platform-settings";

export const metadata: Metadata = { title: "Platform settings · Secure Vision AI" };

export default function SettingsPage() {
  return <PlatformSettingsPage />;
}
