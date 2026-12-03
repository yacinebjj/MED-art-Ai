"use client";

import { lazyComponent } from "@/lib/lazy-component";
import type { StreamedMarkdown } from "@/components/assistant/StreamedMarkdown";
import type { ChatRichMarkdown } from "@/components/course/workspace/ChatRichMarkdown";

/**
 * The Markdown readers of the module workspace, each its own chunk
 * (react-markdown, remark/rehype, the medical callouts, the citation chips and
 * the Mermaid loader used to be a large part of the workspace's first
 * download). This module only holds the loaders: importing it pulls none of
 * that code in (the imports above are type-only).
 */

/** The Studio Explication's reader. */
export const explicationReader = lazyComponent(() => import("@/components/course/workspace/ExplicationReader").then((m) => m.ExplicationReader));

/** The Co-pilot replies' renderers, loaded together. */
export interface ReplyRenderers {
  StreamedMarkdown: typeof StreamedMarkdown;
  ChatRichMarkdown: typeof ChatRichMarkdown;
}
export const replyRenderers = lazyComponent<ReplyRenderers>(() =>
  Promise.all([import("@/components/assistant/StreamedMarkdown"), import("@/components/course/workspace/ChatRichMarkdown")]).then(([streamed, rich]) => ({
    StreamedMarkdown: streamed.StreamedMarkdown,
    ChatRichMarkdown: rich.ChatRichMarkdown,
  }))
);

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
  void replyRenderers.preload().catch(() => undefined);
}
