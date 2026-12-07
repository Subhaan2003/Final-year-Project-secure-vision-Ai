"use client";

import { useEffect } from "react";
import { worker } from "./browser";

let started: Promise<unknown> | null = null;

/**
 * Starts the MSW browser worker once (React may run effects twice in dev).
 * Loaded only in the browser via next/dynamic, because msw/browser cannot be
 * bundled for the server.
 */
export default function MockWorkerStarter({
  onReady,
  onError,
}: {
  onReady: () => void;
  onError: (error: unknown) => void;
}) {
  useEffect(() => {
    started ??= worker.start({ onUnhandledFrame: "bypass", quiet: true });
    started.then(onReady, onError);
  }, [onReady, onError]);
  return null;
}
