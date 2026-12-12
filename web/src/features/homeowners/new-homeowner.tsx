"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, PageHeader } from "@/components/ui/card";
import { homeownersApi } from "@/lib/api/endpoints/homeowners";
import { HomeownerForm } from "./homeowner-form";

/** UP-02: create a Homeowner. The system emails a set-password link. */
export function NewHomeowner() {
  const router = useRouter();
  const queryClient = useQueryClient();
  return (
    <>
      <PageHeader
        title="Add Homeowner"
        description="We will email a link so the Homeowner can set their own password. The link expires after 15 minutes and can be sent again."
      />
      <Card className="max-w-xl">
        <HomeownerForm
          submitLabel="Create Homeowner"
          onSubmit={async (values) => {
            const created = await homeownersApi.create(values);
            await queryClient.invalidateQueries({ queryKey: ["homeowners"] });
            router.push(`/admin/homeowners/${created.id}?created=1`);
          }}
          secondaryAction={
            <Link
              href="/admin/homeowners"
              className="inline-flex items-center rounded-md border border-border-input px-4 py-2 text-sm font-medium hover:bg-surface-raised"
            >
              Cancel
            </Link>
          }
        />
      </Card>
    </>
  );
}
