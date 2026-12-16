"use client";

import { Presentation, X } from "@/components/assistant/CopilotIcons";
import { tTableau } from "@/lib/translations/tableau";
import type { Language } from "@/providers/LanguageProvider";

/**
 * Mode Tableau armed in a Copilot composer: the same sky pill as an armed
 * quick action or answer mode, with what is left today; × disarms.
 */
export function TableauChip({ language, badge, onDisarm }: { language: Language; badge: string | null; onDisarm: () => void }) {
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-sky-600 py-1 pl-2.5 pr-1 text-xs font-semibold text-white">
      <Presentation className="h-3.5 w-3.5 shrink-0" />
      <span className="shrink-0">{tTableau("entry", language)}</span>
      {badge && <span className="min-w-0 truncate font-medium text-white/80">· {badge}</span>}
      <button
        type="button"
        onClick={onDisarm}
        aria-label={tTableau("disarm", language)}
        className="touch-target relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-white/20 active:bg-white/25"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}
