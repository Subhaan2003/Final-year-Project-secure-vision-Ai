"use client";

import { useEffect, useRef } from "react";

const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown", "scroll", "touchstart"] as const;

/**
 * Calls `onIdle` once the user has not interacted with the page for
 * `timeoutMinutes`. Disabled when `timeoutMinutes` is null.
 */
export function useIdleTimeout(timeoutMinutes: number | null, onIdle: () => void): void {
  const onIdleRef = useRef(onIdle);
  useEffect(() => {
    onIdleRef.current = onIdle;
  }, [onIdle]);

  useEffect(() => {
    if (timeoutMinutes === null) return;
    const timeoutMs = timeoutMinutes * 60_000;
    let lastActivity = Date.now();
    let timer: ReturnType<typeof setTimeout>;

    const check = () => {
      const idleFor = Date.now() - lastActivity;
      if (idleFor >= timeoutMs) {
        onIdleRef.current();
      } else {
        timer = setTimeout(check, timeoutMs - idleFor);
      }
    };
    const onActivity = () => {
      lastActivity = Date.now();
    };

    timer = setTimeout(check, timeoutMs);
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    return () => {
      clearTimeout(timer);
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
    };
  }, [timeoutMinutes]);
}
