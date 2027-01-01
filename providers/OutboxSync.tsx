"use client";

import { useEffect } from "react";
import { usePageAtRest } from "@/hooks/usePageAtRest";
import { quizAnswers } from "@/lib/quiz-answers";
import { highlightChanges } from "@/lib/reading/highlight-changes";
import { cardRatings } from "@/lib/study/card-ratings";
import { useAuth } from "@/providers/AuthProvider";

const SEND_EVERY_MS = 60_000;

/**
 * Sends what this device still has to tell the server (lib/outbox.ts): on
 * opening the site, when the connection comes back, when the student leaves
 * or returns to the page, and once a minute. Nothing waiting: nothing is
 * sent. Renders nothing.
 */
export function OutboxSync() {
  const userId = useAuth().user?.id ?? null;
  const atRest = usePageAtRest();
  useEffect(() => {
    if (!userId || !atRest) return;
    const send = () => {
      if (navigator.onLine === false) return;
      void quizAnswers.send();
      void cardRatings.send();
      void highlightChanges.send();
    };
    send();
    const timer = window.setInterval(send, SEND_EVERY_MS);
    window.addEventListener("online", send);
    document.addEventListener("visibilitychange", send);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", send);
      document.removeEventListener("visibilitychange", send);
    };
  }, [userId, atRest]);
  return null;
}
