"use client";

import { AZKAR_ENABLED } from "@/lib/feature-flags";
import { lazyComponent } from "@/lib/lazy-component";
import { usePageAtRest } from "@/hooks/usePageAtRest";

const reminder = lazyComponent(() => import("@/components/spiritual/AzkarReminder").then((m) => m.AzkarReminder));

/** Brings the hourly reminder in once the page is at rest: it has nothing to show before, and no page waits for its code. */
export function AzkarMount() {
  const atRest = usePageAtRest();
  const { Component } = reminder.useLoaded(AZKAR_ENABLED && atRest);
  return Component ? <Component /> : null;
}
