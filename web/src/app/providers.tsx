"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useCallback, useState, type ReactNode } from "react";
import { ApiError } from "@/lib/api/errors";
import { AuthProvider } from "@/lib/auth/auth-context";
import { config } from "@/lib/config";

// Browser-only: msw/browser cannot be bundled for server rendering.
const MockWorkerStarter = dynamic(() => import("@/mocks/mock-worker-starter"), { ssr: false });

/** In mock mode, holds rendering until the mock API is ready to answer. */
function MockApiGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"starting" | "ready" | "failed">(
    config.apiMode === "mock" ? "starting" : "ready",
  );
  const onReady = useCallback(() => setState("ready"), []);
  const onError = useCallback((error: unknown) => {
    console.error("Mock API failed to start", error);
    setState("failed");
  }, []);

  if (state === "ready") return <>{children}</>;
  return (
    <>
      <MockWorkerStarter onReady={onReady} onError={onError} />
      {state === "failed" ? (
        <p role="alert" className="p-6">
          The mock API could not start. See the browser console.
        </p>
      ) : (
        <p className="p-6 text-sm text-gray-500">Starting mock API…</p>
      )}
    </>
  );
}

export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Retry once on network/server errors; never retry 4xx client errors.
        retry: (failureCount, error) =>
          failureCount < 1 &&
          !(error instanceof ApiError && error.status >= 400 && error.status < 500),
        refetchOnWindowFocus: false,
      },
    },
  });
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(makeQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <MockApiGate>
        <AuthProvider>{children}</AuthProvider>
      </MockApiGate>
    </QueryClientProvider>
  );
}
