"use client";

import { useEffect } from "react";
import { usePageAtRest } from "@/hooks/usePageAtRest";

const RING_EVERY_MS = 55 * 60 * 1000;
const LAST_RING_KEY = "medart:site-clock-at";

/**
 * Tells the server, at most once an hour from this browser, that an hour has
 * passed: it then sends what is due to everyone (app/api/clock). Nothing is
 * shown, nothing waits for the answer.
 */
export function useSiteClock(userId: string | null): void {
  const atRest = usePageAtRest();
  useEffect(() => {
    if (!userId || !atRest) return;
    const ring = () => {
      if (document.visibilityState !== "visible" || navigator.onLine === false) return;
      try {
        const last = Number(localStorage.getItem(LAST_RING_KEY) ?? 0);
        if (Date.now() - last < RING_EVERY_MS) return;
        // Noted before the request: two open tabs never ring together.
        localStorage.setItem(LAST_RING_KEY, String(Date.now()));
      } catch {
        return; // No memory in this browser: the other students ring.
      }
      void fetch("/api/clock", { method: "POST" }).catch(() => {});
    };
    ring();
    document.addEventListener("visibilitychange", ring);
    return () => document.removeEventListener("visibilitychange", ring);
  }, [userId, atRest]);
}
