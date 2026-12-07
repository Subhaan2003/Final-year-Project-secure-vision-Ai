import type { Metadata } from "next";
import { PropertiesList } from "@/features/properties/properties-screens";

export const metadata: Metadata = { title: "Properties · Secure Vision AI" };

export default function PropertiesPage() {
  return <PropertiesList />;
}
