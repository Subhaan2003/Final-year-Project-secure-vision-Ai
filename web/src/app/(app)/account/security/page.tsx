import type { Metadata } from "next";
import { TwoFactorSettings } from "@/features/account/two-factor-settings";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Two-factor authentication · Secure Vision AI" };

export default function SecurityPage() {
  return <TwoFactorSettings />;
}
