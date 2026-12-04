"use client";

import { useUsage } from "@/hooks/useUsage";
import { cn } from "@/lib/utils";
import { Lock } from "./icons";

/**
 * Observation médicale — what this account may generate (lib/subscription.ts
 * reserveObservation is the authority; this only shapes the buttons):
 *   unlimited  a paid plan — nothing changes, nothing is shown
 *   trial      a free account with its one free observation left
 *   locked     a free account that has used it: generating opens the paywall
 *   unknown    not known yet (usage loading, older server): buttons as usual,
 *              the server decides
 */
export type ObservationAccess = "unlimited" | "trial" | "locked" | "unknown";

export function useObservationAccess(): ObservationAccess {
  const { usage } = useUsage();
  const observations = usage?.observations;
  if (!observations) return "unknown";
  if (observations.unlimited) return "unlimited";
  if (!observations.ready) return "unknown";
  return observations.used < observations.cap ? "trial" : "locked";
}

/**
 * Corner badge on a generate button (the button must be `relative`): out of
 * the layout, so it never moves anything when the account's usage arrives.
 */
export function GenerateBadge({ access, className }: { access: ObservationAccess; className?: string }) {
  if (access !== "trial" && access !== "locked") return null;
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute -right-1.5 -top-2 inline-flex items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 py-[1px] text-[10px] font-extrabold leading-4 shadow-sm ring-1",
        access === "trial" ? "bg-emerald-500 text-white ring-white/40 dark:ring-slate-900/40" : "bg-amber-400 text-slate-900 ring-white/50 dark:ring-slate-900/40",
        className
      )}
    >
      {access === "trial" ? (
        "1 essai gratuit"
      ) : (
        <>
          <Lock className="h-2.5 w-2.5" strokeWidth={3} />
          Pro
        </>
      )}
    </span>
  );
}

/** Words read after a generate button's own label (visually hidden). */
export function AccessHint({ access }: { access: ObservationAccess }) {
  if (access === "trial") return <span className="sr-only"> — 1 essai gratuit disponible</span>;
  if (access === "locked") return <span className="sr-only"> — réservé aux abonnés Pro</span>;
  return null;
}
