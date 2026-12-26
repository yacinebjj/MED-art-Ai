"use client";

import { useState, type ComponentType } from "react";
import dynamic from "next/dynamic";
import { useBornInBrowser } from "@/hooks/useBornInBrowser";
import { WidgetSkeleton } from "./primitives";

let ready: ComponentType | null = null;
const keep = (m: typeof import("./AnalyticsHub")) => (ready = m.AnalyticsHub);

// Last section of the home, below the fold on every phone: its six widgets
// (and their charts/metrics code) load after the first paint instead of in it.
const LazyAnalyticsHub = dynamic(() => import("./AnalyticsHub").then(keep), {
  loading: () => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
      <WidgetSkeleton cascadeIndex={0} />
      <WidgetSkeleton cascadeIndex={1} />
    </div>
  ),
});

/**
 * The home's analytics. Back on the home from another tab, their code is
 * already here: rendered directly, with the rest of the page — next/dynamic
 * would show its two skeletons again for a moment.
 */
export function AnalyticsSection() {
  const born = useBornInBrowser();
  const [Hub] = useState(() => (born ? ready : null));
  return Hub ? <Hub /> : <LazyAnalyticsHub />;
}
