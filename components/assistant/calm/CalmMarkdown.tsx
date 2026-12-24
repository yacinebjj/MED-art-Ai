"use client";

import { Component, createContext, forwardRef, memo, useCallback, useContext, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import ReactMarkdown, { type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { tidyLiveBlock } from "@/lib/assistant-markdown";
import { isSchemaCodeBlock } from "@/lib/medart-schema";
import { citationIndexFromHref, type ChatCitation } from "@/lib/chat-citations";
import { splitIntoBlocks } from "@/lib/markdown-blocks";
import { FigureBlockContext, FigureRegistryContext, FigureSubjectContext, createFigureRegistry } from "@/lib/medical-figure-registry";
import { LATEX_FENCE } from "@/lib/reply-formula";
import { figureContext, threadTopics } from "@/lib/reply-image-topic";
import { readTrail, type ReplyLanguage } from "@/lib/reply-language";
import { readQuiz, type QuizAsked } from "@/lib/reply-quiz";
import { isSvgCodeBlock, plainTextWithoutSvg } from "@/lib/svg-blocks";
import { dominantDirection } from "@/lib/text-direction";
import { ReplyImages } from "@/components/assistant/ReplyImages";
import { SchemaFigure } from "@/components/assistant/SchemaFigure";
import { SvgFigure, SvgLiveContext } from "@/components/assistant/SvgFigure";
import { CitationMark, CitationsContext, type CitationReading } from "@/components/assistant/calm/CitationMark";
import { NightFigure } from "@/components/assistant/calm/NightFigure";
import { CALM_READING, orderWords, textOf, type CalloutTone, type HastNode } from "@/components/assistant/calm/reply-plugins";
import { useCalmReply } from "@/components/assistant/calm/reply-context";
import { Callout, CalloutTitle, FormulaCard, QuizChoices, SectionTitle, StudyCell, StudyTable, type QuizState } from "@/components/assistant/calm/StudyBlocks";
import type { ShowRef, WordClock } from "@/components/assistant/calm/word-fades";

/**
 * A reply, as a study page. Written to stay still while it arrives:
 *  - each finished paragraph is its own memoized block: only the last one is
 *    parsed again while words arrive;
 *  - words start one after the other and fade to their end (reply-plugins.ts),
 *    with the same page before and after a paragraph ends, so nothing pops;
 *  - tables arrive row by row in fixed columns, choices line by line;
 *  - what the assistant writes for MedArt (red flags, traps, next steps,
 *    corrections, drawings, formulas) is shown as what it is, never as raw
 *    signs, not even for a moment.
 */
const REMARK_PLUGINS: Options["remarkPlugins"] = [remarkGfm];

type Styled = { style?: CSSProperties; className?: string; dir?: string; node?: unknown };
const attribute = (node: unknown, name: string) => (node as HastNode | undefined)?.properties?.[name];

/** Kept by « Relire en 30 s » (keepInBrief below). */
const KeptContext = createContext(false);

function Paragraph({ children, dir, className }: Styled & { children?: ReactNode }) {
  const kept = useContext(KeptContext);
  return (
    <p dir={dir ?? "auto"} className={className} data-keep={kept ? "" : undefined}>
      {children}
    </p>
  );
}

function sectionTitle(level: 1 | 2 | 3) {
  return function Title({ children, dir, style, node }: Styled & { children?: ReactNode }) {
    return (
      <SectionTitle level={level} dir={dir ?? "auto"} style={style} title={textOf((node ?? { type: "root" }) as HastNode)}>
        {children}
      </SectionTitle>
    );
  };
}

const COMPONENTS: Options["components"] = {
  p: Paragraph,
  h1: sectionTitle(1),
  h2: sectionTitle(2),
  h3: sectionTitle(3),
  ol: ({ children, dir, start }) => (
    <ol dir={dir} start={start} style={start && start !== 1 ? ({ "--calm-start": start } as CSSProperties) : undefined}>
      {children}
    </ol>
  ),
  blockquote: ({ children, dir, style, node }) => (
    <Callout tone={(attribute(node, "dataTone") as CalloutTone | undefined) ?? "note"} dir={dir ?? "auto"} style={style} text={textOf(node as unknown as HastNode).replace(/\s+/g, " ").trim()}>
      {children}
    </Callout>
  ),
  header: ({ children }) => <CalloutTitle>{children}</CalloutTitle>,
  table: ({ children, dir, node }) => (
    <StudyTable widths={String(attribute(node, "dataWidths") ?? "").split(" ").map(Number).filter(Boolean)} cards={Boolean(attribute(node, "dataCards"))} plan={Boolean(attribute(node, "dataPlan"))} dir={dir}>
      {children}
    </StudyTable>
  ),
  tr: ({ children, node }) => <tr ref={attribute(node, "show") as ShowRef | undefined}>{children}</tr>,
  th: ({ children, dir }) => <th dir={dir ?? "auto"}>{children}</th>,
  td: ({ children, dir, node }) => (
    <StudyCell column={Number(attribute(node, "dataCol")) || 0} dir={dir ?? "auto"}>
      {children}
    </StudyCell>
  ),
  pre: ({ node, children, style }) => {
    const code = (node as unknown as HastNode | undefined)?.children?.[0];
    const classes = code?.properties?.className;
    const language = Array.isArray(classes) ? String(classes.find((name) => String(name).startsWith("language-")) ?? "").slice("language-".length) : "";
    const source = code?.tagName === "code" ? (code.children ?? []).map((child) => child.value ?? "").join("") : "";
    if (language === LATEX_FENCE) return <FormulaCard latex={source.trim()} style={style} />;
    // Drawn by the app from the reply's own description, never shown as code (lib/medart-schema.ts, lib/svg-blocks.ts).
    if (isSchemaCodeBlock(language, source)) return <SchemaFigure code={source} />;
    if (isSvgCodeBlock(language, source)) return <SvgFigure code={source} />;
    if (language === "medart-formula")
      return (
        <div dir="ltr" className="calm-formula" style={style}>
          <div className="calm-formula-text">{source.replace(/\n+$/, "")}</div>
        </div>
      );
    return (
      <pre dir="ltr" style={style}>
        {children}
      </pre>
    );
  },
  a: ({ children, href }) => {
    const citation = citationIndexFromHref(href);
    if (citation !== null) return <CitationMark index={citation}>{children}</CitationMark>;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
  img: ({ src, alt, node }) => (
    <NightFigure
      src={typeof src === "string" ? src : undefined}
      alt={alt}
      offset={(node as { position?: { start?: { offset?: number } } } | undefined)?.position?.start?.offset ?? 0}
    />
  ),
};

/** Inside a choice or its correction: the same text, without its own paragraph. */
const INLINE_COMPONENTS: Options["components"] = { ...COMPONENTS, p: ({ children }) => <>{children}</> };

// A half-written construct can make the parser throw: that block falls back to its plain text until its next words.
class BlockBoundary extends Component<{ content: string; children: ReactNode }, { failed: boolean; last: string }> {
  state = { failed: false, last: this.props.content };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  static getDerivedStateFromProps(props: { content: string }, state: { failed: boolean; last: string }) {
    return props.content !== state.last ? { failed: false, last: props.content } : null;
  }
  componentDidCatch(error: unknown) {
    console.error("[assistant] Rendu Markdown échoué sur ce bloc — repli sur texte brut (non bloquant) :", error);
  }
  render() {
    if (this.state.failed) return <p dir="auto">{plainTextWithoutSvg(this.props.content)}</p>;
    return this.props.children;
  }
}

type Direction = "ltr" | "rtl";

const Block = memo(function Block({ index, text, live, base, clock, kept }: { index: number; text: string; live: boolean; base: Direction; clock: WordClock | null; kept: boolean }) {
  // Read again only when its words change: finished, or kept in « Relire en 30 s », it is the same page.
  const page = useMemo(() => {
    const plugins: Options["rehypePlugins"] = clock ? [CALM_READING[base], [orderWords, { clock, block: index }]] : [CALM_READING[base]];
    return (
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={plugins} components={COMPONENTS}>
        {text}
      </ReactMarkdown>
    );
  }, [text, base, clock, index]);
  return (
    <BlockBoundary content={text}>
      <KeptContext.Provider value={kept}>
        <FigureBlockContext.Provider value={index}>
          <SvgLiveContext.Provider value={live}>{page}</SvgLiveContext.Provider>
        </FigureBlockContext.Provider>
      </KeptContext.Provider>
    </BlockBoundary>
  );
});

/**
 * An italic still open is closed now, as closeOpenEmphasis (lib/assistant-markdown.ts)
 * does for bold: its line is in italics from the first word, not built again at the last one.
 */
function closeOpenItalic(block: string): string {
  const line = block.slice(block.lastIndexOf("\n") + 1).replace(/`[^`]*`/g, "");
  const opened = [...line.matchAll(/(?:^|[\s(«"'’>])([*_])(?=[^\s*_])/g)].pop();
  if (!opened) return block;
  const after = line.slice((opened.index ?? 0) + opened[0].length).replace(/\*\*/g, "");
  return after.includes(opened[1]) ? block : block.replace(/\s+$/, "") + opened[1];
}

/** The last block while it arrives: only what can be shown for good. */
function settleLive(block: string): string {
  const lines = block.split("\n");
  // A row appears whole, and a table with its first one: its columns take their room from it (sizeColumns, reply-plugins.ts).
  if (/^\s*\|/.test(lines[lines.length - 1])) lines.pop();
  const isRow = (line: string) => /^\s*\|/.test(line);
  if (lines.filter(isRow).length < 3) while (lines.some(isRow)) lines.splice(lines.findIndex(isRow), 1);
  // A marker waits for its first word, a callout's sign for its title.
  while (lines.length > 0 && /^\s*(?:>\s*)*(?:[-*+]|\d{1,3}[.)]|#{1,6}|(?:🚨|⛔|🛑|💡|⚠|🧠|🎯|✅|💊|💉|🔍|🔎|🔬|🔴|🟡|🟢|🔵)\ufe0f?(?:\s*\*{0,2})?)?\s*$/u.test(lines[lines.length - 1])) lines.pop();
  return closeOpenItalic(tidyLiveBlock(lines.join("\n")));
}

/** « Relire en 30 s » shows titles, first points, tables and traps; a section made only of text keeps its first paragraph. */
function keepInBrief(blocks: string[]): boolean[] {
  const kept = blocks.map(() => false);
  let first = -1;
  let rich = false;
  const close = () => {
    if (first >= 0 && !rich) kept[first] = true;
    first = -1;
    rich = false;
  };
  let inSection = false;
  blocks.forEach((block, index) => {
    if (/^\s{0,3}#{1,4}\s/.test(block)) {
      close();
      inSection = true;
      // Its paragraph can follow in the same block.
      if (/\n/.test(block.trim())) first = index;
    } else if (/^\s*(?:[-*+]\s|\d+[.)]\s|\||>)/m.test(block)) rich = true;
    else if (inSection && first < 0 && !/^\s{0,3}(`{3}|~{3}|!\[)/.test(block)) first = index;
  });
  close();
  return kept;
}

export const countSections = (markdown: string): number => markdown.match(/^\s{0,3}#{1,4}\s+\S/gm)?.length ?? 0;

const ENOUGH_LETTERS = 24;

/** The reply's reading side, decided once: from the question's language, then from the reply's own first words. */
function useReadingSide(body: string, streaming: boolean, language: ReplyLanguage): Direction {
  const locked = useRef<Direction | null>(null);
  const expected: Direction = language === "ar" ? "rtl" : "ltr";
  if (locked.current) return locked.current;
  const opening = body.slice(0, 1200);
  const own = dominantDirection(opening);
  if (!streaming) return own ?? expected;
  if (own && (opening.match(/\p{L}/gu)?.length ?? 0) >= ENOUGH_LETTERS) {
    locked.current = own;
    return own;
  }
  return expected;
}

export const CalmMarkdown = forwardRef<
  HTMLDivElement,
  {
    /** The reply, cleaned, without its next steps. */
    body: string;
    streaming: boolean;
    /** Words are still appearing (a little after the last one arrived). */
    appearing: boolean;
    /** Set for a reply written on this page: a saved one is simply there. */
    clock: WordClock | null;
    language: ReplyLanguage;
    /** Whether the student asked for QCM: theirs, sent to be solved, are never hidden from them. */
    quizAsked: QuizAsked;
    /** Pictures of its subject may follow it. */
    illustrate: boolean;
    /** The conversation's questions up to this one (lib/reply-language.ts, questionTrail): what the reply is about. */
    trail: string;
    /** The Workspace: the passages it quotes, and the course they are checked in. */
    citations: readonly ChatCitation[];
    reading: CitationReading | null;
  }
>(function CalmMarkdown({ body, streaming, appearing, clock, language, quizAsked, illustrate, trail, citations, reading }, ref) {
  const { words } = useCalmReply();
  const blocks = useMemo(() => splitIntoBlocks(body), [body]);
  const base = useReadingSide(body, streaming, language);
  const quiz = useMemo(() => readQuiz(blocks, streaming, quizAsked), [blocks, streaming, quizAsked]);
  const kept = useMemo(() => (streaming ? null : keepInBrief(blocks)), [blocks, streaming]);
  const figures = useMemo(() => createFigureRegistry(), []);
  // « Plus de détail » is still about what was asked before: its figures and its pictures are looked for there.
  const thread = useMemo(() => threadTopics(readTrail(trail)).pop() ?? null, [trail]);
  const subject = useMemo(() => figureContext(thread), [thread]);
  const quoted = useMemo(() => ({ citations, reading }), [citations, reading]);
  const [chosen, setChosen] = useState<Record<number, string>>({});
  const [corrected, setCorrected] = useState(false);
  const choose = useCallback((question: number, letter: string) => setChosen((previous) => ({ ...previous, [question]: letter })), []);
  const quizState = useMemo<QuizState>(() => ({ chosen, choose }), [chosen, choose]);
  const renderInline = useCallback(
    (markdown: string) => (
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={[CALM_READING[base]]} components={markdown.includes("\n") ? COMPONENTS : INLINE_COMPONENTS}>
        {markdown}
      </ReactMarkdown>
    ),
    [base]
  );

  const answered = quiz ? quiz.questions.filter((question) => question.answer !== null && chosen[question.index] !== undefined) : [];
  const lastQuestion = quiz ? quiz.questions[quiz.questions.length - 1].block : -1;

  return (
    <FigureRegistryContext.Provider value={figures}>
      <FigureSubjectContext.Provider value={subject}>
        <CitationsContext.Provider value={quoted}>
          <div ref={ref} dir={base} lang={language} className="calm-prose" data-live={appearing ? "" : undefined}>
            {blocks.map((block, index) => {
              const live = streaming && index === blocks.length - 1;
              // The correction waits under its questions: shown with each answer, or all at once on request.
              // Unseen, it is still there for a note or a PDF, which must not lose it (replyHtml, MessageActions.tsx).
              if (quiz?.hidden.has(index) && !corrected) {
                return streaming ? null : (
                  <div key={`note-${index}`} hidden data-note="">
                    <Block index={index} text={block} live={false} base={base} clock={null} kept={false} />
                  </div>
                );
              }
              const question = quiz?.questions.find((item) => item.block === index);
              const text = question ? question.head : live ? settleLive(block) : block;
              return [
                text ? <Block key={index} index={index} text={text} live={live} base={base} clock={clock} kept={kept?.[index] ?? false} /> : null,
                question ? <QuizChoices key={`q${index}`} question={question} state={quizState} render={renderInline} /> : null,
                question && index === lastQuestion && quiz && quiz.hidden.size > 0 && !streaming ? (
                  <p key="correction" data-ui="" className="calm-quiz-end">
                    {answered.length === quiz.questions.length && <b>{words.score(answered.filter((item) => chosen[item.index] === item.answer).length, quiz.questions.length)}</b>}
                    <button type="button" className="calm-chip" aria-expanded={corrected} onClick={() => setCorrected((value) => !value)}>
                      {corrected ? words.closeCorrection : words.wholeCorrection}
                    </button>
                  </p>
                ) : null,
              ];
            })}
          </div>
        </CitationsContext.Provider>
      </FigureSubjectContext.Provider>
      {/* Its pictures come after the text, in one block, with its last word: nothing is ever pushed down while it is read. */}
      <ReplyImages markdown={illustrate ? body : ""} thread={illustrate ? thread : null} streaming={streaming} settled={!appearing} dir={base} />
    </FigureRegistryContext.Provider>
  );
});
