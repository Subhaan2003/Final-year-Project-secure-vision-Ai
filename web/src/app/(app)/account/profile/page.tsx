import type { Metadata } from "next";
import { ProfileForm } from "@/features/account/profile-form";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Profile · Secure Vision AI" };

export default function ProfilePage() {
  return <ProfileForm />;
}
