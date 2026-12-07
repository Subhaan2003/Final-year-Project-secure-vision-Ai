import type { Metadata } from "next";
import { Mailbox } from "@/features/dev/mailbox";

export const metadata: Metadata = { title: "Mock mailbox · Secure Vision AI" };

export default function MailboxPage() {
  return <Mailbox />;
}
