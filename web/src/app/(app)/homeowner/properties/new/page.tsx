import type { Metadata } from "next";
import { NewProperty } from "@/features/properties/properties-screens";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Add property · Secure Vision AI" };

export default function NewPropertyPage() {
  return <NewProperty />;
}
