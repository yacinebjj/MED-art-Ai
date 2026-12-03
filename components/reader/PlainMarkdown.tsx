"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const REMARK_PLUGINS = [remarkGfm];

/**
 * Plain GitHub-flavoured Markdown with the given element renderers — the
 * Studio note preview and the Exemples tile's article fallback.
 *
 * Default export, loaded with next/dynamic by those two places: they are
 * rarely shown, and importing react-markdown directly put the whole
 * Markdown engine in the module workspace's first download.
 */
export default function PlainMarkdown({ markdown, components }: { markdown: string; components?: Components }) {
  return (
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components}>
      {markdown}
    </ReactMarkdown>
  );
}
