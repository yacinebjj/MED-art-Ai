"use client";

import { useCallback, useState } from "react";
import { Presentation } from "@/components/assistant/CopilotIcons";
import type { CopilotMenuRow } from "@/components/assistant/CopilotAttachMenu";
import type { CalmDockChip } from "@/components/assistant/calm/CalmDock";
import { usePaywall } from "@/components/billing/PaywallProvider";
import { useToast } from "@/components/ui/Toast";
import { loadTableauOverlay } from "@/components/tableau/useTableauLauncher";
import { tableauEntryView, useTableauQuota } from "@/components/tableau/useTableauQuota";
import { tTableau } from "@/lib/translations/tableau";
import type { Language } from "@/providers/LanguageProvider";

/**
 * Mode Tableau in a Copilot's « + » menu (both of them): its line, with what
 * is left today, and its chip above the text once armed. Armed, it applies to
 * ONE message: that message opens a live board lesson instead of a reply. A
 * second tap disarms it; without a lesson left, a tap says when they are back
 * (Pro) or opens the pro_tableau paywall, and nothing is requested.
 */
export function useTableauEntry({ language, closeMenu, onArm }: { language: Language; closeMenu: () => void; onArm: () => void }) {
  const [armed, setArmed] = useState(false);
  const { openPaywall } = usePaywall();
  const { toast } = useToast();
  const { state, ensureFresh } = useTableauQuota();
  const view = tableauEntryView(state, language);
  const disarm = useCallback(() => setArmed(false), []);

  function select() {
    closeMenu();
    if (armed) return setArmed(false);
    if (view.action === "paywall") return openPaywall("pro_tableau");
    if (view.action === "limit") return toast({ variant: "info", title: tTableau("entry", language), description: view.limitMessage ?? undefined });
    if (view.action !== "arm") return;
    setArmed(true);
    // The board's own code, fetched while the question is being written.
    loadTableauOverlay().catch(() => undefined);
    onArm();
  }

  const row: CopilotMenuRow = {
    id: "tableau",
    icon: Presentation,
    label: tTableau("entry", language),
    hint: tTableau("entryHint", language),
    badge: view.badge,
    onSelect: select,
    disabled: view.disabled,
    active: armed,
  };
  const chip: CalmDockChip | null = armed
    ? { id: "tableau", icon: Presentation, label: tTableau("entry", language), badge: view.badge, onRemove: disarm, removeLabel: tTableau("disarm", language) }
    : null;
  return { armed, disarm, ensureFresh, row, chip };
}
