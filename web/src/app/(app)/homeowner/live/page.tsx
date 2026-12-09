import type { Metadata } from "next";
import { LiveMonitoring } from "@/features/live/live-monitoring";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Live monitoring · Secure Vision AI" };

export default function LiveMonitoringPage() {
  return <LiveMonitoring />;
}
