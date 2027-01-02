"use client";

import { create } from "zustand";
import type { LabToolId } from "@/lib/workspace-lab";
import type { SupportAbout, SupportCategory } from "@/lib/support";

/** What the course/module picker opens for: a Lab tool on a course, or a module's mock exam. */
export type LauncherTarget = { kind: "lab"; tool: LabToolId } | { kind: "exam" };

/** « Support & Avis » (components/support): the page it opens on — the last one used when not said — and what the place it was opened from already knows. */
export interface SupportRequest {
  view?: "feedback" | "issue" | "mine";
  category?: SupportCategory;
  /** The course on screen. */
  place?: string;
  /** « Code de référence » of an error screen. */
  reference?: string;
  /** What a medical error points at: a passage, a question, an answer. */
  about?: SupportAbout;
}

/**
 * Overlays shared by the whole dashboard shell (Sidebar, Topbar, dashboard
 * cards can all open them; they are rendered once, in the shell layout — the
 * support window in the dashboard layout, so that a course can open it too).
 */
interface CockpitUiState {
  spotlightOpen: boolean;
  setSpotlightOpen: (open: boolean) => void;
  launcher: LauncherTarget | null;
  openLauncher: (target: LauncherTarget) => void;
  closeLauncher: () => void;
  /** null = closed. */
  support: SupportRequest | null;
  openSupport: (request?: SupportRequest) => void;
  closeSupport: () => void;
}

export const useCockpitUi = create<CockpitUiState>()((set) => ({
  spotlightOpen: false,
  setSpotlightOpen: (open) => set({ spotlightOpen: open }),
  launcher: null,
  openLauncher: (target) => set({ launcher: target, spotlightOpen: false }),
  closeLauncher: () => set({ launcher: null }),
  support: null,
  openSupport: (request = {}) => set({ support: request, spotlightOpen: false }),
  closeSupport: () => set({ support: null }),
}));
