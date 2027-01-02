"use client";

import { loadWithRetry } from "@/components/course-viewer/load-with-retry";
import { lazyComponent } from "@/lib/lazy-component";

/**
 * Code that only runs after a gesture (a file, a generation, a selection, an
 * export), kept out of the pages' first download: on a weak 3G link it came
 * before the page's first words. The workspace fetches it once it is at rest
 * (warmWorkspaceTools), so the gesture itself does not wait for it; a gesture
 * that comes sooner fetches what it needs.
 */
export const loadUploads = () => loadWithRetry(() => import("@/lib/upload-client"));
export const loadExplicationRun = () => loadWithRetry(() => import("@/lib/studio-explication-client"));
export const loadTableauNarration = () => loadWithRetry(() => import("@/lib/ai/tableau/narration"));
export const loadReadableReply = () => loadWithRetry(() => import("@/lib/readable-reply"));
export const loadPdfExport = () => loadWithRetry(() => import("@/lib/assistant-export"));

/** The bar over a selected passage (ask, translate, highlight, note). */
export const selectionToolbar = lazyComponent(() => import("@/components/course/workspace/TextSelectionToolbar").then((m) => m.TextSelectionToolbar));

/** The Fiche de Synthèse taking shape while it is drawn. */
export const ficheDrawing = lazyComponent(() => import("@/components/course/workspace/InfographicGeneratingView").then((m) => m.InfographicGeneratingView));

export function warmWorkspaceTools(): void {
  const all: (() => Promise<unknown>)[] = [selectionToolbar.preload, loadUploads, loadExplicationRun, ficheDrawing.preload, loadReadableReply, loadTableauNarration, loadPdfExport];
  for (const load of all) void load().catch(() => undefined);
}
