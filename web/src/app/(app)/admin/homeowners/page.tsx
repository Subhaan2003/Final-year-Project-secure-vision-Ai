import type { Metadata } from "next";
import { HomeownersList } from "@/features/homeowners/homeowners-list";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Homeowners · Secure Vision AI" };

export default function HomeownersPage() {
  return <HomeownersList />;
}
