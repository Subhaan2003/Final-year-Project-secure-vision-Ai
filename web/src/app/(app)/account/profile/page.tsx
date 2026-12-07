import type { Metadata } from "next";
import { ProfileForm } from "@/features/account/profile-form";

export const metadata: Metadata = { title: "Profile · Secure Vision AI" };

export default function ProfilePage() {
  return <ProfileForm />;
}
