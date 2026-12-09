"use client";

import { readyFetch } from "@/lib/api/ready";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { LoadingState } from "@/components/ui/spinner";
import { ApiStatus } from "@/app/api-status";
import { useAuth } from "@/lib/auth/auth-context";
import { apiUrl, config } from "@/lib/config";
import { CameraSimulation } from "./camera-simulation";

interface CapturedEmail {
  id: string;
  to: string;
  subject: string;
  body: string;
  link: string;
  sent_at: string;
}

async function fetchEmails(): Promise<CapturedEmail[]> {
  const res = await readyFetch(apiUrl("/__mock/emails"));
  if (!res.ok) throw new Error(`Mailbox request failed (${res.status})`);
  return ((await res.json()) as { items: CapturedEmail[] }).items;
}

/** Mock-mode developer page: captured emails and a data reset. */
export function Mailbox() {
  const enabled = config.apiMode === "mock";
  const router = useRouter();
  const { logout } = useAuth();
  const [resetting, setResetting] = useState(false);
  const emails = useQuery({
    queryKey: ["mock-emails"],
    queryFn: fetchEmails,
    enabled,
    refetchInterval: 3000,
  });

  async function resetData() {
    if (!window.confirm("Reset all mock data to the seed accounts? You will be signed out.")) return;
    setResetting(true);
    await logout();
    await readyFetch(apiUrl("/__mock/reset"), { method: "POST" });
    router.push("/login");
  }

  return (
    <main className="mx-auto w-full max-w-3xl p-6">
      <PageHeader
        title="Mock mailbox"
        description="Mock-mode tools: captured emails (the real provider is decided later) and camera simulation."
        actions={
          enabled && (
            <Button variant="secondary" onClick={resetData} loading={resetting}>
              Reset mock data
            </Button>
          )
        }
      />
      {!enabled ? (
        <Alert tone="info">This page is only available when NEXT_PUBLIC_API_MODE=mock.</Alert>
      ) : (
        <div className="space-y-4">
          <Card>
            <ApiStatus />
          </Card>
          <CameraSimulation />
          <h2 className="pt-2 text-lg font-semibold">Captured emails</h2>
          {emails.isPending && <LoadingState />}
          {emails.isError && <Alert tone="error">{emails.error.message}</Alert>}
          {emails.data?.length === 0 && <p className="text-sm text-text-muted">No emails yet.</p>}
          {emails.data?.map((email) => (
            <Card key={email.id}>
              <p className="text-xs text-text-muted">
                To {email.to} · {new Date(email.sent_at).toLocaleString()}
              </p>
              <h2 className="mt-1 font-semibold">{email.subject}</h2>
              <p className="mt-2 text-sm whitespace-pre-line">{email.body}</p>
              <a
                href={email.link}
                className="mt-3 inline-block text-sm font-medium break-all text-accent hover:underline"
              >
                {email.link}
              </a>
            </Card>
          ))}
        </div>
      )}
    </main>
  );
}
