import type { Metadata } from "next";
import { HomeownersList } from "@/features/homeowners/homeowners-list";

export const metadata: Metadata = { title: "Homeowners · Secure Vision AI" };

export default function HomeownersPage() {
  return <HomeownersList />;
}
