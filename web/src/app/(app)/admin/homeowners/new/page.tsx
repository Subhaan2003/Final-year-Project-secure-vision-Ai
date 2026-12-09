import type { Metadata } from "next";
import { NewHomeowner } from "@/features/homeowners/new-homeowner";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Add Homeowner · Secure Vision AI" };

export default function NewHomeownerPage() {
  return <NewHomeowner />;
}
