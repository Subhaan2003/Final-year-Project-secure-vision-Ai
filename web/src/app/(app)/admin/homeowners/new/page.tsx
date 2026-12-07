import type { Metadata } from "next";
import { NewHomeowner } from "@/features/homeowners/new-homeowner";

export const metadata: Metadata = { title: "Add Homeowner · Secure Vision AI" };

export default function NewHomeownerPage() {
  return <NewHomeowner />;
}
