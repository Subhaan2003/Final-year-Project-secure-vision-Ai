import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui/card";
import { AuditLogTable } from "@/features/audit/audit-log-table";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Audit log · Secure Vision AI" };

export default function AuditLogPage() {
  return (
    <>
      <PageHeader
        title="Audit log"
        description="Every Administrator change to Homeowner accounts and platform settings."
      />
      <Card>
        <AuditLogTable />
      </Card>
    </>
  );
}
