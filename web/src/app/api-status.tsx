"use client";

import { useQuery } from "@tanstack/react-query";
import { getHealth } from "@/lib/api/endpoints/system";
import { config } from "@/lib/config";

/** Shows which API the app talks to and whether it answers. */
export function ApiStatus() {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => getHealth(signal),
  });

  let status = "Checking…";
  if (health.isSuccess) status = "Reachable";
  if (health.isError) status = `Unreachable (${health.error.message})`;

  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      <dt className="font-medium">API mode</dt>
      <dd>{config.apiMode}</dd>
      <dt className="font-medium">API base URL</dt>
      {/* The mock default is the browser's own address, so the server-rendered text can differ. */}
      <dd className="break-all" suppressHydrationWarning>
        {config.apiBaseUrl}
      </dd>
      <dt className="font-medium">API status</dt>
      <dd>{status}</dd>
    </dl>
  );
}
