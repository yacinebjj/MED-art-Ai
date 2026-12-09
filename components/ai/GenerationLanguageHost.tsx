"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import {
  answerGenerationLanguage,
  getGenerationLanguageRequest,
  registerGenerationLanguageHost,
  subscribeGenerationLanguage,
} from "@/lib/generation-language-gate";

/**
 * Mounted once in app/dashboard/layout.tsx. Tiny on purpose: the dialog (and
 * Radix behind it) is a separate chunk, warmed while the browser is idle so
 * the first "which language?" still opens instantly.
 */
const loadDialog = () => import("./GenerationLanguageDialog").then((module) => module.GenerationLanguageDialog);
const GenerationLanguageDialog = dynamic(loadDialog, { ssr: false });

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

export function GenerationLanguageHost() {
  const request = useSyncExternalStore(subscribeGenerationLanguage, getGenerationLanguageRequest, () => null);
  // Stays mounted after the first request, so closing animates and reopening is instant.
  const [armed, setArmed] = useState(false);

  useEffect(() => registerGenerationLanguageHost(), []);

  // Leaving the page (back button, link) cancels a pending question: the page
  // that asked is gone, so a late click must not start its generation.
  const pathname = usePathname();
  useEffect(() => {
    const pending = getGenerationLanguageRequest();
    if (pending) answerGenerationLanguage(pending.id, null);
  }, [pathname]);

  useEffect(() => {
    if (request) setArmed(true);
  }, [request]);

  useEffect(() => {
    const warm = () => {
      void loadDialog().catch(() => {
        // Offline or a stale deploy: the chunk loads (or fails visibly) on first use instead.
      });
    };
    const idle = window as IdleWindow;
    if (idle.requestIdleCallback) {
      const handle = idle.requestIdleCallback(warm, { timeout: 5000 });
      return () => idle.cancelIdleCallback?.(handle);
    }
    const timer = window.setTimeout(warm, 3000);
    return () => window.clearTimeout(timer);
  }, []);

  return armed || request ? <GenerationLanguageDialog request={request} /> : null;
}
