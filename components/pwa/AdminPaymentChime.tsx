"use client";

import { useEffect } from "react";
import { ADMIN_PAYMENT_MESSAGE, paymentAlertsOnHere, playPaymentChime, unlockPaymentChime } from "@/lib/admin-payment-chime";

/**
 * Rings the MedArt payment chime in an open, visible window when an admin
 * payment alert arrives (public/sw.js posts ADMIN_PAYMENT_MESSAGE; only admin
 * devices ever receive one, so this never sounds for a student). Where alerts
 * are on, the first tap silently unlocks the sound for iPhone. Renders nothing.
 */
export function AdminPaymentChime(): null {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const container = navigator.serviceWorker;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; at?: unknown } | null;
      if (data?.type !== ADMIN_PAYMENT_MESSAGE || document.visibilityState !== "visible") return;
      // A message held while the page was frozen must not ring later on.
      if (typeof data.at === "number" && Date.now() - data.at > 15000) return;
      void playPaymentChime();
    };
    container.addEventListener("message", onMessage);

    const armed = paymentAlertsOnHere();
    const unlock = () => unlockPaymentChime();
    if (armed) window.addEventListener("pointerdown", unlock, { once: true, capture: true });
    return () => {
      container.removeEventListener("message", onMessage);
      if (armed) window.removeEventListener("pointerdown", unlock, { capture: true });
    };
  }, []);
  return null;
}
