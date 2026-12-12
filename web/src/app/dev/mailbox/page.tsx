import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Mailbox } from "@/features/dev/mailbox";
import { config } from "@/lib/config";

export const metadata: Metadata = { title: "Mock mailbox · Secure Vision AI" };

/** Developer tools for mock mode only; in live mode the page does not exist. */
export default function MailboxPage() {
  if (config.apiMode !== "mock") notFound();
  return <Mailbox />;
}
