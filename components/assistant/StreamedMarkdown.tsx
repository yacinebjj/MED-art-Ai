"use client";

import { Component, forwardRef, memo, useMemo, type ReactNode } from "react";
import ReactMarkdown, { type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cleanAssistantMarkdown, tidyLiveBlock } from "@/lib/assistant-markdown";
import { dominantDirection } from "@/lib/text-direction";
import { FigureBlockContext, FigureRegistryContext, createFigureRegistry } from "@/lib/medical-figure-registry";
import { MedicalFigure } from "@/components/assistant/MedicalFigure";
import { SvgFigure, SvgLiveContext } from "@/components/assistant/SvgFigure";
import { SchemaFigure } from "@/components/assistant/SchemaFigure";
import { isSvgCodeBlock, plainTextWithoutSvg } from "@/lib/svg-blocks";
import { isSchemaCodeBlock } from "@/lib/medart-schema";
import { ReplyImageGallery } from "@/components/assistant/ReplyImageGallery";
import { TopicImages } from "@/components/assistant/TopicImages";

/**
 * Markdown renderer for assistant replies, built for streaming.
 *
 * Two things make a long, still-arriving answer cheap and lively:
 *
 * 1. BLOCK MEMOIZATION. The reply is split into top-level blocks (paragraphs,
 *    lists, tables, fenced code) and each block is its own memoized
 *    <ReactMarkdown>. While streaming, only the LAST block's text changes, so
 *    every earlier block skips parsing and rendering entirely instead of the
 *    whole answer being re-parsed on every frame.
 * 2. WORD FADE. Words of the live (last) block are wrapped in spans that fade
 *    in. React keys those spans by position, so a span that already exists is
 *    never re-mounted — only words that just arrived mount, and only they
 *    play the animation. Finished blocks render plain (no spans).
 */

// --- Block splitting ---------------------------------------------------------

/**
 * Splits markdown at blank lines that are OUTSIDE a fenced code block and
 * whose next line is not indented (an indented line after a blank is a
 * continuation of a list item or an indented block, and splitting there
 * would change how it parses). Trailing whitespace is trimmed from each
 * block so a finished block's string never changes again — which is what
 * lets React.memo skip it.
 */
export function splitIntoBlocks(text: string): string[] {
  if (!text.trim()) return [];
  const lines = text.split("\n");
  const blocks: string[] = [];
  let current: string[] = [];
  let fenceChar: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (fenceChar === null) fenceChar = fence[1][0];
      else if (fence[1][0] === fenceChar) fenceChar = null;
    }
    current.push(line);

    if (fenceChar === null && line.trim() === "") {
      let next = i + 1;
      while (next < lines.length && lines[next].trim() === "") next++;
      if (next < lines.length && !/^\s/.test(lines[next]) && current.some((l) => l.trim() !== "")) {
        blocks.push(current.join("\n").replace(/\s+$/, ""));
        current = [];
      }
    }
  }
  const rest = current.join("\n").replace(/\s+$/, "");
  if (rest) blocks.push(rest);
  return blocks;
}

// --- Word fade plugin ---------------------------------------------------------

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function wrapWords(node: HastNode, counter: { index: number }) {
  if (!node.children) return;
  // Code is shown as written — never wrapped or animated.
  if (node.type === "element" && (node.tagName === "pre" || node.tagName === "code")) return;

  const next: HastNode[] = [];
  for (const child of node.children) {
    if (child.type === "text" && child.value && /\S/.test(child.value)) {
      for (const part of child.value.split(/(\s+)/)) {
        if (!part) continue;
        if (/^\s+$/.test(part)) {
          next.push({ type: "text", value: part });
          continue;
        }
        // Small positional stagger so a burst of words arriving in one network
        // chunk ripples in rather than popping together. Existing spans never
        // re-run it (they keep their React identity), so it only affects new words.
        const delayMs = (counter.index++ % 8) * 22;
        next.push({
          type: "element",
          tagName: "span",
          properties: { className: ["stream-word"], style: `animation-delay:${delayMs}ms` },
          children: [{ type: "text", value: part }],
        });
      }
    } else {
      wrapWords(child, counter);
      next.push(child);
    }
  }
  node.children = next;
}

export type RehypePlugin = NonNullable<Options["rehypePlugins"]>[number];

const rehypeWordFade: RehypePlugin = () => (tree: unknown) => {
  wrapWords(tree as HastNode, { index: 0 });
};

// --- Reading direction ---------------------------------------------------------

/** Blocks that get their own direction (lists and tables too, so their markers and columns follow). */
const DIRECTED_TAGS = new Set(["p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "th", "td", "ul", "ol", "table"]);

function textOf(node: HastNode): string {
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(textOf).join("");
}

function setDirections(node: HastNode) {
  for (const child of node.children ?? []) {
    if (child.type === "element" && child.tagName && DIRECTED_TAGS.has(child.tagName)) {
      const dir = dominantDirection(textOf(child));
      if (dir) child.properties = { ...(child.properties ?? {}), dir };
    }
    setDirections(child);
  }
}

/** Each block reads the way most of its letters do (lib/text-direction.ts): Arabic right to left, French left to right, whatever word it opens on. */
const rehypeDirection: RehypePlugin = () => (tree: unknown) => {
  setDirections(tree as HastNode);
};

// --- French spacing ------------------------------------------------------------

/**
 * French puts a space before « : ; ! ? » and inside guillemets — and a plain
 * space there lets the line break right before the sign, leaving a lone
 * « : » or « ? » at the start of the next line. Only spaces already written
 * become non-breaking (none is ever added, so English, ratios and times are
 * untouched): a no-break space before a colon, a narrow one elsewhere, as in
 * French typesetting. Code stays as written.
 */
function frenchSpacing(value: string): string {
  return value
    .replace(/[ \t]+:/g, " :")
    .replace(/[ \t]+([;!?»])/g, " $1")
    .replace(/«[ \t]+/g, "« ");
}

function spaceFrench(node: HastNode) {
  if (node.type === "element" && (node.tagName === "pre" || node.tagName === "code")) return;
  for (const child of node.children ?? []) {
    if (child.type === "text" && child.value) child.value = frenchSpacing(child.value);
    else spaceFrench(child);
  }
}

const rehypeFrenchSpacing: RehypePlugin = () => (tree: unknown) => {
  spaceFrench(tree as HastNode);
};

const REHYPE_PLUGINS: Options["rehypePlugins"] = [rehypeFrenchSpacing, rehypeDirection];
const LIVE_REHYPE_PLUGINS: Options["rehypePlugins"] = [rehypeFrenchSpacing, rehypeDirection, rehypeWordFade];
const REMARK_PLUGINS: Options["remarkPlugins"] = [remarkGfm];

// --- Element overrides ---------------------------------------------------------

// Every block gets its own direction (rehypeDirection above): a single reply
// commonly mixes French with an Arabic/Darija clarification. dir="auto" is
// only the fallback for a block with no letters.
const MARKDOWN_COMPONENTS: Options["components"] = {
  p: ({ children, dir }) => <p dir={dir ?? "auto"} className="animate-in fade-in duration-300">{children}</p>,
  li: ({ children, dir }) => <li dir={dir ?? "auto"} className="animate-in fade-in duration-300">{children}</li>,
  h1: ({ children, dir }) => <h1 dir={dir ?? "auto"} className="animate-in fade-in duration-300">{children}</h1>,
  h2: ({ children, dir }) => <h2 dir={dir ?? "auto"} className="animate-in fade-in duration-300">{children}</h2>,
  h3: ({ children, dir }) => <h3 dir={dir ?? "auto"} className="animate-in fade-in duration-300">{children}</h3>,
  h4: ({ children, dir }) => <h4 dir={dir ?? "auto"} className="animate-in fade-in duration-300">{children}</h4>,
  // A quiet callout rather than a quotation: no italics, no added quote marks.
  // Logical sides, so an Arabic block puts its rule on the right.
  blockquote: ({ children, dir }) => (
    <blockquote
      dir={dir ?? "auto"}
      className="my-[1em] animate-in fade-in rounded-e-2xl border-s-[3px] border-s-sky-400/80 bg-sky-500/[0.05] py-[0.55em] pe-[1em] ps-[1.05em] font-[480] not-italic text-slate-800 duration-300 dark:border-s-sky-400/60 dark:bg-sky-400/[0.07] dark:text-zinc-200 [&>p:first-of-type]:before:content-none [&>p:last-of-type]:after:content-none [&>p]:my-[0.3em]"
    >
      {children}
    </blockquote>
  ),
  // A card, not a grid of lines: rounded, a hairline ring and a soft shadow,
  // a tinted header, generous cells, the first column set as the row's label,
  // quiet zebra rows. The wrapper scrolls, not the page: overscroll-x-contain
  // stops a table swipe from chaining into the thread, and the table only
  // widens as far as its columns need (min-w on cells) before it scrolls.
  // not-prose: Typography's own table rules stay out of it.
  table: ({ children, dir }) => (
    <div
      dir={dir}
      className="not-prose my-[1.1em] w-full max-w-full animate-in fade-in overflow-x-auto overscroll-x-contain rounded-2xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_14px_34px_-22px_rgba(15,23,42,0.28)] ring-1 ring-black/[0.07] duration-300 dark:bg-white/[0.025] dark:shadow-none dark:ring-white/[0.09]"
    >
      <table className="my-0 w-full min-w-full border-separate border-spacing-0 text-start text-[0.875em] leading-[1.55] text-slate-700 [font-variant-numeric:tabular-nums] dark:text-zinc-300 [&_tbody>tr:last-child>td]:border-b-0 [&_td:first-child]:font-semibold [&_td:first-child]:text-slate-900 dark:[&_td:first-child]:text-white">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-slate-50 dark:bg-white/[0.045]">{children}</thead>,
  th: ({ children, dir }) => (
    <th
      dir={dir ?? "auto"}
      className="min-w-[7.5rem] border-b border-black/[0.08] px-4 py-3 text-start align-bottom text-[0.9em] font-semibold leading-[1.35] tracking-[-0.005em] text-slate-900 dark:border-white/[0.09] dark:text-white"
    >
      {children}
    </th>
  ),
  td: ({ children, dir }) => (
    <td dir={dir ?? "auto"} className="min-w-[7.5rem] border-b border-black/[0.055] px-4 py-3 align-top dark:border-white/[0.06] [&>p]:my-0">
      {children}
    </td>
  ),
  tr: ({ children }) => <tr className="transition-colors even:bg-slate-50/70 dark:even:bg-white/[0.02] [@media(hover:hover)]:hover:bg-sky-50/60 dark:[@media(hover:hover)]:hover:bg-sky-400/[0.05]">{children}</tr>,
  pre: ({ node, children }) => {
    // Display formulas (```medart-formula, written by lib/assistant-markdown.ts) are a centred card, not code.
    const code = (node as unknown as HastNode | undefined)?.children?.[0];
    const classes = code?.properties?.className;
    // A schema the Copilot drew (```svg, lib/svg-blocks.ts — or any markup block that is one, in any case): a sanitized, interactive figure, never its code.
    const language = Array.isArray(classes) ? String(classes.find((name) => String(name).startsWith("language-")) ?? "").slice("language-".length) : "";
    const source = code?.tagName === "code" ? (code.children ?? []).map((child) => child.value ?? "").join("") : "";
    // A MedArt schema (```medart-schema: its structure as JSON, lib/medart-schema.ts): drawn by the app, never its code.
    if (isSchemaCodeBlock(language, source)) {
      return <SchemaFigure code={source} />;
    }
    if (isSvgCodeBlock(language, source)) {
      return <SvgFigure code={source} />;
    }
    if (Array.isArray(classes) && classes.includes("language-medart-formula")) {
      const formula = (code?.children ?? []).map((child) => child.value ?? "").join("").replace(/\n+$/, "");
      return (
        <div
          dir="ltr"
          className="my-[0.7em] overflow-x-auto overscroll-x-contain whitespace-pre-line rounded-xl border border-sky-500/15 bg-sky-500/[0.05] px-4 py-2.5 text-center text-[1em] font-medium leading-relaxed text-slate-900 [font-variant-numeric:tabular-nums] dark:border-sky-400/15 dark:bg-sky-400/[0.06] dark:text-white"
        >
          {formula}
        </div>
      );
    }
    return (
      <pre dir="ltr" className="my-[0.7em] max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-black/[0.06] bg-slate-50 p-3.5 text-[0.8125rem] leading-relaxed text-slate-800 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-zinc-200">
        {children}
      </pre>
    );
  },
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="break-words">
      {children}
    </a>
  ),
  // An image the reply embedded is never shown as the model wrote it: only as
  // the verified picture an open repository has for it, or not at all
  // (components/assistant/MedicalFigure.tsx, lib/medical-images.ts). Its
  // offset in the block gives its place in the reply (several images stay
  // distinct, lib/medical-figure-registry.ts).
  img: ({ src, alt, node }) => (
    <MedicalFigure
      src={typeof src === "string" ? src : undefined}
      alt={alt}
      offset={(node as { position?: { start?: { offset?: number } } } | undefined)?.position?.start?.offset ?? 0}
    />
  ),
};

// --- Error containment -----------------------------------------------------------

/**
 * Streaming a PARTIAL markdown chunk (an unclosed fence, a half-written table
 * row) can, on rare intermediate states, throw inside the parser itself — not
 * something this app's own code can prevent with null checks. A class Error
 * Boundary (React has no hook equivalent) catches that render exception and
 * falls back to the block's RAW text instead of taking the whole page down;
 * it retries automatically on the next chunk (getDerivedStateFromProps),
 * since the construct is very often valid again one token later. Now scoped
 * PER BLOCK, so one bad block no longer degrades the entire answer.
 */
class MarkdownErrorBoundary extends Component<{ content: string; children: ReactNode }, { hasError: boolean; lastContent: string }> {
  state = { hasError: false, lastContent: this.props.content };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  static getDerivedStateFromProps(props: { content: string }, state: { hasError: boolean; lastContent: string }) {
    if (props.content !== state.lastContent) return { hasError: false, lastContent: props.content };
    return null;
  }

  componentDidCatch(error: unknown) {
    console.error("[assistant] Rendu Markdown échoué sur ce bloc — repli sur texte brut (non bloquant) :", error);
  }

  render() {
    // Plain text, each schema named rather than printed as code (lib/svg-blocks.ts).
    if (this.state.hasError) return <p dir="auto" className="whitespace-pre-wrap">{plainTextWithoutSvg(this.props.content)}</p>;
    return this.props.children;
  }
}

const MarkdownBlock = memo(function MarkdownBlock({
  index,
  text,
  live,
  rehypePlugins,
  components,
}: {
  /** The block's place in the reply — its figures' order (lib/medical-figure-registry.ts). */
  index: number;
  text: string;
  /** Still arriving: an SVG schema in it waits for its end (components/assistant/SvgFigure.tsx). */
  live: boolean;
  rehypePlugins: Options["rehypePlugins"];
  components: Options["components"];
}) {
  return (
    <MarkdownErrorBoundary content={text}>
      <FigureBlockContext.Provider value={index}>
        <SvgLiveContext.Provider value={live}>
          <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={rehypePlugins} components={components}>
            {text}
          </ReactMarkdown>
        </SvgLiveContext.Provider>
      </FigureBlockContext.Provider>
    </MarkdownErrorBoundary>
  );
});

// --- Public component --------------------------------------------------------------

// Sizing notes:
//  - 17px on phones and 18px from sm (two steps up from 15/16 on 2026-11-05,
//    for eyes reading long medical answers), in medium weight (500), with a
//    1.55 line-height. Written in rem (text-[1.0625rem]), not px:
//    app/globals.css's phone type scale lifts named and px sizes (text-sm,
//    text-[15px]…) a step below md, which would shift the size again.
//  - No prose-{size} modifier on purpose — Typography scales headings and
//    spacing in `em` from the container's own font-size, so one font-size
//    here tunes the whole scale at once, and every gap below is in em too.
//  - Explicit text colors (slate-700 / zinc-300 for the body, slate-900 /
//    white for headings and key terms) instead of text-foreground: that token
//    is a utility-layer class that beats prose's own body color.
//  - Key terms are a calm semibold in the heading colour — no tint, no glow:
//    the replies bold a lot, and coloured, glowing bold made a page shout.
//  - Inline code loses the Typography plugin's literal backticks.
//  - break-words (not overflow-wrap:anywhere): `anywhere` shrinks min-content
//    and would squash table columns; break-word only breaks an unbreakable
//    string that would otherwise overflow.
//  - min-w-0/max-w-full/w-full so no long token can ever widen the thread.
const PROSE_CLASSES =
  // text-wrap (plain 'wrap'): every line runs to the end before breaking. Safari's
  // text-wrap: pretty / balance re-flows a whole paragraph to even its lines, which on
  // a phone left replies in a narrow, ragged half-width column (3-4 words a line).
  // copilot-prose (app/globals.css): Arabic and Darija blocks get a taller line.
  "copilot-prose prose w-full min-w-0 max-w-full text-wrap break-words text-[1.0625rem] font-[450] leading-[1.72] tracking-[-0.003em] text-slate-800 dark:prose-invert dark:text-zinc-200 sm:text-[1.09375rem] " +
  // Headings introduce a section: one weight, clear air above, a little below.
  "prose-headings:font-semibold prose-headings:tracking-[-0.018em] prose-headings:text-slate-950 dark:prose-headings:text-white " +
  "prose-h1:mb-[0.5em] prose-h1:mt-[1.5em] prose-h1:text-[1.32em] prose-h1:leading-[1.25] " +
  "prose-h2:mb-[0.45em] prose-h2:mt-[1.45em] prose-h2:text-[1.2em] prose-h2:leading-[1.3] " +
  "prose-h3:mb-[0.4em] prose-h3:mt-[1.3em] prose-h3:text-[1.07em] prose-h3:leading-[1.35] " +
  "prose-h4:mb-[0.3em] prose-h4:mt-[1.15em] prose-h4:text-[1em] prose-h4:leading-[1.4] " +
  // Paragraphs and lists breathe on one even rhythm.
  "prose-p:my-[0.8em] " +
  "prose-ul:my-[0.75em] prose-ul:ps-[1.3em] prose-ol:my-[0.75em] prose-ol:ps-[1.5em] prose-li:my-[0.35em] prose-li:ps-[0.3em] " +
  "[&_li>p]:my-[0.2em] [&_li>ol]:my-[0.3em] [&_li>ul]:my-[0.3em] " +
  "marker:text-sky-500 dark:marker:text-sky-400 [&_ol>li]:marker:font-semibold [&_ol>li]:marker:text-sky-600 dark:[&_ol>li]:marker:text-sky-300 " +
  "prose-strong:font-[620] prose-strong:text-slate-950 prose-em:text-inherit dark:prose-strong:text-white " +
  "prose-code:rounded-md prose-code:bg-black/[0.05] prose-code:px-[0.38em] prose-code:py-[0.12em] prose-code:text-[0.86em] prose-code:font-medium prose-code:text-slate-800 prose-code:before:content-none prose-code:after:content-none dark:prose-code:bg-white/[0.08] dark:prose-code:text-zinc-100 " +
  "[&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-[1em] [&_pre_code]:font-normal " +
  "prose-a:font-medium prose-a:text-sky-600 prose-a:decoration-sky-500/40 prose-a:underline-offset-[3px] dark:prose-a:text-sky-400 " +
  "prose-hr:my-[1.6em] prose-hr:border-black/[0.07] dark:prose-hr:border-white/[0.08] " +
  "[&>*:first-child]:mt-0 [&>*:last-child]:mb-0";

interface StreamedMarkdownProps {
  content: string;
  isStreaming?: boolean;
  /**
   * Element renderers layered over the reply's own (the module workspace's
   * citation chips and medical callouts). Keep the object stable: every
   * block re-renders when it changes.
   */
  components?: Options["components"];
  /**
   * Rehype plugins run before the reading-direction and word-fade passes, so
   * they still see each block's plain text. Keep the array stable.
   */
  rehypePlugins?: RehypePlugin[];
  /**
   * Classes added after the reply's own. Only for a variant-scoped tweak
   * (e.g. `max-sm:text-[1rem]`): it is appended, not merged, because
   * tailwind-merge would drop `leading-[1.55]` along with a plain
   * `text-[…]` size.
   */
  className?: string;
  /**
   * Show the reply's topic pictures above it, asked for while it is written
   * (components/assistant/TopicImages.tsx): for a Copilot reply where images
   * belong — not a QCM, flashcards or clinical case quick action.
   */
  topicImages?: boolean;
  /** The student's question this reply answers: one more way to tell its subject (lib/reply-image-topic.ts). */
  topicHint?: string | null;
}

export const StreamedMarkdown = forwardRef<HTMLDivElement, StreamedMarkdownProps>(function StreamedMarkdown(
  { content, isStreaming = false, components, rehypePlugins, className, topicImages = false, topicHint = null },
  ref
) {
  // LaTeX, stray HTML and near-miss Markdown (images too) made readable before
  // anything is parsed (lib/assistant-markdown.ts). A finished reply ends with
  // a line break: its last line is complete, and gets repaired like the rest.
  const cleaned = useMemo(() => cleanAssistantMarkdown(isStreaming ? (content ?? "") : `${content ?? ""}\n`), [content, isStreaming]);
  const blocks = useMemo(() => splitIntoBlocks(cleaned), [cleaned]);
  const direction = useMemo(() => dominantDirection(cleaned) ?? "auto", [cleaned]);
  const renderers = useMemo(() => (components ? { ...MARKDOWN_COMPONENTS, ...components } : MARKDOWN_COMPONENTS), [components]);
  const [settledPlugins, livePlugins] = useMemo(
    () =>
      rehypePlugins?.length
        ? [
            [...rehypePlugins, rehypeFrenchSpacing, rehypeDirection],
            [...rehypePlugins, rehypeFrenchSpacing, rehypeDirection, rehypeWordFade],
          ]
        : [REHYPE_PLUGINS, LIVE_REHYPE_PLUGINS],
    [rehypePlugins]
  );
  // This reply's pictures, kept distinct (lib/medical-figure-registry.ts).
  const figures = useMemo(() => createFigureRegistry(), []);
  return (
    <FigureRegistryContext.Provider value={figures}>
      {/* Above the reply — outside what is copied or saved from it (MessageActions reads `ref`). */}
      {topicImages && <TopicImages markdown={cleaned} question={topicHint} streaming={isStreaming} dir={direction} />}
      <div ref={ref} dir={direction} className={className ? `${PROSE_CLASSES} ${className}` : PROSE_CLASSES}>
        {blocks.map((block, index) => {
          const live = isStreaming && index === blocks.length - 1;
          return (
            <MarkdownBlock
              key={index}
              index={index}
              text={live ? tidyLiveBlock(block) : block}
              live={live}
              rehypePlugins={live ? livePlugins : settledPlugins}
              components={renderers}
            />
          );
        })}
      </div>
      {/* Once the reply is whole, under it — outside what is copied or saved from it: its figures' other verified pictures. */}
      {!isStreaming && <ReplyImageGallery dir={direction} />}
    </FigureRegistryContext.Provider>
  );
});
