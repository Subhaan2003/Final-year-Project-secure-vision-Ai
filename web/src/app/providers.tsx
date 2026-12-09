"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { Suspense, useCallback, useState, type ReactNode } from "react";
import { ApiError } from "@/lib/api/errors";
import { markApiReady } from "@/lib/api/ready";
import { AuthProvider } from "@/lib/auth/auth-context";
import { config } from "@/lib/config";

// Browser-only: msw/browser cannot be bundled for server rendering.
const MockWorkerStarter = dynamic(() => import("@/mocks/mock-worker-starter"), { ssr: false });

/**
 * In mock mode, starts the Mock Service Worker beside the page. Pages render
 * immediately (also on the server); API requests wait for the worker (see
 * lib/api/ready.ts).
 */
function MockApiStarter({ children }: { children: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const onReady = useCallback(() => markApiReady(), []);
  const onError = useCallback((error: unknown) => {
    console.error("Mock API failed to start", error);
    setFailed(true);
    markApiReady(); // let requests fail visibly instead of waiting forever
  }, []);

  return (
    <>
      {config.apiMode === "mock" && (
        <Suspense fallback={null}>
          <MockWorkerStarter onReady={onReady} onError={onError} />
        </Suspense>
      )}
      {failed && (
        <p role="alert" className="p-4 text-sm">
          The mock API could not start. See the browser console.
        </p>
      )}
      {children}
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
      <MockApiStarter>
        <AuthProvider>{children}</AuthProvider>
      </MockApiStarter>
    </QueryClientProvider>
  );
}
