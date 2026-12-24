"use client";

import { cn } from "@/lib/utils";

/**
 * Small shared pieces of both Copilots (the dashboard's and the module
 * workspace's): the length counter, and the measures the conversation clears.
 */

/**
 * How much of the length limit (lib/chat-constants.ts COPILOT_MESSAGE_MAX_CHARS)
 * the composer's text uses — shown only once it nears it, right above the
 * pill's top-right corner; red once past it (Send then waits).
 */
export function CopilotLengthCounter({ length, max }: { length: number; max: number }) {
  if (length <= max * 0.85) return null;
  const over = length > max;
  return (
    <span
      aria-live="polite"
      className={cn(
        "pointer-events-none absolute right-7 top-0 text-[11px] tabular-nums sm:right-8",
        over ? "font-semibold text-red-600 dark:text-red-400" : "text-slate-500 dark:text-white/55"
      )}
    >
      {length.toLocaleString("fr-FR")} / {max.toLocaleString("fr-FR")}
    </span>
  );
}

/**
 * Publishes the floating header's and composer's heights to the elements
 * that clear them — only those marked data-copilot-inset (the thread, its
 * content, the welcome) — and only when a value changed (then, true). The
 * variables are registered non-inheriting (app/globals.css): a composer
 * growing by a line restyles those few boxes, never every message inside
 * them. floorPx is the gap between the pill's bottom edge and the column's
 * (the dock's bottom padding plus any tab bar below it).
 */
export function publishCopilotInsets(column: HTMLElement, headerPx: number, composerPx: number, floorPx = 0): boolean {
  const values: [string, string][] = [
    ["--copilot-header-h", `${Math.round(headerPx)}px`],
    ["--copilot-composer-h", `${Math.round(composerPx)}px`],
    ["--copilot-floor-h", `${Math.round(floorPx)}px`],
  ];
  let changed = false;
  column.querySelectorAll<HTMLElement>("[data-copilot-inset]").forEach((element) => {
    for (const [name, value] of values) {
      if (element.style.getPropertyValue(name) === value) continue;
      element.style.setProperty(name, value);
      changed = true;
    }
  });
  return changed;
}

/** A dock's bottom padding in px (its pill's bottom edge sits that high). */
export function dockFloor(dock: HTMLElement | null): number {
  return dock ? Number.parseFloat(getComputedStyle(dock).paddingBottom) || 0 : 0;
}
