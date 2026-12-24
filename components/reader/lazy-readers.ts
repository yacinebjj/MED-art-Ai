"use client";

import { calmReply } from "@/components/assistant/calm/load-reply";
import { lazyComponent } from "@/lib/lazy-component";

/**
 * The Markdown readers of the module workspace, each its own chunk
 * (react-markdown, remark/rehype, the medical callouts, the citation chips and
 * the Mermaid loader used to be a large part of the workspace's first
 * download). This module only holds the loaders: importing it pulls none of
 * that code in. The Copilot's replies have their own, shared with the
 * Dashboard (components/assistant/calm/load-reply.ts).
 */

/** The Studio Explication's reader. */
export const explicationReader = lazyComponent(() => import("@/components/course/workspace/ExplicationReader").then((m) => m.ExplicationReader));

/** Plain GitHub-flavoured Markdown: the Studio note preview, the Exemples tile's article fallback. */
export const plainMarkdown = lazyComponent(() => import("@/components/reader/PlainMarkdown").then((m) => m.default));

/**
 * Starts the workspace's reader chunks now — called as the workspace page's
 * code runs, so they download while the page hydrates and its data loads,
 * and are in before the course or the conversation needs them.
 */
export function preloadWorkspaceReaders(): void {
  if (typeof window === "undefined") return;
  void explicationReader.preload().catch(() => undefined);
  void calmReply.preload().catch(() => undefined);
}
