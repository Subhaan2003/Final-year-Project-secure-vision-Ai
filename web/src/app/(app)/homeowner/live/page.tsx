import type { Metadata } from "next";
import { LiveMonitoring } from "@/features/live/live-monitoring";

export const metadata: Metadata = { title: "Live monitoring · Secure Vision AI" };

export default function LiveMonitoringPage() {
  return <LiveMonitoring />;
}
