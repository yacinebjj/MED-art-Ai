import type { Rect } from "./page";
import { LETTER } from "./handwriting";
import { layEvenly, layText, widestWord, type LayOpts, type TextLay, type Type } from "./rich";
import { cropFrame, MarginLabels, pathsBox, spotTokens, TraceLabels, worldBox, type Badge, type Box, type LabelRect, type Measure, type SketchLabelPlan, type Spot, type TextPlan } from "./figures";
import { cascade, cycle, tree, type Diagram, type DiagramItem } from "./diagrams";
import type { BoardPicture } from "./pictures";
import { SKETCH_H, SKETCH_W, type SketchFrame } from "@/lib/ai/tableau/sketch";
import { PLATES } from "@/lib/ai/tableau/plates";
import { TRACES } from "@/lib/ai/tableau/traces";
import type { TableauAnswer, TableauBeat, TableauColor, TableauGraph, TableauOp, TableauPlateName, TableauSketchLabel, TableauTraceKind } from "@/lib/ai/tableau/types";

/**
 * Where everything goes on the page. Beat after beat, each op takes its place
 * under what is already written: the page only grows downwards, nothing is
 * ever wiped, squeezed or cut, and the AI never sends a coordinate.
 *
 *  - A phone, a tablet: one column.
 *  - A computer: the lesson in the main column, and beside it a rail for the
 *    pictures and the side cards (traps, red flags, mnemonics). A large plate
 *    or a wide table takes the whole width.
 *  - Arabic: the same, mirrored.
 *
 * Cours au Tableau Live chapters (their lines, their two-column table, their
 * boards and steps) are written the same way, on the same page.
 */

/** A text and where it goes: `x` is the edge the writing starts from, unless `align` says otherwise. */
export interface TextAt {
  lay: TextLay;
  x: number;
  y: number;
  align?: "start" | "middle" | "end";
  color: TableauColor;
  accent?: TableauColor;
}

export type Seg = [number, number, number, number];

export interface TraceAxes {
  x: Seg;
  y: Seg;
  marks: Seg[];
  texts: TextPlan[];
}

export interface GraphGeom {
  ox: number;
  oy: number;
  xLen: number;
  yLen: number;
  x: TextAt;
  y: TextAt;
  /** One line per curve: its colour, its name. */
  legend: { line: Seg; text: TextAt; color: TableauColor }[];
}

export type CardTone = "exam" | "alert" | "mnemo" | "rule";
type SketchOp = Extract<TableauOp, { op: "sketch" }>;
export type MarkOp = Extract<TableauOp, { op: "underline" | "circle" | "highlight" | "box" | "arrow" }>;

type Block =
  | { kind: "title"; title: TextAt; subtitle: TextAt | null }
  | { kind: "section"; text: TextAt }
  | { kind: "text"; id: string | null; text: TextAt; dot: { x: number; y: number; r: number } | null; badge: Badge | null; frame: Rect | null; tone: "sky" | null }
  | { kind: "grid"; box: Rect; head: TextAt[]; headBottom: number; cols: number[]; rows: { bottom: number; cells: TextAt[] }[] }
  | { kind: "stack"; items: { bar: Seg; color: TableauColor; texts: TextAt[] }[] }
  | { kind: "card"; id: string | null; box: Rect; tone: CardTone; icon: { x: number; y: number; s: number }; head: TextAt; texts: TextAt[] }
  | { kind: "question"; box: Rect; head: TextAt; text: TextAt; hint: { x: number; y: number; end: boolean; text: string }; plain: string }
  | { kind: "picture"; pic: BoardPicture; box: Rect; credit: Rect; caption: TextAt | null; legends: { on: Badge; badge: Badge; text: TextAt }[]; spots: Spot[] }
  | { kind: "diagram"; items: DiagramItem[]; spots: Spot[] }
  | { kind: "graph"; graph: TableauGraph; geom: GraphGeom }
  | { kind: "trace"; d: string; color: TableauColor; title: TextAt | null; axes: TraceAxes | null; refs: Seg[]; spots: Spot[] }
  | { kind: "sketch"; frame: SketchFrame; strokes: SketchOp["strokes"]; title: TextAt | null; labels: SketchLabelPlan[]; spots: Spot[] }
  | { kind: "pin"; label: SketchLabelPlan; spots: Spot[] }
  | { kind: "balance"; cx: number; cy: number; half: number; hang: number; panW: number; labels: { text: TextAt; under: TextAt | null }[] }
  | { kind: "tilt"; angle: number; dur: number }
  | { kind: "columns"; id: [string, string]; heads: [TextAt, TextAt]; rule: Seg; divider: Seg }
  | { kind: "row"; id: string; text: TextAt; divider: Seg | null }
  | { kind: "rule"; line: Seg }
  | { kind: "conclusion"; id: string; text: TextAt; loop: { x: number; y: number } | null }
  | { kind: "mark"; op: MarkOp }
  | { kind: "answer"; box: Rect; head: TextAt; lines: TextAt[]; graph: { graph: TableauGraph; geom: GraphGeom } | null };

/** One thing to draw: the pane it belongs to, the seconds a hand would take, and where it ends. */
export type Placed = Block & { pane: number; cost: number; foot: number };

/** The board's own words, in the language the lesson is taught in. */
export interface FlowLabels {
  rule: string;
  question: string;
  answer: string;
  exam: string;
  alert: string;
  mnemo: string;
  /** What follows a name and precedes its value: « Rôle : », « Role: ». */
  colon: string;
}

interface Sizes {
  title: number;
  sub: number;
  section: number;
  head: number;
  body: number;
  note: number;
  formula: number;
  cell: number;
  fig: number;
  label: number;
}

const NARROW: Sizes = { title: 64, sub: 35, section: 52, head: 45, body: 37, note: 33, formula: 43, cell: 32, fig: 32, label: 29 };
const WIDE: Sizes = { title: 76, sub: 38, section: 54, head: 43, body: 33.5, note: 30, formula: 44, cell: 30, fig: 29, label: 26 };

/** The ink of each section in turn: its heading, its key terms, its bullets. */
const INKS: readonly TableauColor[] = ["blue", "green", "purple", "orange", "cyan", "pink", "indigo"];
/** One colour per column of a table. */
const COLUMN_INKS: readonly TableauColor[] = ["blue", "red", "green", "purple"];
const LEGEND_INKS: readonly TableauColor[] = ["red", "blue", "green", "orange", "purple", "cyan", "pink", "indigo"];
/** Structures named on a plate: a few more on a computer; those the voice names always come first. */
const LEGENDS_MAX = { wide: 8, narrow: 6 } as const;

const BADGE_TEXT = /^\s*[1-9]\s*$/;
const BADGE_R = 0.62;
const SKETCH_LABEL_MAXW = 260;

export interface FlowPage {
  W: number;
  wide: boolean;
  /** Height of the visible part of the page, in units: a plate never outgrows it. */
  view: number;
}

/** Where a block goes: beside the text (`rail`), or under it. */
interface Place {
  x: number;
  w: number;
  top: number;
  rail: boolean;
}

type DrawingPlan = { pane: number } & (
  | { kind: "plate"; name: TableauPlateName; frame: SketchFrame; labels: MarginLabels }
  | { kind: "trace"; trace: TableauTraceKind; frame: SketchFrame; labels: TraceLabels }
);

const plateBoxes = new Map<TableauPlateName, Box>();
function plateBox(name: TableauPlateName): Box {
  let box = plateBoxes.get(name);
  if (!box) {
    box = pathsBox(PLATES[name].strokes) ?? { x0: 56, y0: 6, x1: 144, y1: 94 };
    plateBoxes.set(name, box);
  }
  return box;
}

const r1 = (n: number): string => String(Math.round(n * 10) / 10);

/** Where the laser points when a label's words are said: the point it names, else the label itself. */
function labelSpot(text: string, plan: SketchLabelPlan): Spot | null {
  if (plan.badge) return null;
  const tokens = spotTokens(text);
  if (!tokens.length) return null;
  if (plan.leader) return { tokens, x: plan.leader[2], y: plan.leader[3] };
  return { tokens, x: plan.text.x, y: plan.text.y - 0.33 * plan.text.size };
}

/** Spots for a drawing or a point: each of its names (of two letters or more), once. */
function wordSpots(words: string[], x: number, y: number, max = 4): Spot[] {
  const seen = new Set<string>();
  const out: Spot[] = [];
  for (const word of words) {
    const tokens = spotTokens(word);
    const key = tokens.join(" ");
    if (key.length < 2 || seen.has(key)) continue;
    seen.add(key);
    out.push({ tokens, x, y });
    if (out.length >= max) break;
  }
  return out;
}

const plainOf = (src: string): string => src.replace(/\*\*|==/g, "").replace(/[_^]\{([^}]*)\}/g, "$1");
const writing = (...lays: (TextLay | null | undefined)[]): number => lays.reduce((sum, lay) => sum + (lay ? lay.n * LETTER : 0), 0);

export class Flow {
  /** The lowest point written in the main column. */
  private y = 0;
  /** The lowest point of the rail. */
  private railY = 0;
  /** The top of the current heading: nothing of its section stands above it. */
  private head = 0;
  private pane = -1;
  private sections = 0;
  private numbers = 0;
  private last: string = "start";
  private table: { x: [number, number]; w: number; mid: number; y: [number, number]; ruled: number } | null = null;
  private drawings = new Map<string, DrawingPlan>();
  private balance: { pane: number } | null = null;
  /** The bottom of the last block placed, in the column or in the rail. */
  private foot = 0;
  readonly panes: { y0: number; bottom: number }[] = [];

  private readonly size: Sizes;
  private readonly left: number;
  private readonly right: number;
  /** The main column, and the rail beside it on a computer. */
  private readonly main: { x: number; w: number };
  private readonly rail: { x: number; w: number } | null;
  private readonly measure: Measure;

  constructor(
    private readonly page: FlowPage,
    private readonly type: Type,
    private readonly labels: FlowLabels,
    /** Taught in Arabic: the page starts from the right. */
    private readonly rtl: boolean,
    /** A lesson with pictures and side cards uses the rail; a chapter's drawings want the whole column. */
    rail: boolean
  ) {
    const { W, wide } = page;
    this.size = wide ? WIDE : NARROW;
    this.left = wide ? 36 : 8;
    this.right = W - this.left;
    const room = this.right - this.left;
    if (wide && rail) {
      const gap = 52;
      const railW = Math.round(room * 0.355);
      const mainW = room - railW - gap;
      this.main = { x: rtl ? this.right - mainW : this.left, w: mainW };
      this.rail = { x: rtl ? this.left : this.right - railW, w: railW };
    } else {
      const w = Math.min(room, 1080);
      this.main = { x: this.left + (room - w) / 2, w };
      this.rail = null;
    }
    this.measure = (src, size, maxW) => {
      const lay = layText(type, src, size);
      return maxW && lay.w > maxW ? { w: maxW, s: (size * maxW * 0.98) / lay.w } : { w: lay.w, s: size };
    };
  }

  /** Lowest point of everything placed so far. */
  get bottom(): number {
    return Math.max(this.y, this.railY);
  }

  // ───────────── places ─────────────

  private openPane(y0: number): void {
    this.panes.push({ y0, bottom: y0 });
    this.pane = this.panes.length - 1;
  }

  private out(block: Block, cost: number, pane = this.pane): Placed {
    const p = this.panes[pane];
    if (p) p.bottom = Math.max(p.bottom, this.bottom + 24);
    return Object.assign({ pane, cost, foot: this.foot }, block);
  }

  /** The whole width: under the main column and the rail alike. */
  private clear(): void {
    this.y = this.bottom;
    this.railY = this.y;
    this.table = null;
  }

  private lay(src: string, size: number, maxW = Infinity, o?: LayOpts): TextLay {
    return layText(this.type, src, size, maxW, o);
  }

  /** `lay` in the column (x, w), its first line at `top`, from the side its language starts from. */
  private at(lay: TextLay, x: number, w: number, top: number, color: TableauColor, accent?: TableauColor, rtl = this.rtl): TextAt {
    const y = top + lay.asc;
    if (lay.rtl) return { lay, x: x + w, y, color, accent };
    return rtl ? { lay, x: x + w, y, align: "end", color, accent } : { lay, x, y, color, accent };
  }

  private get ink(): TableauColor {
    return INKS[Math.max(0, this.sections - 1) % INKS.length];
  }

  /** Air before a block: more around cards and drawings, less between the lines of a list. */
  private gap(kind: string): number {
    const { body } = this.size;
    if (this.last === "start") return 0;
    if (this.last === "section") return body * 0.5;
    const list = (k: string) => k === "bullet" || k === "num" || k === "note";
    const words = this.last === "p" || this.last === "head";
    if (list(kind)) return body * (list(this.last) ? 0.34 : words ? 0.46 : 0.78);
    if (kind === "p" && (words || list(this.last))) return body * 0.6;
    return body * 0.95;
  }

  /**
   * Where a side card or a picture goes: in the rail while it keeps up with the text, beside the words it goes with (as
   * high as the screen shows them, never above their heading), else in the column. `height`: its own, at a given width.
   * A card with nothing left to stand beside goes under the text rather than leave a hole next to it.
   */
  private side(kind: "card" | "picture", height: (w: number) => number): Place {
    const { rail, main, page } = this;
    if (rail) {
      const h = height(rail.w);
      const free = this.railY > 0 ? this.railY + 38 : 0;
      const top = Math.max(free, this.head, this.y - Math.max(h, page.view * 0.55));
      const late = kind === "card" ? free > Math.max(this.head, this.y - h * 0.35) : this.railY > this.y + Math.min(260, page.view * 0.34);
      if (!late) return { x: rail.x, w: rail.w, top, rail: true };
    }
    return { x: main.x, w: main.w, top: this.y + this.gap("card"), rail: false };
  }

  private took(rail: boolean, bottom: number, kind: string): void {
    this.foot = bottom;
    if (rail) this.railY = bottom;
    else {
      this.y = bottom;
      this.last = kind;
      if (this.table) this.table.y = [bottom, bottom];
    }
  }

  /** The same for a block as wide as the board: the rail goes on under it too. */
  private tookAll(bottom: number, kind: string): void {
    this.took(false, bottom, kind);
    this.railY = bottom;
  }

  // ───────────── the lesson ─────────────

  title(title: string, subtitle: string): Placed {
    this.openPane(0);
    const { size } = this;
    const w = this.right - this.left;
    const lay = layEvenly(this.type, title, size.title, w - 40, { bold: true, line: 1.02 });
    const cx = (this.left + this.right) / 2;
    const top = 14;
    const sub = subtitle.trim() ? this.lay(subtitle, size.sub, w - 60, { line: 1.15 }) : null;
    const subTop = top + lay.h + 20;
    this.y = sub ? subTop + sub.h : top + lay.h + 8;
    this.railY = this.y;
    this.head = this.y;
    this.foot = this.y;
    this.last = "title";
    return this.out(
      {
        kind: "title",
        title: { lay, x: cx, y: top + lay.asc, align: "middle", color: "slate" },
        subtitle: sub ? { lay: sub, x: cx, y: subTop + sub.asc, align: "middle", color: "blue" } : null,
      },
      writing(lay, sub) + 0.8
    );
  }

  private section(text: string): Placed {
    // The picture that opens the lesson stands beside its first section. Later, a heading only waits for one that goes far below its own text.
    if (!this.rail || (this.sections > 0 && this.railY > this.y + 420)) this.clear();
    this.sections += 1;
    this.numbers = 0;
    this.table = null;
    const top = this.y + (this.last === "start" ? 6 : this.page.wide ? 74 : 62);
    this.openPane(top - 30);
    const { x, w } = this.main;
    const lay = layEvenly(this.type, text, this.size.section, w - 24, { bold: true, line: 1.06 });
    this.y = top + lay.h + 6;
    this.head = top;
    this.foot = this.y;
    this.last = "section";
    const at = this.at(lay, x + (this.rtl ? 0 : 6), w - 6, top, this.ink);
    return this.out({ kind: "section", text: at }, writing(lay) + 0.9);
  }

  private text(op: Extract<TableauOp, { op: "text" }>): Placed {
    const { size, main } = this;
    if (op.kind === "formula") return this.formula(op.id, op.text, this.ink);
    this.numbers = op.kind === "num" ? this.numbers + 1 : op.kind === "note" ? this.numbers : 0;
    const top = this.y + this.gap(op.kind);
    const font = op.kind === "note" ? size.note : size.body;
    const indent = op.kind === "bullet" ? font * 0.86 : op.kind === "num" ? font * 1.34 : op.kind === "note" ? font * 0.5 : 0;
    const lay = this.lay(op.text, font, main.w - indent);
    const at = this.at(lay, main.x + (this.rtl ? 0 : indent), main.w - indent, top, op.kind === "note" ? "indigo" : "slate", this.ink);
    this.took(false, top + lay.h, op.kind);
    const mid = at.y - lay.size * 0.27;
    const edge = this.rtl ? main.x + main.w : main.x;
    const inward = this.rtl ? -1 : 1;
    const dot = op.kind === "bullet" ? { x: edge + inward * font * 0.34, y: mid, r: font * 0.12 } : null;
    const badge: Badge | null = op.kind === "num" ? { n: this.numbers, cx: edge + inward * font * 0.52, cy: mid - font * 0.04, r: font * 0.44, color: this.ink } : null;
    return this.out({ kind: "text", id: op.id, text: at, dot, badge, frame: null, tone: null }, writing(lay) + (badge ? 0.3 : 0.05));
  }

  /** A formula, large, in the middle of its column on a soft tint. */
  private formula(id: string | null, src: string, color: TableauColor): Placed {
    const { main, size } = this;
    const top = this.y + this.gap("formula");
    const pad = { x: 26, y: 14 };
    const lay = layEvenly(this.type, src, size.formula, main.w - 2 * pad.x - 8, { bold: true, line: 1.2 });
    const cx = main.x + main.w / 2;
    const frame = { x: cx - lay.w / 2 - pad.x, y: top, w: lay.w + 2 * pad.x, h: lay.h + 2 * pad.y };
    this.numbers = 0;
    this.took(false, top + frame.h, "formula");
    return this.out({ kind: "text", id, text: { lay, x: cx, y: top + pad.y + lay.asc, align: "middle", color, accent: color }, dot: null, badge: null, frame, tone: null }, writing(lay) + 0.7);
  }

  // ───────────── tables ─────────────

  private grid(op: Extract<TableauOp, { op: "grid" }>): Placed {
    const { size } = this;
    const n = op.headers.length;
    const pad = this.page.wide ? 18 : 12;
    const wide = Math.max(...op.headers.map((h, c) => Math.max(this.lay(h, size.cell, Infinity, { bold: true }).w, ...op.rows.map((row) => this.lay(row[c] ?? "", size.cell).w))));
    const least = op.headers.map((h, c) => 2 * pad + Math.max(widestWord(this.type, h, size.cell, true), ...op.rows.map((row) => widestWord(this.type, row[c] ?? "", size.cell))));
    const need = least.reduce((a, b) => a + b, 0);
    // Too many columns for a phone: each row becomes its own small paragraph.
    if (!this.page.wide && (need > this.main.w || (n >= 3 && wide > this.main.w * 0.62))) return this.stack(op);
    // A computer: the whole width when the main column would squeeze the cells.
    let { x, w } = this.main;
    const whole = this.rail !== null && (n >= 4 || (n === 3 && wide > 420));
    if (whole) {
      this.clear();
      x = this.left;
      w = this.right - this.left;
    }
    const natural = op.headers.map((h, c) => 2 * pad + Math.max(this.lay(h, size.cell, Infinity, { bold: true }).w, ...op.rows.map((row) => this.lay(row[c] ?? "", size.cell).w)));
    const widths = share(least, natural, w);
    const total = widths.reduce((a, b) => a + b, 0);
    const x0 = this.rtl ? x + w - total : x;
    // Columns from the side the language starts from.
    const cols: number[] = [];
    const starts: number[] = [];
    let run = 0;
    for (const cw of widths) {
      starts.push(this.rtl ? x0 + total - run - cw : x0 + run);
      run += cw;
      cols.push(this.rtl ? x0 + total - run : x0 + run);
    }
    cols.pop();
    const top = this.y + this.gap("grid");
    const cell = (src: string, c: number, y: number, bold: boolean, color: TableauColor): TextAt => {
      const lay = this.lay(src, size.cell, widths[c] - 2 * pad, { bold, line: 1.18 });
      return this.at(lay, starts[c] + pad, widths[c] - 2 * pad, y, color, COLUMN_INKS[c % COLUMN_INKS.length]);
    };
    const head = op.headers.map((h, c) => cell(h, c, top + pad, true, COLUMN_INKS[c % COLUMN_INKS.length]));
    const headBottom = top + 2 * pad + Math.max(0, ...head.map((t) => t.lay.h));
    let y = headBottom;
    const rows = op.rows.map((row) => {
      const cells = op.headers.map((_, c) => cell(row[c] ?? "", c, y + pad * 0.8, c === 0 && n > 2, "slate"));
      y += pad * 1.7 + Math.max(0, ...cells.map((t) => t.lay.h));
      return { bottom: y, cells: cells.filter((t) => t.lay.lines.length > 0) };
    });
    this.numbers = 0;
    if (whole) this.tookAll(y, "grid");
    else this.took(false, y, "grid");
    const cost = writing(...head.map((t) => t.lay), ...rows.flatMap((r) => r.cells.map((t) => t.lay))) * 0.8 + 0.3 * (n + rows.length);
    return this.out({ kind: "grid", box: { x: x0, y: top, w: total, h: y - top }, head, headBottom, cols, rows }, cost);
  }

  /** A comparison on a phone: a small paragraph per row, each value after the name of its column. */
  private stack(op: Extract<TableauOp, { op: "grid" }>): Placed {
    const { main, size } = this;
    let y = this.y + this.gap("grid");
    const indent = 24;
    const x = main.x + (this.rtl ? 0 : indent);
    const w = main.w - indent;
    const items = op.rows.map((row, i) => {
      const color = COLUMN_INKS[i % COLUMN_INKS.length];
      const top = y;
      const texts: TextAt[] = [];
      const head = this.lay(plainOf(row[0] || op.headers[0]), size.body, w, { bold: true, line: 1.14 });
      texts.push(this.at(head, x, w, y, color));
      y += head.h + 6;
      for (let c = 1; c < op.headers.length; c++) {
        const value = row[c];
        if (!value) continue;
        const name = plainOf(op.headers[c]).trim();
        const lay = this.lay(name ? `**${name}${this.labels.colon}** ${value.replace(/\*\*/g, "")}` : value, size.note, w, { line: 1.2 });
        texts.push(this.at(lay, x, w, y, "slate", color));
        y += lay.h + 7;
      }
      const edge = this.rtl ? main.x + main.w - 6 : main.x + 6;
      const bar: Seg = [edge, top + 2, edge, y - 5];
      y += 20;
      return { bar, color, texts };
    });
    this.numbers = 0;
    this.took(false, y - 20, "grid");
    return this.out({ kind: "stack", items }, items.reduce((sum, it) => sum + writing(...it.texts.map((t) => t.lay)) + 0.2, 0));
  }

  // ───────────── cards ─────────────

  private card(tone: CardTone, id: string | null, texts: { src: string; size: number; bold?: boolean; color?: TableauColor }[]): Placed {
    const { size } = this;
    const color: TableauColor = tone === "exam" ? "orange" : tone === "alert" ? "red" : tone === "mnemo" ? "purple" : "amber";
    const pad = this.page.wide ? { x: 26, y: 20 } : { x: 22, y: 18 };
    const icon = size.note * 1.12;
    const name = tone === "rule" ? this.labels.rule : tone === "mnemo" ? this.labels.mnemo : tone === "alert" ? this.labels.alert : this.labels.exam;
    const build = ({ x, w, top }: Pick<Place, "x" | "w" | "top">) => {
      const inner = w - 2 * pad.x;
      const label = this.lay(name, size.note, inner - icon - 10, { bold: true });
      const headTop = top + pad.y;
      const head = this.at(label, x + pad.x + (this.rtl ? 0 : icon + 10), inner - icon - 10, headTop, color);
      let y = headTop + Math.max(label.h, icon * 0.95) + 9;
      const placed = texts
        .filter((t) => t.src.trim())
        .map((t) => {
          const lay = this.lay(t.src, t.size, inner, { bold: t.bold, line: t.bold ? 1.14 : 1.24 });
          const at = this.at(lay, x + pad.x, inner, y, t.color ?? "slate", color);
          y += lay.h + 9;
          return at;
        });
      return { label, head, placed, bottom: y - 9 + pad.y };
    };
    let place: Place;
    if (tone === "rule") {
      this.clear();
      const room = this.right - this.left;
      const w = Math.min(room, 1120);
      place = { x: this.left + (room - w) / 2, w, top: this.y + this.gap("card") + 8, rail: false };
    } else place = this.side("card", (w) => build({ x: 0, w, top: 0 }).bottom);
    const { x, w, top } = place;
    const { label, head, placed, bottom } = build(place);
    this.numbers = 0;
    if (tone === "rule") this.tookAll(bottom, "card");
    else this.took(place.rail, bottom, "card");
    const iconX = this.rtl ? x + w - pad.x - icon : x + pad.x;
    return this.out(
      { kind: "card", id, box: { x, y: top, w, h: bottom - top }, tone, icon: { x: iconX, y: head.y, s: icon }, head, texts: placed },
      writing(label, ...placed.map((t) => t.lay)) + 1.1
    );
  }

  private question(src: string): Placed {
    this.clear();
    const { size } = this;
    const room = this.right - this.left;
    const w = Math.min(room, 1120);
    const x = this.left + (room - w) / 2;
    const pad = this.page.wide ? { x: 30, y: 22 } : { x: 22, y: 18 };
    const top = this.y + this.gap("card") + 8;
    const inner = w - 2 * pad.x;
    const label = this.lay(this.labels.question, size.note, inner, { bold: true });
    const head = this.at(label, x + pad.x, inner, top + pad.y, "blue");
    const lay = this.lay(src, size.body * 1.04, inner);
    const textTop = top + pad.y + label.h + 9;
    const text = this.at(lay, x + pad.x, inner, textTop, "slate", "blue");
    const hintY = textTop + lay.h + (this.page.wide ? 34 : 38);
    const bottom = hintY + pad.y - 6;
    this.tookAll(bottom, "card");
    return this.out(
      { kind: "question", box: { x, y: top, w, h: bottom - top }, head, text, hint: { x: this.rtl ? x + pad.x : x + w - pad.x, y: hintY, end: !this.rtl, text: this.labels.answer }, plain: plainOf(src) },
      writing(label, lay) + 1.2
    );
  }

  // ───────────── pictures ─────────────

  /**
   * A real picture, at its exact proportions: its frame is there before the file, nothing moves when it appears.
   * `said`: what is being explained, so the structures it names come first in the legend.
   */
  picture(pic: BoardPicture, said: string): Placed {
    if (this.pane < 0) this.openPane(0);
    const { size, page } = this;
    const ratio = Math.min(3.2, Math.max(0.55, pic.w / Math.max(1, pic.h)));
    const maxH = Math.min(page.wide ? 760 : 660, Math.max(380, page.view * (page.wide ? 0.84 : 0.7)));
    // A plate of the Atlas is the lesson's large drawing: the whole width of the board when it lies down.
    const whole = this.rail !== null && pic.pins.length > 0 && ratio >= 1.3;
    const build = (place: Pick<Place, "x" | "w" | "top">) => {
      // A photograph under the text of a computer's board: large, never out of proportion with it.
      const h = Math.min(maxH, (whole || !page.wide ? place.w : Math.min(place.w, 640)) / ratio);
      const w = h * ratio;
      const x = place.x + (place.w - w) / 2;
      const box = { x, y: place.top, w, h };
      // The credit: a line of small type right under the picture (its height is in pixels, a phone's unit is smaller).
      const credit = { x, y: box.y + h + 4, w, h: pic.credit ? (page.wide ? 20 : 27) : 0 };
      const y = credit.y + credit.h + 6;
      const cw = Math.max(w, Math.min(place.w, 420));
      const caption = pic.title ? layEvenly(this.type, pic.title, size.note, cw, { bold: true, line: 1.12 }) : null;
      const captionAt: TextAt | null = caption ? { lay: caption, x: x + w / 2, y: y + caption.asc, align: "middle", color: this.ink } : null;
      return { box, credit, caption, captionAt, ...this.legends(pic, said, box, place, caption ? y + caption.h + 8 : y) };
    };
    let place: Place;
    if (whole) {
      this.clear();
      place = { x: this.left, w: this.right - this.left, top: this.y + this.gap("picture"), rail: false };
    } else place = this.side("picture", (w) => build({ x: 0, w, top: 0 }).bottom);
    const { box, credit, caption, captionAt, legends, bottom } = build(place);
    this.numbers = 0;
    if (whole) this.tookAll(bottom, "picture");
    else this.took(place.rail, bottom, "picture");
    const spots = pic.pins.flatMap((pin): Spot[] => wordSpots([pin.t], box.x + pin.x * box.w, box.y + pin.y * box.h, 1));
    return this.out({ kind: "picture", pic, box, credit, caption: captionAt, legends, spots }, writing(caption, ...legends.map((l) => l.text.lay)) + 0.9 + legends.length * 0.25);
  }

  /** Numbered discs on the structures of a plate, their names under it: readable on a phone, in any language of the page. */
  private legends(pic: BoardPicture, said: string, box: Rect, place: { x: number; w: number }, top: number): { legends: { on: Badge; badge: Badge; text: TextAt }[]; bottom: number } {
    if (!pic.pins.length) return { legends: [], bottom: top };
    const { size, page } = this;
    const heard = new Set(spotWords(said));
    const ranked = pic.pins.map((pin, i) => ({ pin, i, said: spotWords(pin.t).some((word) => word.length > 3 && heard.has(word)) }));
    const named = ranked.filter((r) => r.said).slice(0, LEGENDS_MAX.wide);
    const kept = [...named, ...ranked.filter((r) => !r.said).slice(0, Math.max(0, (page.wide ? LEGENDS_MAX.wide : LEGENDS_MAX.narrow) - named.length))].sort((a, b) => a.i - b.i);
    const font = size.note;
    const r = font * 0.46;
    const cols = page.wide ? (place.w > 900 ? 4 : place.w > 560 ? 2 : 1) : kept.every(({ pin }) => pin.t.length <= 20) ? 2 : 1;
    const colW = place.w / cols;
    const indent = r * 2 + 12;
    const heights: number[] = [];
    const lays = kept.map(({ pin }) => this.lay(pin.t, font, colW - indent - 14, { line: 1.08 }));
    lays.forEach((lay, i) => {
      const row = Math.floor(i / cols);
      heights[row] = Math.max(heights[row] ?? 0, lay.h);
    });
    const tops: number[] = [];
    let y = top + 6;
    for (const h of heights) {
      tops.push(y);
      y += h + 9;
    }
    const legends = kept.map(({ pin }, i) => {
      const color = LEGEND_INKS[i % LEGEND_INKS.length];
      const col = i % cols;
      const cx = this.rtl ? place.x + place.w - col * colW : place.x + col * colW;
      const lay = lays[i];
      const rowTop = tops[Math.floor(i / cols)];
      const text = this.at(lay, this.rtl ? cx - colW + 14 : cx + indent, colW - indent - 14, rowTop, "slate");
      const badge: Badge = { n: i + 1, cx: this.rtl ? cx - r - 2 : cx + r + 2, cy: text.y - lay.size * 0.27, r, color };
      const on: Badge = { n: i + 1, cx: box.x + pin.x * box.w, cy: box.y + pin.y * box.h, r: page.wide ? 15 : 13, color };
      return { on, badge, text };
    });
    return { legends, bottom: y - 3 };
  }

  // ───────────── drawings ─────────────

  private diagram(op: Extract<TableauOp, { op: "tree" | "cascade" | "cycle" | "flow" }>): Placed {
    const { type, size } = this;
    const build = ({ x, w, top }: Pick<Place, "x" | "w" | "top">): Diagram =>
      op.op === "tree"
        ? tree(type, x, top, w, op.root, op.branches, op.color, size.fig, this.rtl)
        : op.op === "cascade"
          ? cascade(type, x, top, w, op.steps, op.color, size.fig)
          : op.op === "flow"
            ? cascade(type, x, top, w, op.nodes, "blue", size.fig, op.loop)
            : cycle(type, x, top, w, op.nodes, op.center, op.color, size.fig);
    let place: Place;
    // A chain fits the rail; a classification and a loop want the column.
    if (op.op === "cascade" || op.op === "flow") place = this.side("picture", (w) => build({ x: 0, w, top: 0 }).h);
    else {
      const w = op.op === "cycle" ? Math.min(this.main.w, 760) : this.main.w;
      place = { x: this.main.x + (this.main.w - w) / 2, w, top: this.y + this.gap("diagram"), rail: false };
    }
    const d = build(place);
    this.numbers = 0;
    this.took(place.rail, place.top + d.h, "diagram");
    const spots = d.items.flatMap((it): Spot[] => (it.t === "node" ? wordSpots([it.node.src], it.node.rect.x + it.node.rect.w / 2, it.node.rect.y + it.node.rect.h / 2, 1) : []));
    const cost = d.items.reduce((sum, it) => sum + (it.t === "node" ? writing(it.node.lay) / 1.5 + (it.node.tone === "leaf" ? 0 : 0.5) : 0.3), 0);
    return this.out({ kind: "diagram", items: d.items, spots }, cost);
  }

  private graphGeom(graph: TableauGraph, x: number, w: number, top: number): { geom: GraphGeom; bottom: number } {
    const { size } = this;
    const h = Math.min(330, w * 0.56);
    const ox = x + 26;
    const yLay = this.lay(graph.yLabel, size.label, w - 90, { bold: true });
    const oy = top + yLay.h + h;
    const xLen = w - 40;
    const xLay = this.lay(graph.xLabel, size.label, w - 60, { bold: true });
    let y = oy + 14;
    const xAt: TextAt = { lay: xLay, x: ox + xLen, y: y + xLay.asc, align: xLay.rtl ? "start" : "end", color: "slate" };
    y += xLay.h + 14;
    const legend = graph.curves.slice(0, 2).map((curve) => {
      const lay = this.lay(curve.label, size.label, w - 90);
      const text: TextAt = lay.rtl ? { lay, x: x + w - 64, y: y + lay.asc, color: "slate" } : { lay, x: ox + 58, y: y + lay.asc, color: "slate" };
      const mid = text.y - lay.size * 0.27;
      const line: Seg = lay.rtl ? [x + w - 50, mid, x + w - 8, mid] : [ox, mid, ox + 42, mid];
      y += lay.h + 9;
      return { line, text, color: curve.color };
    });
    return { geom: { ox, oy, xLen, yLen: h + yLay.h * 0.4, x: xAt, y: { lay: yLay, x: yLay.rtl ? ox + 16 + yLay.w : ox + 16, y: top + yLay.asc, color: "slate" }, legend }, bottom: y - 4 };
  }

  private graph(graph: TableauGraph): Placed {
    const place = this.side("picture", (w) => this.graphGeom(graph, 0, Math.min(w, 660), 0).bottom);
    const w = Math.min(place.w, 660);
    const { geom, bottom } = this.graphGeom(graph, place.x + (place.w - w) / 2, w, place.top);
    this.numbers = 0;
    this.took(place.rail, bottom, "graph");
    return this.out({ kind: "graph", graph, geom }, writing(geom.x.lay, geom.y.lay, ...geom.legend.map((l) => l.text.lay)) + 2.4);
  }

  /**
   * The canvas of a drawing in the main column: its frame, the span and the height its names may use. `used`: the part
   * of its 100 units of height the drawing fills, with `above` and `below` it the room its names need.
   */
  private canvas(title: string, maxW: number, above: number, below: number, used: [number, number] = [0, SKETCH_H]): { frame: SketchFrame; x: number; w: number; top: number; title: TextAt | null; range: [number, number] } {
    const { main, size } = this;
    const w = Math.min(main.w, maxW);
    const x = main.x + (main.w - w) / 2;
    let top = this.y + this.gap("drawing");
    let at: TextAt | null = null;
    if (title.trim()) {
      const lay = layEvenly(this.type, title, size.head * 0.86, w, { bold: true, line: 1.1 });
      at = { lay, x: x + w / 2, y: top + lay.asc, align: "middle", color: this.ink };
      top += lay.h + 14;
    }
    const s = w / SKETCH_W;
    const frame = { x, y: top + above - used[0] * s, s };
    const range: [number, number] = [top, frame.y + used[1] * s + below];
    this.took(false, range[1], "drawing");
    return { frame, x, w, top, title: at, range };
  }

  private trace(op: Extract<TableauOp, { op: "trace" }>): Placed | null {
    const def = TRACES[op.kind];
    if (!def) return null;
    const { size, page } = this;
    const points = def.sample();
    const ys = [...points.map(([, y]) => y), ...def.refs];
    // Without axes, the paper above and below the waves is only there for their names: three lines of them.
    const names = size.label * 3.4;
    const maxW = page.wide ? 820 : this.main.w;
    const c = def.axes ? this.canvas(op.title, maxW, page.wide ? 20 : 34, page.wide ? 34 : 56) : this.canvas(op.title, maxW, names, names, [Math.min(...ys), Math.max(...ys)]);
    // With axes, a little smaller and moved right: its tick values fit left of its axis.
    const f = c.frame;
    const frame = def.axes ? { x: f.x + 13 * f.s, y: f.y + 3 * f.s, s: f.s * 0.92 } : { x: f.x + 4 * f.s, y: f.y, s: f.s * 0.96 };
    const X = (x: number): number => frame.x + x * frame.s;
    const Y = (y: number): number => frame.y + y * frame.s;
    const curve = points.map(([x, y]): [number, number] => [X(x), Y(y)]);
    const refs = [...def.refs, ...(def.baseline === null ? [] : [def.baseline])].map((y): Seg => [X(12), Y(y), X(190), Y(y)]);
    const T = size.label * 0.92;
    const ax = def.axes?.at ?? 97;
    const axes: TraceAxes | null = def.axes
      ? {
          x: [X(8), Y(ax), X(196), Y(ax)],
          y: [X(8), Y(ax), X(8), Y(3)],
          marks: def.axes.ticks.map((t): Seg => [X(8) - 7, Y(t.y), X(8) + 7, Y(t.y)]),
          texts: [
            ...def.axes.ticks.map((t): TextPlan => ({ x: X(8) - 12, y: Y(t.y) + 0.3 * T, size: T, color: "slate", anchor: "end", maxW: 120, src: t.text })),
            { x: X(8) + 14, y: Y(3) + 0.8 * T, size: T, color: "slate", anchor: "start", maxW: 160, src: def.axes.y },
            { x: X(196), y: Y(ax) + 1.1 * T, size: T, color: "slate", anchor: "end", maxW: 160, src: def.axes.x },
          ],
        }
      : null;
    const labels = new TraceLabels(this.measure, [c.x, c.x + c.w], c.range, size.label, curve);
    for (const t of axes?.texts ?? []) {
      const w = this.measure(t.src, t.size, t.maxW).w;
      const left = t.anchor === "end" ? t.x - w : t.x;
      labels.reserve({ top: t.y - 0.85 * t.size, bottom: t.y + 0.28 * t.size, left, right: left + w });
    }
    for (const [x1, y1, x2, y2] of axes ? [axes.x, axes.y, ...refs] : refs) labels.rule(x1, y1, x2, y2);
    // Every named point, pinned now or later: no callout hides its dot, no leader runs through it.
    for (const p of Object.values(def.points)) labels.mark(X(p.x), Y(p.y));
    this.drawings.set(op.id, { kind: "trace", trace: op.kind, frame, labels, pane: this.pane });
    const mid = curve[Math.floor(curve.length / 2)] ?? [X(100), Y(50)];
    const d = `M${curve.map(([x, y]) => `${r1(x)} ${r1(y)}`).join("L")}`;
    return this.out({ kind: "trace", d, color: op.color, title: c.title, axes, refs, spots: wordSpots(def.words, mid[0], mid[1]) }, writing(c.title?.lay) + 3.6);
  }

  private plate(op: Extract<TableauOp, { op: "plate" }>): Placed | null {
    const def = PLATES[op.name];
    if (!def) return null;
    const c = this.canvas(op.title, this.page.wide ? 760 : this.main.w, 4, 10);
    const box = worldBox(plateBox(op.name), c.frame);
    this.drawings.set(op.id, { kind: "plate", name: op.name, frame: c.frame, pane: this.pane, labels: new MarginLabels(this.measure, box, [c.x, c.x + c.w], c.range, this.size.label) });
    return this.out(
      { kind: "sketch", frame: c.frame, strokes: def.strokes, title: c.title, labels: [], spots: wordSpots(def.words, (box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2) },
      writing(c.title?.lay) + def.strokes.length * 0.7
    );
  }

  /** A label beside a named point of a plate or a trace: in a margin of the plate, beside the curve. */
  private pin(op: Extract<TableauOp, { op: "pin" }>): Placed | null {
    const drawing = this.drawings.get(op.ref);
    if (!drawing) return null;
    const { frame } = drawing;
    const point = drawing.kind === "plate" ? PLATES[drawing.name].points[op.at] : TRACES[drawing.trace].points[op.at];
    if (!point) return null;
    const at = { x: frame.x + point.x * frame.s, y: frame.y + point.y * frame.s };
    const label = drawing.kind === "plate" ? drawing.labels.place(op.text, at, op.color, "dot") : drawing.labels.place(op.text, at, TRACES[drawing.trace].points[op.at].side, op.color);
    if (!label) return null;
    return this.out({ kind: "pin", label, spots: wordSpots([op.text, ...point.words], at.x, at.y, 5) }, op.text.length * LETTER + 0.6, drawing.pane);
  }

  /** One of a plate's layers drawn over it (the blood flow, the conduction system, a plaque…). */
  private reveal(op: Extract<TableauOp, { op: "reveal" }>): Placed | null {
    const drawing = this.drawings.get(op.ref);
    if (!drawing || drawing.kind !== "plate") return null;
    const layer = PLATES[drawing.name].layers[op.layer];
    return layer ? this.out({ kind: "sketch", frame: drawing.frame, strokes: layer.strokes, title: null, labels: [], spots: [] }, layer.strokes.length * 0.6, drawing.pane) : null;
  }

  /** Labels written where the model put them on its canvas, kept inside the column and never over one another. */
  private canvasLabels(labels: TableauSketchLabel[], frame: SketchFrame, span: [number, number], range: [number, number]): { plans: SketchLabelPlan[]; rects: LabelRect[] } {
    const size = this.size.label;
    const [top, bottom] = [range[0], range[1] - 0.3 * size];
    const items = labels.map((label) => {
      const m = this.measure(label.text, size, SKETCH_LABEL_MAXW);
      const w = BADGE_TEXT.test(label.text) ? 2 * BADGE_R * size : m.w;
      const x = Math.max(span[0], Math.min(frame.x + label.x * frame.s, span[1] - w));
      const y = Math.max(top + 0.9 * m.s, Math.min(frame.y + label.y * frame.s, bottom));
      return { label, x, y, w, s: m.s };
    });
    const settled: typeof items = [];
    for (const item of [...items].sort((p, q) => p.y - q.y)) {
      for (let tries = 0; tries < items.length; tries++) {
        const hit = settled.find((o) => o.x < item.x + item.w + 8 && item.x < o.x + o.w + 8 && Math.abs(o.y - item.y) < 1.2 * Math.max(o.s, item.s));
        if (!hit) break;
        const gap = 1.2 * Math.max(hit.s, item.s);
        item.y = hit.y + gap <= bottom ? hit.y + gap : Math.max(top + 0.9 * item.s, hit.y - gap);
      }
      settled.push(item);
    }
    const plans = items.map(({ label, x, y, w, s }): SketchLabelPlan => {
      const text: TextPlan = { x, y, size, color: label.color, anchor: "start", maxW: SKETCH_LABEL_MAXW, src: label.text };
      const badge: Badge | null = BADGE_TEXT.test(label.text) ? { n: Number(label.text.trim()), cx: x + BADGE_R * size, cy: y - 0.35 * size, r: BADGE_R * size, color: label.color } : null;
      let leader: SketchLabelPlan["leader"] = null;
      if (label.to) {
        const tx = frame.x + label.to.x * frame.s;
        const ty = frame.y + label.to.y * frame.s;
        if (badge) {
          const d = Math.hypot(tx - badge.cx, ty - badge.cy);
          if (d >= badge.r + 14) leader = [badge.cx + ((tx - badge.cx) / d) * badge.r, badge.cy + ((ty - badge.cy) / d) * badge.r, tx, ty];
        } else {
          const bx = Math.max(x - 6, Math.min(tx, x + w + 6));
          const by = Math.max(y - 0.85 * s, Math.min(ty, y + 0.3 * s));
          if (Math.hypot(tx - bx, ty - by) >= 14) leader = [bx, by, tx, ty];
        }
      }
      return { text, leader, badge };
    });
    return { plans, rects: items.map(({ x, y, w, s }): LabelRect => ({ top: y - 0.95 * s, bottom: y + 0.3 * s, left: x, right: x + w })) };
  }

  /**
   * A free drawing: centred and enlarged when it leaves its canvas half empty; the names written on it and the
   * numbered discs where the model put them, every other label in a margin, level with the point it names.
   */
  private sketch(op: SketchOp): Placed {
    const strokes = op.strokes ?? [];
    const labels = op.labels ?? [];
    const c = this.canvas(op.title ?? "", this.page.wide ? 800 : this.main.w, 6, 20);
    const span: [number, number] = [c.x, c.x + c.w];
    const cost = writing(c.title?.lay) + strokes.length * 0.6 + labels.length * 0.9;
    const box = pathsBox(strokes);
    const frame = cropFrame(box, c.frame);
    const spotsOf = (plans: (SketchLabelPlan | undefined)[]): Spot[] =>
      labels.flatMap((label, i) => {
        const plan = plans[i];
        const spot = plan ? labelSpot(label.text, plan) : null;
        return spot ? [spot] : [];
      });
    if (!frame || !box) {
      const { plans } = this.canvasLabels(labels, c.frame, span, c.range);
      return this.out({ kind: "sketch", frame: c.frame, strokes, title: c.title, labels: plans, spots: spotsOf(plans) }, cost);
    }
    const margins = new MarginLabels(this.measure, worldBox(box, frame), span, c.range, this.size.label);
    const onDrawing = (l: TableauSketchLabel): boolean => BADGE_TEXT.test(l.text) || (!l.to && l.x >= box.x0 - 4 && l.x <= box.x1 + 4 && l.y >= box.y0 - 4 && l.y <= box.y1 + 4);
    const planned = new Map<TableauSketchLabel, SketchLabelPlan>();
    const kept = labels.filter(onDrawing);
    const own = this.canvasLabels(kept, frame, span, c.range);
    kept.forEach((label, i) => {
      planned.set(label, own.plans[i]);
      margins.reserve(own.rects[i]);
    });
    const rest: TableauSketchLabel[] = [];
    for (const label of labels) {
      if (planned.has(label)) continue;
      const p = label.to ?? label;
      const plan = margins.place(label.text, { x: frame.x + p.x * frame.s, y: frame.y + p.y * frame.s }, label.color, label.to ? "arrow" : "none");
      if (plan) planned.set(label, plan);
      else rest.push(label);
    }
    const over = this.canvasLabels(rest, frame, span, c.range);
    rest.forEach((label, i) => planned.set(label, over.plans[i]));
    const plans = labels.map((label) => planned.get(label));
    return this.out({ kind: "sketch", frame, strokes, title: c.title, labels: plans.filter((x): x is SketchLabelPlan => Boolean(x)), spots: spotsOf(plans) }, cost);
  }

  private balanceBlock(op: Extract<TableauOp, { op: "balance" }>): Placed {
    const { main, size } = this;
    const w = Math.min(main.w, 700);
    const cx = main.x + main.w / 2;
    const panW = Math.min(200, w * 0.32);
    const half = (w - panW) / 2 - 12;
    const hang = 112;
    const top = this.y + this.gap("drawing");
    const cy = top + 76;
    // Room for the lower pan of a strong tilt, then the names under each pan.
    const under = cy + hang + 78 + half * 0.24;
    let bottom = cy + 262;
    const labels = [op.left, op.right].map((pan, i) => {
      const ex = i ? cx + half : cx - half;
      const lay = this.lay(pan.label, size.label, w / 2 - 14, { bold: true, line: 1.08 });
      const text: TextAt = { lay, x: ex, y: under + lay.asc, align: "middle", color: pan.color ?? "blue" };
      const small = pan.under.trim() ? this.lay(pan.under, size.label, w / 2 - 14, { line: 1.08 }) : null;
      const smallTop = under + lay.h + 6;
      bottom = Math.max(bottom, small ? smallTop + small.h : under + lay.h);
      return { text, under: small ? ({ lay: small, x: ex, y: smallTop + small.asc, align: "middle", color: "slate" } as TextAt) : null };
    });
    this.numbers = 0;
    this.took(false, bottom, "drawing");
    this.balance = { pane: this.pane };
    return this.out({ kind: "balance", cx, cy, half, hang, panW, labels }, 5.5 + writing(...labels.flatMap((l) => [l.text.lay, l.under?.lay])));
  }

  // ───────────── the two-column table and the lines of a chapter ─────────────

  private line(op: Extract<TableauOp, { op: "line" }>): Placed {
    const { main, size } = this;
    if (op.style === "formula") return this.formula(op.id, op.text, op.color);
    const step = op.style === "step";
    const title = op.style === "title";
    this.numbers = step ? this.numbers + 1 : op.style === "note" ? this.numbers : 0;
    const kind = title ? "head" : step ? "num" : op.style === "note" ? "note" : "p";
    const top = this.y + this.gap(kind);
    const font = title ? size.head : op.style === "note" ? size.note : size.body;
    const indent = step ? font * 1.34 : op.style === "note" ? font * 0.5 : 0;
    const lay = this.lay(op.text, font, main.w - indent, { bold: title });
    const at = this.at(lay, main.x + indent, main.w - indent, top, op.color, op.color);
    this.took(false, top + lay.h, kind);
    const badge: Badge | null = step ? { n: this.numbers, cx: main.x + font * 0.52, cy: at.y - lay.size * 0.31, r: font * 0.44, color: op.color } : null;
    return this.out({ kind: "text", id: op.id, text: at, dot: null, badge, frame: null, tone: title ? "sky" : null }, writing(lay) + (title ? 0.8 : 0.1));
  }

  private columns(op: Extract<TableauOp, { op: "table" }>): Placed {
    const { main, size } = this;
    const top = this.y + this.gap("grid");
    const gutter = this.page.wide ? 52 : 30;
    const w = (main.w - gutter) / 2;
    const xs: [number, number] = [main.x, main.x + w + gutter];
    const mid = main.x + main.w / 2;
    const heads = [op.left, op.right].map((src, i) => {
      const lay = this.lay(src, size.head * 0.86, w, { bold: true, line: 1.08 });
      return { lay, x: xs[i] + w / 2, y: top + lay.asc, align: "middle", color: i ? "red" : "blue" } as TextAt;
    }) as [TextAt, TextAt];
    const y = top + Math.max(heads[0].lay.h, heads[1].lay.h) + 16;
    this.took(false, y, "grid");
    this.table = { x: xs, w, mid, y: [y, y], ruled: y };
    return this.out(
      { kind: "columns", id: ["table:left", "table:right"], heads, rule: [main.x, y, main.x + main.w, y], divider: [mid, top, mid, y + 26] },
      writing(heads[0].lay, heads[1].lay) + 1
    );
  }

  private row(op: Extract<TableauOp, { op: "row" }>): Placed {
    if (!this.table) return this.line({ op: "line", id: op.id, text: op.text, style: "normal", color: op.color });
    const t = this.table;
    const c = op.col === "right" ? 1 : 0;
    const top = t.y[c] + 16;
    const lay = this.lay(op.text, this.size.cell * 1.04, t.w - 6, { line: 1.2 });
    const at = this.at(lay, t.x[c] + 3, t.w - 6, top, op.color, op.color);
    const bottom = top + lay.h;
    t.y[c] = bottom;
    const table = t;
    this.y = Math.max(this.y, bottom);
    this.last = "grid";
    const from = table.ruled;
    const divider: Seg | null = bottom + 12 > from + 24 ? [t.mid, from, t.mid, bottom + 12] : null;
    if (divider) table.ruled = bottom + 12;
    return this.out({ kind: "row", id: op.id, text: at, divider }, writing(lay) + 0.15);
  }

  private conclusion(op: Extract<TableauOp, { op: "conclusion" }>): Placed {
    const { main, size } = this;
    this.table = null;
    const top = this.y + this.gap("card");
    const lay = this.lay(op.text, size.body * 1.06, main.w - (op.loop ? 120 : 20), { bold: true, line: 1.16 });
    const cx = main.x + main.w / 2;
    this.numbers = 0;
    this.took(false, top + lay.h, "p");
    const text: TextAt = { lay, x: cx, y: top + lay.asc, align: "middle", color: "slate", accent: "blue" };
    return this.out({ kind: "conclusion", id: op.id, text, loop: op.loop ? { x: cx - lay.w / 2 - 36, y: text.y - lay.size * 0.3 } : null }, writing(lay) + 0.5);
  }

  // ───────────── beats ─────────────

  /**
   * The next beat's ops, placed. `before`: the beat before it. A chapter's parts become plain headings of the page
   * (`outline`), its boards simply go on further down. `pics`: the pictures found for its atlas and image ops.
   */
  beat(beat: TableauBeat, before: TableauBeat | null, outline: readonly string[] | undefined, pics: ReadonlyMap<string, BoardPicture>): Placed[] {
    const out: Placed[] = [];
    if (beat.step !== undefined) {
      const name = outline?.[beat.step];
      const next = !before || before.step !== beat.step;
      if (next && name && (beat.board ?? 0) === 0) out.push(this.section(name));
      else if (before && (before.board ?? 0) !== (beat.board ?? 0)) this.part();
    }
    if (this.pane < 0) this.openPane(0);
    for (const op of beat.ops) {
      const pic = op.op === "atlas" || op.op === "image" ? pics.get(op.id) : undefined;
      const placed = pic ? this.picture(pic, beat.say) : this.op(op);
      if (placed) out.push(placed);
    }
    return out;
  }

  /** A chapter went on to its next board: some air, and a pane of its own. */
  private part(): void {
    this.clear();
    this.numbers = 0;
    this.y += this.last === "start" ? 0 : 56;
    this.railY = this.y;
    this.head = this.y;
    this.openPane(this.y - 10);
    this.last = "start";
  }

  private op(op: TableauOp): Placed | null {
    switch (op.op) {
      case "section":
        return this.section(op.text);
      case "text":
        return this.text(op);
      case "grid":
        return this.grid(op);
      case "mnemo":
        return this.card("mnemo", op.id, [
          { src: op.key, size: this.size.head, bold: true, color: "purple" },
          { src: op.text, size: this.size.note },
        ]);
      case "trap":
        return this.card(op.kind === "alert" ? "alert" : "exam", op.id, [{ src: op.text, size: this.size.note * 1.04 }]);
      case "keypoint":
        return this.card("rule", op.id, [
          { src: op.text, size: this.size.body * 1.12, bold: !/\*\*/.test(op.text) },
          { src: op.note ?? "", size: this.size.note, color: "blue" },
        ]);
      case "question":
        return this.question(op.text);
      // Still looked for: the engine places it (picture) once it is found.
      case "atlas":
      case "image":
        return null;
      case "tree":
      case "cascade":
      case "cycle":
      case "flow":
        return this.diagram(op);
      case "graph":
        return this.graph(op);
      case "trace":
        return this.trace(op);
      case "plate":
        return this.plate(op);
      case "pin":
        return this.pin(op);
      case "reveal":
        return this.reveal(op);
      case "sketch":
        return this.sketch(op);
      case "balance":
        return this.balanceBlock(op);
      case "tilt": {
        if (!this.balance) return null;
        const angle = op.side === "level" ? 0 : (op.side === "right" ? 1 : -1) * (op.strength === "strong" ? 9 : 4.5);
        return this.out({ kind: "tilt", angle, dur: op.side === "level" ? 1.5 : 1.9 }, 1.9, this.balance.pane);
      }
      case "line":
        return this.line(op);
      case "table":
        return this.columns(op);
      case "row":
        return this.row(op);
      case "divider": {
        const y = this.y + 18;
        const { main } = this;
        this.y = y;
        if (this.table) this.table.y = [y, y];
        return this.out({ kind: "rule", line: [main.x, y, main.x + main.w, y] }, 0.6);
      }
      case "conclusion":
        return this.conclusion(op);
      default:
        return this.out({ kind: "mark", op }, 0.7);
    }
  }

  // ───────────── questions ─────────────

  /** The answer to the student's question: a framed block where the lesson stands, that stays on the board. */
  answer(answer: TableauAnswer, prefix: string): Placed {
    this.clear();
    const rtl = answer.lang === "ar" || (answer.lang === undefined && this.rtl);
    const { size } = this;
    const room = this.right - this.left;
    const w = Math.min(room, 1040);
    const x = this.left + (room - w) / 2;
    const pad = this.page.wide ? { x: 32, y: 24 } : { x: 22, y: 20 };
    const top = this.y + (this.last === "start" ? 8 : 52);
    this.openPane(top - 20);
    const inner = w - 2 * pad.x;
    let y = top + pad.y;
    const headLay = this.lay(prefix + answer.q, size.note * 1.04, inner, { bold: true, line: 1.16 });
    const head = this.at(headLay, x + pad.x, inner, y, "blue", "blue", rtl);
    y += headLay.h + 22;
    const lines = answer.lines.map((line) => {
      const lay = this.lay(line.text, line.big ? size.formula : size.body, inner, { bold: Boolean(line.big) });
      const at = this.at(lay, x + pad.x, inner, y, line.color, line.color, rtl);
      y += lay.h + 17;
      return at;
    });
    let graph: { graph: TableauGraph; geom: GraphGeom } | null = null;
    if (answer.graph) {
      const gw = Math.min(inner, 640);
      const { geom, bottom } = this.graphGeom(answer.graph, x + (w - gw) / 2, gw, y + 6);
      graph = { graph: answer.graph, geom };
      y = bottom + 17;
    }
    const bottom = y - 17 + pad.y;
    this.numbers = 0;
    this.tookAll(bottom, "card");
    this.head = bottom;
    const placed = this.out({ kind: "answer", box: { x, y: top, w, h: bottom - top }, head, lines, graph }, writing(headLay, ...lines.map((l) => l.lay)) + 1.4 + (graph ? 2.4 : 0));
    // The lesson goes on under it, in a pane of its own.
    this.openPane(this.y);
    return placed;
  }
}

const spotWords = (text: string): string[] => spotWordsOf(text);
function spotWordsOf(text: string): string[] {
  return plainOf(text)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9\u0600-\u06ff]+/)
    .filter(Boolean);
}

/** Widths of the columns of a table within `w`: each at least its widest word, the rest shared by what each holds. */
function share(least: number[], natural: number[], w: number): number[] {
  const want = natural.reduce((a, b) => a + b, 0);
  if (want <= w) {
    const extra = Math.min(w - want, want * 0.35);
    return natural.map((n) => n + (extra * n) / want);
  }
  const min = least.reduce((a, b) => a + b, 0);
  if (min >= w) return least.map((n) => (n * w) / min);
  // Long cells count for less than their length: a short column keeps its line, a long one takes more lines.
  const weights = natural.map((n, i) => Math.sqrt(Math.max(1, n - least[i])));
  const sum = weights.reduce((a, b) => a + b, 0);
  return least.map((n, i) => n + ((w - min) * weights[i]) / sum);
}
