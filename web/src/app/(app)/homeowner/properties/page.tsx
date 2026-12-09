import type { Metadata } from "next";
import { PropertiesList } from "@/features/properties/properties-screens";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Properties · Secure Vision AI" };

export default function PropertiesPage() {
  return <PropertiesList />;
}
