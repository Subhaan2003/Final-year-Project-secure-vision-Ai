import type { Metadata } from "next";
import { NewProperty } from "@/features/properties/properties-screens";

export const metadata: Metadata = { title: "Add property · Secure Vision AI" };

export default function NewPropertyPage() {
  return <NewProperty />;
}
