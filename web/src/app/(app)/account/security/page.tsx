import type { Metadata } from "next";
import { TwoFactorSettings } from "@/features/account/two-factor-settings";

export const metadata: Metadata = { title: "Two-factor authentication · Secure Vision AI" };

export default function SecurityPage() {
  return <TwoFactorSettings />;
}
