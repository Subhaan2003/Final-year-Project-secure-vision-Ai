import type { Metadata } from "next";
import { ChangePasswordForm } from "@/features/account/change-password-form";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Password · Secure Vision AI" };

export default function PasswordPage() {
  return <ChangePasswordForm />;
}
