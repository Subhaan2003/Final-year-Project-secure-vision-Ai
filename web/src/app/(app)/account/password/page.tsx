import type { Metadata } from "next";
import { ChangePasswordForm } from "@/features/account/change-password-form";

export const metadata: Metadata = { title: "Password · Secure Vision AI" };

export default function PasswordPage() {
  return <ChangePasswordForm />;
}
