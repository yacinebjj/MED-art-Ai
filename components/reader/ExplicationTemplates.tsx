"use client";

import type { ReactNode } from "react";
import {
  AlertTriangle,
  BookOpen,
  CircleCheck,
  Clapperboard,
  Compass,
  GraduationCap,
  HeartPulse,
  Hourglass,
  Info,
  KeyRound,
  Layers,
  Lightbulb,
  ListTree,
  Microscope,
  PersonStanding,
  Pill,
  Puzzle,
  Repeat,
  Ruler,
  ScanSearch,
  ShieldAlert,
  Sprout,
  Star,
  Stethoscope,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import type { Components } from "react-markdown";
import { COMPONENTS, mermaidSource, type MarkdownTemplate } from "@/components/reader/MedicalMarkdown";
import { chapterKind, rehypeExplicationBlocks, textOf, type BlockKind, type ChapterKind, type HtmlNode, type NoteTone } from "@/lib/explication-blocks";
import { flowTrees, type FlowNode } from "@/lib/explication-flow";
import { looksEnglish } from "@/lib/medical-callouts";
import { cn } from "@/lib/utils";
import styles from "./explication-templates.module.css";

/**
 * The templates of « Explication ultra-détaillée »: one drawing per kind of
 * explanation — a cascade climbs from the molecule to the patient, a word comes
 * apart in tiles, a treatment runs link by link, a wide table becomes cards on
 * a phone. lib/explication-blocks.ts decides which passage is what; the drawing
 * itself is CSS (explication-templates.module.css): no image, no library, no
 * script while reading, and nothing here is loaded by another page.
 *
 * The lesson's words are only ever placed, never written: what this file adds
 * (icons, a chapter's kind) is drawn by CSS or hidden from the page's text, so
 * a student's highlights stay where they are (lib/reading/text-index.ts).
 */

type Props = { children?: ReactNode };

const BLOCK_ICONS: Partial<Record<BlockKind, LucideIcon>> = {
  word: Puzzle,
  image: Lightbulb,
  chain: Microscope,
  loop: Repeat,
  patient: Stethoscope,
  place: Compass,
  figures: Ruler,
  time: Hourglass,
  reason: ScanSearch,
  drug: Pill,
};

const NOTE_ICONS: Record<NoteTone, LucideIcon> = {
  tip: GraduationCap,
  danger: ShieldAlert,
  caution: AlertTriangle,
  key: KeyRound,
  note: Info,
  closing: CircleCheck,
};

/** A chapter's icon, and the word that says what it is (none when its title does not say it outright). */
const CHAPTERS: Record<ChapterKind, { Icon: LucideIcon; fr?: string; en?: string }> = {
  film: { Icon: Clapperboard },
  plan: { Icon: ListTree },
  recap: { Icon: Star },
  basics: { Icon: Sprout, fr: "Les bases", en: "The basics" },
  anatomy: { Icon: PersonStanding, fr: "Structure", en: "Structure" },
  mechanism: { Icon: Microscope, fr: "Mécanisme", en: "Mechanism" },
  causes: { Icon: Layers, fr: "Causes", en: "Causes" },
  signs: { Icon: HeartPulse, fr: "Signes", en: "Signs" },
  diagnosis: { Icon: ScanSearch, fr: "Diagnostic", en: "Diagnosis" },
  outcome: { Icon: TrendingUp, fr: "Évolution", en: "Outcome" },
  treatment: { Icon: Pill, fr: "Traitement", en: "Treatment" },
  chapter: { Icon: BookOpen },
};

const CHAPTER_RE = /^((?:chapitre|partie|section|chapter|part)\s+[IVXLCDM\d]+)\s*[:.–—-]\s*(.+)$/i;
/** « Pourquoi la pression monte-t-elle ? Les quatre mécanismes »: the question, then what it announces. */
const TWO_PART_TITLE_RE = /^(.{8,90}?[?!…])(\s+)(\S.{6,})$/;
const COLON_TITLE_RE = /^(.{6,64}?)(\s*:\s+)(\S.{6,})$/;

/** The same characters, in the same order, on two lines. */
function splitTitle(title: string): ReactNode {
  const parts = TWO_PART_TITLE_RE.exec(title) ?? COLON_TITLE_RE.exec(title);
  if (!parts) return title;
  return (
    <>
      <span>{parts[1]}</span>
      <Quiet>{parts[2]}</Quiet>
      <span className={styles.chapterSub}>{parts[3]}</span>
    </>
  );
}

/** Text of the lesson that its template shows another way (a number, an arrow, an emoji): in the page and in what is copied, out of sight. */
function Quiet({ children }: Props) {
  return (
    <span aria-hidden="true" className={styles.quiet}>
      {children}
    </span>
  );
}

function Chapter({ node, children, language }: Props & { node?: unknown; language: "fr" | "en" }) {
  const heading = node as HtmlNode;
  const title = textOf(heading);
  const named = chapterKind(title);
  // A title that does not say what the chapter is: its icon and colour come from its passages, without a word.
  const kind = named === "chapter" ? (heading.properties?.dataHint as ChapterKind | undefined) ?? named : named;
  const { Icon } = CHAPTERS[kind];
  const label = CHAPTERS[named][language];
  const numbered = CHAPTER_RE.exec(title);
  const plain = typeof children === "string";
  return (
    <h2 data-toc={title} data-kind={kind} className={cn(styles.chapter, "scroll-mt-28")}>
      <span aria-hidden="true" className={styles.chapterIcon}>
        <Icon />
      </span>
      {numbered ? (
        <span className={styles.chapterText}>
          <span className={styles.eyebrow} data-label={label ? ` · ${label}` : undefined}>
            {numbered[1]}
          </span>
          <span className={styles.chapterTitle}>{splitTitle(numbered[2])}</span>
        </span>
      ) : (
        <span className={styles.chapterText}>
          {label && <span aria-hidden="true" className={styles.eyebrow} data-label={label} />}
          <span className={styles.chapterTitle}>{plain ? splitTitle(children) : children}</span>
        </span>
      )}
    </h2>
  );
}

function Block({ kind, children }: Props & { kind: BlockKind }) {
  return (
    <div data-kind={kind} className={cn("not-prose", styles.block, styles[kind])}>
      {children}
    </div>
  );
}

/** What makes a passage a place to come back to: the reading position holds on elements that carry it (lib/reading/scroll-memory.ts). */
const anchored = (anchor: number | undefined) => (anchor ? "" : undefined);

/** The first lines of a passage or of a box: its icon, its label, what its paragraph says. */
function Opening({ kind, tone, bare, anchor, children }: Props & { kind?: BlockKind; tone?: NoteTone; bare?: number; anchor?: number }) {
  const Icon = (kind && BLOCK_ICONS[kind]) ?? NOTE_ICONS[tone ?? "note"];
  return (
    <div data-bare={bare ? "" : undefined} data-reading-block={anchored(anchor)} className={styles.opening}>
      <span aria-hidden="true" className={styles.icon}>
        <Icon />
      </span>
      {children}
    </div>
  );
}

function Note({ tone, chip, named, children }: Props & { tone: NoteTone; chip: string; named?: number }) {
  return (
    <aside data-tone={tone} className={cn("not-prose", styles.note)}>
      {named ? (
        <Quiet>{chip}</Quiet>
      ) : (
        <Opening tone={tone}>
          <strong className={cn(styles.label, styles.name)}>{chip}</strong>
        </Opening>
      )}
      {children}
    </aside>
  );
}

function List({ steps, rows, start, children }: Props & { steps?: number; rows?: number; start?: number }) {
  const className = cn(styles.list, steps ? styles.steps : styles.lines, rows && styles.rows);
  return steps ? (
    <ol className={className} start={start} style={start ? { counterReset: `step ${start - 1}` } : undefined}>
      {children}
    </ol>
  ) : (
    <ul className={className}>{children}</ul>
  );
}

/**
 * A box of a flowchart, then the boxes its arrows lead to. When a single way
 * out goes on (« oui » stops there, « non » asks the next question), it runs
 * straight down and the others leave at its side: a long algorithm stays as
 * narrow as a phone.
 */
function FlowBox({ box }: { box: FlowNode }) {
  const onward = box.branches.filter(({ node }) => node.branches.length > 0);
  const trunk = box.branches.length > 1 && onward.length === 1 ? onward[0] : null;
  const branches = trunk ? [...box.branches.filter((branch) => branch !== trunk), trunk] : box.branches;
  return (
    <>
      <span className={styles.flowBox} data-question={box.question ? "" : undefined}>
        {box.text}
      </span>
      {branches.length > 0 && (
        <ul data-fork={branches.length > 1 ? "" : undefined}>
          {branches.map(({ label, node }, index) => (
            <li key={index} data-trunk={trunk && index === branches.length - 1 ? (label ? "labelled" : "bare") : undefined}>
              {label && <span className={styles.flowLabel}>{label}</span>}
              <FlowBox box={node} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** A ```mermaid block: a simple tree is drawn right here, with nothing to download; any other diagram stays Mermaid's. */
function Pre(props: Props & { node?: unknown }) {
  const source = mermaidSource(props.node);
  const trees = source === null ? null : flowTrees(source);
  const Plain = COMPONENTS.pre as (props: Props & { node?: unknown }) => ReactNode;
  if (!trees) return <Plain {...props} />;
  return (
    <div data-reading-skip="" className={cn("not-prose", styles.flow)}>
      {trees.map((tree, index) => (
        <div key={index}>
          <FlowBox box={tree} />
        </div>
      ))}
    </div>
  );
}

const div = (className: string) =>
  function Part({ children, cap, anchor }: Props & { cap?: number; anchor?: number }) {
    return (
      <div data-cap={cap ? "" : undefined} data-reading-block={anchored(anchor)} className={className}>
        {children}
      </div>
    );
  };
const span = (className: string) =>
  function Part({ children }: Props) {
    return <span className={className}>{children}</span>;
  };
const bold = (className: string) =>
  function Part({ children }: Props) {
    return <strong className={className}>{children}</strong>;
  };
const paragraph = (className: string) =>
  function Part({ children }: Props) {
    return <p className={className}>{children}</p>;
  };

function templateFor(language: "fr" | "en"): MarkdownTemplate {
  const components = {
    ...COMPONENTS,
    pre: Pre,
    h2: ({ node, children }: Props & { node?: unknown }) => (
      <Chapter node={node} language={language}>
        {children}
      </Chapter>
    ),
    h3: ({ children }: Props) => <h3 className={cn(styles.notion, "scroll-mt-28")}>{children}</h3>,
    h4: ({ children }: Props) => <h4 className={styles.smallNotion}>{children}</h4>,
    p: ({ children, cap }: Props & { cap?: number }) => (
      <p data-cap={cap ? "" : undefined} className={styles.p}>
        {children}
      </p>
    ),
    strong: bold(styles.strong),
    ul: ({ children }: Props) => <ul className={styles.bullets}>{children}</ul>,
    ol: ({ children, start }: Props & { start?: number }) => (
      <ol start={start} className={styles.numbers}>
        {children}
      </ol>
    ),
    table: ({ children, columns }: Props & { columns?: number }) => (
      <div data-wide={(columns ?? 0) > 2 ? "" : undefined} className={styles.tableFrame}>
        <table role="table">{children}</table>
      </div>
    ),
    thead: ({ children }: Props) => <thead role="rowgroup">{children}</thead>,
    tbody: ({ children }: Props) => <tbody role="rowgroup">{children}</tbody>,
    tr: ({ children }: Props) => <tr role="row">{children}</tr>,
    th: ({ children }: Props) => <th role="columnheader">{children}</th>,
    td: ({ children, "data-label": label, "data-short": short }: Props & { "data-label"?: string; "data-short"?: string }) => (
      <td role="cell" data-label={label} data-short={short}>
        {children}
      </td>
    ),
    "lesson-quiet": Quiet,
    "lesson-block": Block,
    "lesson-opening": Opening,
    "lesson-label": div(styles.label),
    "lesson-name": bold(styles.name),
    "lesson-text": div(styles.text),
    "lesson-tiles": div(styles.tiles),
    "lesson-tile": span(styles.tile),
    "lesson-meaning": span(styles.meaning),
    "lesson-result": div(styles.result),
    "lesson-list": List,
    "lesson-item": ({ level, children }: Props & { level?: number }) => (
      <li data-level={level} className={styles.item}>
        {children}
      </li>
    ),
    "lesson-zoom": ({ level, children }: Props & { level?: number }) => (
      <span data-level={level} className={styles.zoom}>
        {children}
      </span>
    ),
    "lesson-term": ({ inline, children }: Props & { inline?: number }) => (
      <strong data-inline={inline ? "" : undefined} className={styles.term}>
        {children}
      </strong>
    ),
    "lesson-gloss": span(styles.gloss),
    "lesson-step": span(styles.reference),
    "lesson-body": div(styles.body),
    "lesson-hops": div(styles.hops),
    "lesson-hop": span(styles.hop),
    "lesson-ask": paragraph(styles.ask),
    "lesson-lead": paragraph(styles.lead),
    "lesson-title": ({ number, children }: Props & { number?: string }) => (
      <p data-number={number} className={styles.title}>
        {children}
      </p>
    ),
    "lesson-star": paragraph(styles.star),
    "lesson-note": Note,
    "lesson-closing": div(styles.closing),
    "lesson-arabic": ({ children }: Props) => (
      <div lang="ar" dir="rtl" data-reading-block="" className={styles.arabic}>
        {children}
      </div>
    ),
  };
  // Cast: the `lesson-*` names are ours (lib/explication-blocks.ts), not HTML tags react-markdown knows.
  return { components: components as unknown as Components, rehypePlugins: [rehypeExplicationBlocks] };
}

const TEMPLATES = { fr: templateFor("fr"), en: templateFor("en") };

/** The templates of a lesson, in its own language. */
export function explicationTemplate(markdown: string): MarkdownTemplate {
  return TEMPLATES[looksEnglish(markdown.slice(0, 4_000)) ? "en" : "fr"];
}
