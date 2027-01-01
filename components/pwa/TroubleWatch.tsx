"use client";

import { useEffect } from "react";
import { isChunkLoadError } from "@/lib/chunk-recovery";
import { tellTrouble } from "@/lib/tell-trouble";

/**
 * Errors that no screen shows, on every page, the landing and the sign-in
 * included: the team is told (lib/tell-trouble.ts). A file that does not load
 * is left to the reload that mends it (ChunkErrorRecovery), told only when it
 * does not. Renders nothing.
 */
export function TroubleWatch(): null {
  useEffect(() => {
    // The app runs: the line of <head> that would have said it did not start goes quiet (lib/trouble-early.ts).
    Object.assign(window, { medartStarted: true });
    const onError = (event: ErrorEvent) => {
      if (!isChunkLoadError(event.error)) tellTrouble(event.error, false, event);
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      if (!isChunkLoadError(event.reason)) tellTrouble(event.reason);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
