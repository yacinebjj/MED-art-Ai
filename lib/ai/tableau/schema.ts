/**
 * Mode Tableau — validation and repair of what the model sends: the chapters
 * of the Cours au Tableau Live, and the answers to questions. The continuous
 * lesson has its own format and repairer (./lesson), built on the pieces below.
 *
 * Two halves:
 *  - the provider-facing JSON Schemas (`response_format`), kept to the
 *    portable subset: type, properties, required, enum, items, anyOf,
 *    additionalProperties:false. Every property is required (strict mode);
 *    optional values use a sentinel ("" for `note` / `word`) or a null branch.
 *  - zod schemas plus a stateful repairer that trims, clamps and drops,
 *    but never rejects a beat whose `say` is valid.
 *
 * Server-only (zod). The client imports ./types and ./text instead.
 */
import { z } from "zod";
import {
  TABLEAU_COLORS,
  TABLEAU_FILLS,
  TABLEAU_LIMITS as L,
  TABLEAU_VISUAL_OPS,
  type TableauAnswer,
  type TableauBeat,
  type TableauColor,
  type TableauFill,
  type TableauGraph,
  type TableauLanguage,
  type TableauOp,
  type TableauSketchLabel,
  type TableauSketchSlot,
  type TableauSketchStroke,
  type TableauSketchWidth,
  type TableauPlateName,
  type TableauStep,
  type TableauTraceKind,
  type TableauTreeBranch,
} from "./types";
import { plainFormula } from "./latex";
import { clipBoardText, clipPlainText, clipSpokenText, markupToPlain, normalizeBoardText, visibleText, TABLEAU_TOKENS } from "./text";
import { normalizeSketchPath, SKETCH_H, SKETCH_W } from "./sketch";
import { plateLayer, plateName, platePoint } from "./plates";
import { traceKind, tracePoint } from "./traces";

/* ───────────── provider-facing JSON Schemas ───────────── */

export type JsonSchema = Record<string, unknown>;

export const obj = (properties: Record<string, JsonSchema>): JsonSchema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
export const str: JsonSchema = { type: "string" };
const bool: JsonSchema = { type: "boolean" };
export const oneOf = (...values: string[]): JsonSchema => ({ type: "string", enum: values });
const colorSchema = oneOf(...TABLEAU_COLORS);
export const opName = (name: string): JsonSchema => oneOf(name);

const panSchema = obj({ label: str, under: str, color: colorSchema });
const curveSchema = obj({ label: str, color: colorSchema, shape: oneOf("rise", "plateau", "fall", "bell", "sigmoid", "u") });
export const graphProps = { xLabel: str, yLabel: str, curves: { type: "array", items: curveSchema } };
const num: JsonSchema = { type: "number" };
const sketchStrokeSchema = obj({ d: str, color: colorSchema, width: oneOf("fine", "normal", "bold"), fill: oneOf(...TABLEAU_FILLS), tip: bool });
const sketchLabelSchema = obj({ text: str, x: num, y: num, color: colorSchema, to: { anyOf: [obj({ x: num, y: num }), { type: "null" }] } });

const OP_SCHEMAS: JsonSchema[] = [
  obj({ op: opName("balance"), left: panSchema, right: panSchema }),
  obj({ op: opName("flow"), nodes: { type: "array", items: str }, loop: bool }),
  obj({ op: opName("graph"), ...graphProps }),
  obj({ op: opName("tilt"), side: oneOf("left", "right", "level"), strength: oneOf("slight", "strong") }),
  obj({ op: opName("line"), id: str, text: str, style: oneOf("title", "normal", "formula", "note", "step"), color: colorSchema }),
  obj({ op: opName("table"), left: str, right: str }),
  obj({ op: opName("row"), id: str, col: oneOf("left", "right"), text: str, color: colorSchema }),
  obj({ op: opName("divider") }),
  obj({ op: opName("conclusion"), id: str, text: str, loop: bool }),
  obj({ op: opName("trap"), id: str, text: str }),
  obj({ op: opName("keypoint"), id: str, text: str, note: str }),
  obj({ op: opName("question"), text: str }),
  obj({ op: opName("underline"), ref: str, word: str, color: colorSchema, wavy: bool }),
  obj({ op: opName("circle"), ref: str, color: colorSchema }),
  obj({ op: opName("highlight"), ref: str }),
  obj({ op: opName("box"), ref: str, color: colorSchema }),
  obj({ op: opName("arrow"), from: str, to: str, color: colorSchema }),
  obj({ op: opName("sketch"), title: str, strokes: { type: "array", items: sketchStrokeSchema }, labels: { type: "array", items: sketchLabelSchema } }),
];

/** Tableau Live 2.0 (Cours au Tableau Live only): the drawings the code draws, the model naming them. */
export const strList: JsonSchema = { type: "array", items: str };
const CHAPTER_OP_SCHEMAS: JsonSchema[] = [
  obj({ op: opName("plate"), id: str, name: str, title: str }),
  obj({ op: opName("trace"), id: str, kind: str, title: str, color: colorSchema }),
  obj({ op: opName("pin"), ref: str, at: str, text: str, color: colorSchema }),
  obj({ op: opName("reveal"), ref: str, layer: str }),
  obj({ op: opName("tree"), id: str, root: str, branches: { type: "array", items: obj({ text: str, leaves: strList }) }, color: colorSchema }),
  obj({ op: opName("cascade"), id: str, steps: strList, color: colorSchema }),
  obj({ op: opName("cycle"), id: str, nodes: strList, center: str, color: colorSchema }),
];

/** Property order matters: the stream yields the header before the beats. */
const lessonSchema = (ops: JsonSchema[]): JsonSchema =>
  obj({
    title: str,
    subtitle: str,
    outline: { type: "array", items: str },
    beats: {
      type: "array",
      items: obj({
        step: { type: "integer", enum: [0, 1, 2, 3] },
        say: str,
        ops: { type: "array", items: { anyOf: ops } },
      }),
    },
  });

/** Cours au Tableau Live (prompt v7): the ops above, plus the drawings the code draws. */
export const TABLEAU_CHAPTER_JSON_SCHEMA: JsonSchema = lessonSchema([...OP_SCHEMAS, ...CHAPTER_OP_SCHEMAS]);

export const TABLEAU_ANSWER_JSON_SCHEMA: JsonSchema = obj({
  q: str,
  say: str,
  lines: { type: "array", items: obj({ text: str, color: colorSchema, big: bool }) },
  graph: { anyOf: [obj(graphProps), { type: "null" }] },
});

/* ───────────── text repair ───────────── */

// Server-only file, so Unicode property escapes are fine here (never in a client chunk).
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u200D\uFE0F]/gu;

/** Spoken text: no markdown, no emoji, markup turned into readable characters, one paragraph. */
export function cleanSpoken(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  const text = markupToPlain(plainFormula(raw))
    .replace(EMOJI, "")
    .replace(/\*\*|__|==|`+|^#+\s*/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return clipSpokenText(text, max);
}

/** Plain UI text (title, subtitle, outline): markup turned into Unicode scripts, then clipped. */
export function cleanPlain(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  const text = markupToPlain(normalizeBoardText(raw)).replace(EMOJI, "").replace(/\s+/g, " ").trim();
  return clipPlainText(text, max);
}

const board = (max: number) =>
  z
    .string()
    .transform((s) => clipBoardText(normalizeBoardText(s), max))
    .refine((s) => s.length > 0);
const optionalBoard = (max: number) =>
  z
    .string()
    .transform((s) => clipBoardText(normalizeBoardText(s), max))
    .catch("");
const color = (fallback: TableauColor) => z.enum(TABLEAU_COLORS).catch(fallback);
const id = z.string().catch("");

/* ───────────── free drawings (sketch op) ───────────── */

const SKETCH_COLORS: readonly TableauColor[] = TABLEAU_COLORS;
const SKETCH_WIDTHS: readonly TableauSketchWidth[] = ["fine", "normal", "bold"];

function pick<T extends string>(raw: unknown, allowed: readonly T[], fallback: T): T {
  return typeof raw === "string" && (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
}

/** A material from TABLEAU_FILLS; the boolean of prompts before v6 still reads (true: a flat wash). */
function repairFill(raw: unknown): TableauFill {
  return raw === true ? "tint" : pick(raw, TABLEAU_FILLS, "none");
}

/** A canvas coordinate, clamped onto the canvas; null when it is not a number. */
function canvasNumber(raw: unknown, max: number): number | null {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
  return Number.isFinite(n) ? Math.round(Math.min(max, Math.max(0, n)) * 10) / 10 : null;
}

/** Strokes in the model's order, each path rebuilt from numbers only (./sketch), within the stroke and segment budgets. */
function repairStrokes(items: unknown[]): TableauSketchStroke[] {
  const strokes: TableauSketchStroke[] = [];
  let budget = L.sketchSegmentsMax;
  for (const item of items) {
    if (strokes.length >= L.sketchStrokesMax || budget < 2) break;
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const path = normalizeSketchPath(record.d, Math.min(L.sketchSegmentsPerStroke, budget));
    if (!path) continue;
    budget -= path.segments;
    strokes.push({
      d: path.d,
      color: pick(record.color, SKETCH_COLORS, "slate"),
      width: pick(record.width, SKETCH_WIDTHS, "normal"),
      fill: repairFill(record.fill),
      tip: record.tip === true,
    });
  }
  return strokes;
}

function repairLabels(items: unknown[]): TableauSketchLabel[] {
  const labels: TableauSketchLabel[] = [];
  for (const item of items) {
    if (labels.length >= L.sketchLabelsMax) break;
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const text = typeof record.text === "string" ? clipBoardText(normalizeBoardText(record.text), L.sketchLabel) : "";
    const x = canvasNumber(record.x, SKETCH_W);
    const y = canvasNumber(record.y, SKETCH_H);
    if (!text || x === null || y === null) continue;
    const to = record.to && typeof record.to === "object" ? (record.to as Record<string, unknown>) : null;
    const tx = to ? canvasNumber(to.x, SKETCH_W) : null;
    const ty = to ? canvasNumber(to.y, SKETCH_H) : null;
    labels.push({ text, x, y, color: pick(record.color, SKETCH_COLORS, "slate"), to: tx !== null && ty !== null ? { x: tx, y: ty } : null });
  }
  return labels;
}

/* ───────────── drawings the code draws (Tableau Live 2.0) ───────────── */

/** Board texts from an array: cleaned, clipped, empty ones dropped, at most `max`. */
export function boardTexts(items: unknown[], limit: number, max: number): string[] {
  return items
    .map((item) => (typeof item === "string" ? clipBoardText(normalizeBoardText(item), limit) : ""))
    .filter(Boolean)
    .slice(0, max);
}

/** `limits`: of a branch and of a leaf, longer on the continuous board (./lesson), whose boxes wrap their text. */
export function repairBranches(items: unknown[], limits: { branch: number; leaf: number } = { branch: L.treeBranch, leaf: L.treeLeaf }): TableauTreeBranch[] {
  const branches: TableauTreeBranch[] = [];
  for (const item of items) {
    if (branches.length >= L.treeBranchesMax) break;
    // A bare string is a branch without leaves.
    const record = typeof item === "string" ? { text: item, leaves: [] } : item && typeof item === "object" ? (item as Record<string, unknown>) : null;
    if (!record) continue;
    const text = typeof record.text === "string" ? clipBoardText(normalizeBoardText(record.text), limits.branch) : "";
    if (!text) continue;
    branches.push({ text, leaves: Array.isArray(record.leaves) ? boardTexts(record.leaves, limits.leaf, L.treeLeavesMax) : [] });
  }
  return branches;
}

const plateNameZ = z.unknown().transform((raw) => plateName(raw) ?? "").refine((name): name is TableauPlateName => name !== "");
const traceKindZ = z.unknown().transform((raw) => traceKind(raw) ?? "").refine((kind): kind is TableauTraceKind => kind !== "");

/* ───────────── zod op schemas (structure; the repairer adds the rules that need state) ───────────── */

const panZ = z.object({
  label: board(L.panLabel),
  under: optionalBoard(L.panUnder),
  color: z.enum(TABLEAU_COLORS).optional().catch(undefined),
});
/** A graph's fields; `axis`, `curve`: the longest names its axes and its curves may have. */
export const graphFieldsFor = (axis: number, curve: number) => {
  const curveZ = z.object({
    label: optionalBoard(curve),
    color: color("blue"),
    shape: z.enum(["rise", "plateau", "fall", "bell", "sigmoid", "u"]).catch("rise"),
  });
  return {
    xLabel: optionalBoard(axis),
    yLabel: optionalBoard(axis),
    curves: z
      .array(z.unknown())
      .transform((items) =>
        items
          .map((item) => curveZ.safeParse(item))
          .flatMap((parsed) => (parsed.success ? [parsed.data] : []))
          .slice(0, L.curvesMax)
      )
      .refine((curves) => curves.length > 0),
  };
};
const graphFields = graphFieldsFor(L.graphLabel, L.curveLabel);

const opZ = z.discriminatedUnion("op", [
  z.object({ op: z.literal("balance"), left: panZ, right: panZ }),
  z.object({
    op: z.literal("flow"),
    nodes: z
      .array(z.unknown())
      .transform((items) =>
        items
          .map((item) => (typeof item === "string" ? clipBoardText(normalizeBoardText(item), L.flowNode) : ""))
          .filter(Boolean)
          .slice(0, L.flowNodesMax)
      )
      .refine((nodes) => nodes.length >= L.flowNodesMin),
    loop: z.boolean().catch(false),
  }),
  z.object({ op: z.literal("graph"), ...graphFields }),
  z.object({
    op: z.literal("tilt"),
    side: z.enum(["left", "right", "level"]),
    strength: z.enum(["slight", "strong"]).catch("slight"),
  }),
  z.object({
    op: z.literal("line"),
    id,
    text: board(L.boardText),
    style: z.enum(["title", "normal", "formula", "note", "step"]).catch("normal"),
    color: color("slate"),
  }),
  z.object({ op: z.literal("table"), left: board(L.header), right: board(L.header) }),
  z.object({ op: z.literal("row"), id, col: z.enum(["left", "right"]), text: board(L.boardText), color: color("slate") }),
  z.object({ op: z.literal("divider") }),
  z.object({ op: z.literal("conclusion"), id, text: board(L.boardText), loop: z.boolean().catch(false) }),
  z.object({
    op: z.literal("trap"),
    id,
    // The client draws « ⚠ » itself.
    text: z
      .string()
      .transform((s) => clipBoardText(normalizeBoardText(s).replace(/^(?:⚠\s*)+/, ""), L.trap))
      .refine((s) => s.length > 0),
  }),
  z.object({ op: z.literal("keypoint"), id, text: board(L.keypoint), note: optionalBoard(L.keypointNote).optional() }),
  z.object({
    op: z.literal("question"),
    // The client writes « Question : » itself.
    text: z
      .string()
      .transform((s) => clipBoardText(normalizeBoardText(s).replace(/^\s*(?:question|q)\s*[:：]\s*/i, ""), L.question))
      .refine((s) => s.length > 0),
  }),
  z.object({
    op: z.literal("underline"),
    ref: z.string(),
    word: optionalBoard(L.word).optional(),
    color: color("red"),
    wavy: z.boolean().catch(false),
  }),
  z.object({ op: z.literal("circle"), ref: z.string(), color: color("red") }),
  z.object({ op: z.literal("highlight"), ref: z.string() }),
  z.object({ op: z.literal("box"), ref: z.string(), color: color("blue") }),
  z.object({ op: z.literal("arrow"), from: z.string(), to: z.string(), color: color("slate") }),
  z.object({
    op: z.literal("sketch"),
    title: optionalBoard(L.sketchTitle),
    strokes: z
      .array(z.unknown())
      .transform(repairStrokes)
      .refine((strokes) => strokes.length > 0),
    labels: z.array(z.unknown()).catch([]).transform(repairLabels),
  }),
  z.object({ op: z.literal("plate"), id, name: plateNameZ, title: optionalBoard(L.sketchTitle).catch("") }),
  z.object({ op: z.literal("trace"), id, kind: traceKindZ, title: optionalBoard(L.sketchTitle).catch(""), color: color("red") }),
  z.object({ op: z.literal("pin"), ref: z.string(), at: z.string(), text: board(L.pinText), color: color("slate") }),
  z.object({ op: z.literal("reveal"), ref: z.string(), layer: z.string() }),
  z.object({
    op: z.literal("tree"),
    id,
    root: board(L.treeRoot),
    branches: z
      .array(z.unknown())
      .transform((items) => repairBranches(items))
      .refine((branches) => branches.length >= L.treeBranchesMin),
    color: color("indigo"),
  }),
  z.object({
    op: z.literal("cascade"),
    id,
    steps: z
      .array(z.unknown())
      .transform((items) => boardTexts(items, L.cascadeStep, L.cascadeStepsMax))
      .refine((steps) => steps.length >= L.cascadeStepsMin),
    color: color("orange"),
  }),
  z.object({
    op: z.literal("cycle"),
    id,
    nodes: z
      .array(z.unknown())
      .transform((items) => boardTexts(items, L.cycleNode, L.cycleNodesMax))
      .refine((nodes) => nodes.length >= L.cycleNodesMin),
    center: optionalBoard(L.cycleCenter).catch(""),
    color: color("green"),
  }),
]);

/* ───────────── header ───────────── */

export type TableauHeader = { title: string; subtitle: string; outline: [string, string, string, string] };

const DEFAULT_OUTLINE: Record<TableauLanguage, [string, string, string, string]> = {
  fr: ["Le concept", "Les mécanismes", "La comparaison", "Pièges & à retenir"],
  en: ["The concept", "Mechanisms", "Comparison", "Pitfalls & takeaways"],
};

export function repairHeader(
  raw: { title?: unknown; subtitle?: unknown; outline?: unknown },
  fallback: { question: string; language: TableauLanguage }
): TableauHeader {
  const title = cleanPlain(raw.title, L.title) || cleanPlain(fallback.question, L.title) || (fallback.language === "en" ? "Lesson" : "Leçon");
  const subtitle = cleanPlain(raw.subtitle, L.subtitle);
  const given = Array.isArray(raw.outline) ? raw.outline.map((item) => cleanPlain(item, L.outlineItem)) : [];
  const defaults = DEFAULT_OUTLINE[fallback.language];
  const outline = [0, 1, 2, 3].map((i) => given[i] || defaults[i]) as [string, string, string, string];
  return { title, subtitle, outline };
}

/* ───────────── the stateful lesson repairer ───────────── */

const TOKEN_CHARS = new Set<string>(TABLEAU_TOKENS);
const TABLE_REFS = new Set(["table:left", "table:right"]);

function normalizeId(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, L.id);
}

function normalizeRef(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (TABLE_REFS.has(lower)) return lower;
  return normalizeId(lower);
}

/** What one board holds: the board rules count per board. */
type BoardState = {
  /** Ids written on this board and their visible text: refs point at this board only. */
  texts: Map<string, string>;
  visual: "balance" | "flow" | "graph" | "sketch" | "plate" | "trace" | "tree" | "cascade" | "cycle" | null;
  /** Plates and traces on this board, by id: what `pin` and `reveal` may point at. */
  drawings: Map<string, Drawing>;
  /** Sketches drawn in zone B (side by side, on a board without a table). */
  sketchesB: number;
  table: boolean;
  rows: { left: number; right: number };
  lines: number;
  notes: number;
  divider: boolean;
  conclusion: boolean;
  traps: number;
  keypoint: boolean;
  /** The closing question (zone D). */
  question: boolean;
};

type Drawing = { plate: TableauPlateName; trace?: undefined; pins: Set<string>; layers: Set<string> } | { trace: TableauTraceKind; plate?: undefined; pins: Set<string>; layers: Set<string> };

const emptyBoard = (): BoardState => ({
  texts: new Map(),
  visual: null,
  drawings: new Map(),
  sketchesB: 0,
  table: false,
  rows: { left: 0, right: 0 },
  lines: 0,
  notes: 0,
  divider: false,
  conclusion: false,
  traps: 0,
  keypoint: false,
  question: false,
});

/** A valid op that finds no room left on the board. */
const FULL = Symbol("tableau-board-full");

export type TableauRepairOptions = {
  /** Boards per lesson (Cours au Tableau Live). With 1, the default, what a full board cannot hold is dropped. */
  boards?: number;
  /** Ops kept per beat (TABLEAU_LIMITS.opsPerBeat by default). */
  opsPerBeat?: number;
};

/**
 * Repairs beats one at a time, in stream order. Keeps the state needed for
 * the rules that span beats: unique ids, refs to earlier ids only, one
 * visual in zone A, tilts only on a balance, zone B holding either one table
 * (≤ 4 rows per column) or up to two sketches, ≤ 5 lines, ≤ 3 traps, one
 * keypoint, one closing question, monotonic steps, ≤ 9 beats per step, ≤ 30 beats.
 *
 * With several boards, the board rules hold per board: a beat that the full
 * board cannot hold opens the next board (`board` on the beat; the client
 * wipes the board first), so nothing is dropped and nothing overlaps.
 */
export class TableauLessonRepairer {
  private cur: BoardState = emptyBoard();
  private board = 0;
  private seq = 0;
  /** The last table's headers: a table that runs over to the next board keeps them. */
  private lastTable: { left: string; right: string } | null = null;
  private step: TableauStep = 0;
  private readonly perStep = [0, 0, 0, 0];
  private accepted = 0;
  private readonly boardsMax: number;
  private readonly opsPerBeat: number;

  constructor(
    private readonly header: TableauHeader,
    options: TableauRepairOptions = {}
  ) {
    this.boardsMax = Math.max(1, Math.floor(options.boards ?? 1));
    this.opsPerBeat = Math.max(1, Math.floor(options.opsPerBeat ?? L.opsPerBeat));
  }

  get beats(): number {
    return this.accepted;
  }

  /** Returns the repaired beat, or null when it must be dropped (no valid `say`, or over a count limit). */
  repairBeat(raw: unknown): TableauBeat | null {
    if (!raw || typeof raw !== "object") return null;
    const record = raw as Record<string, unknown>;
    if (this.accepted >= L.beatsMax) return null;
    const say = cleanSpoken(record.say, L.say);
    if (!say) return null;

    const asked = typeof record.step === "number" ? record.step : typeof record.step === "string" ? Number(record.step) : NaN;
    let step = (Number.isFinite(asked) ? Math.min(3, Math.max(0, Math.round(asked))) : this.step) as TableauStep;
    if (this.accepted > 0 && step < this.step) step = this.step;
    if (this.accepted === 0 && !Number.isFinite(asked)) step = 0;
    if (this.perStep[step] >= L.beatsPerStepMax) return null;

    // Unknown ops, coordinates and other stray keys are dropped here.
    const candidates = (Array.isArray(record.ops) ? record.ops : [])
      .map((rawOp) => opZ.safeParse(rawOp))
      .flatMap((parsed) => (parsed.success ? [parsed.data as TableauOp] : []));
    const used = this.boardUsed();
    let placed = this.place(candidates, step);
    if (placed.full && used && this.board + 1 < this.boardsMax) {
      // The board is full: this beat opens the next one, whole (its marks on the full board go with it).
      this.board += 1;
      this.cur = emptyBoard();
      placed = this.place(candidates, step);
    }

    this.step = step;
    this.perStep[step] += 1;
    this.accepted += 1;
    const beat: TableauBeat = { step, say, ops: placed.ops };
    if (this.board > 0) beat.board = this.board;
    return beat;
  }

  /** Whether the current board holds anything yet. */
  private boardUsed(): boolean {
    const b = this.cur;
    return Boolean(b.visual || b.lines || b.notes || b.table || b.sketchesB || b.conclusion || b.traps || b.keypoint || b.question);
  }

  /** One beat's ops on the current board; `full` when one of them found no room left. */
  private place(candidates: TableauOp[], step: TableauStep): { ops: TableauOp[]; full: boolean } {
    const ops: TableauOp[] = [];
    const prepend: TableauOp[] = [];
    let full = false;
    // A lesson without a visual gets a flow of its outline once step 0 is over (on its first board).
    const visualInBeat = candidates.some((op) => (TABLEAU_VISUAL_OPS as readonly string[]).includes(op.op));
    if (this.board === 0 && step >= 1 && !this.cur.visual && !visualInBeat) {
      this.cur.visual = "flow";
      prepend.push({ op: "flow", nodes: this.header.outline.map((name) => clipBoardText(normalizeBoardText(name), L.flowNode)), loop: false });
    }
    for (const candidate of candidates) {
      if (ops.length >= this.opsPerBeat) break;
      const accepted = this.accept(candidate, prepend);
      if (accepted === FULL) full = true;
      else if (accepted) ops.push(accepted);
    }
    return { ops: [...prepend, ...ops], full };
  }

  private register(prefix: string, rawId: string, text: string): string {
    const texts = this.cur.texts;
    let id = normalizeId(rawId);
    if (!id || texts.has(id) || TABLE_REFS.has(id)) {
      do id = `${prefix}${++this.seq}`;
      while (texts.has(id));
    }
    texts.set(id, visibleText(text));
    return id;
  }

  private known(ref: string): boolean {
    return TABLE_REFS.has(ref) ? this.cur.table : this.cur.texts.has(ref);
  }

  /** A drawing's id: unique on the board among texts and drawings. */
  private drawingId(prefix: string, rawId: string): string {
    const { texts, drawings } = this.cur;
    let id = normalizeId(rawId);
    if (!id || texts.has(id) || drawings.has(id) || TABLE_REFS.has(id)) {
      do id = `${prefix}${++this.seq}`;
      while (texts.has(id) || drawings.has(id));
    }
    return id;
  }

  /** The slot of a drawing: zone A's visual slot while free, else one half of zone B (two at most, on a board without a table). */
  private drawingSlot(kind: NonNullable<BoardState["visual"]>): TableauSketchSlot | null {
    const b = this.cur;
    if (!b.visual) {
      b.visual = kind;
      return "a";
    }
    if (b.table || b.sketchesB >= 2) return null;
    b.sketchesB += 1;
    return b.sketchesB === 1 ? "left" : "right";
  }

  /** Applies the cross-beat rules to one structurally valid op: the op kept, null (dropped) or FULL (no room left). */
  private accept(op: TableauOp, prepend: TableauOp[]): TableauOp | null | typeof FULL {
    const b = this.cur;
    switch (op.op) {
      case "balance":
      case "flow":
      case "graph":
        if (b.visual) return FULL;
        b.visual = op.op;
        return op;
      case "sketch": {
        // Zone B holds two drawings side by side, on a board without a table.
        const slot = this.drawingSlot("sketch");
        return slot ? { ...op, slot } : FULL;
      }
      case "plate":
      case "trace": {
        const slot = this.drawingSlot(op.op);
        if (!slot) return FULL;
        const id = this.drawingId(op.op === "plate" ? "pl" : "tr", op.id);
        if (op.op === "plate") {
          b.drawings.set(id, { plate: op.name, pins: new Set(), layers: new Set() });
          return { op: "plate", id, name: op.name, title: op.title, slot };
        }
        b.drawings.set(id, { trace: op.kind, pins: new Set(), layers: new Set() });
        return { op: "trace", id, kind: op.kind, title: op.title, color: op.color, slot };
      }
      case "tree":
      case "cascade":
      case "cycle": {
        const slot = this.drawingSlot(op.op);
        if (!slot) return FULL;
        return { ...op, id: this.drawingId(op.op.slice(0, 2), op.id), slot };
      }
      case "pin": {
        // A label on a plate or a trace of this board, at one of its named points, once each.
        const ref = normalizeRef(op.ref);
        const drawing = b.drawings.get(ref);
        if (!drawing || drawing.pins.size >= L.pinsPerDrawing) return null;
        const at = drawing.plate ? platePoint(drawing.plate, op.at) : tracePoint(drawing.trace, op.at);
        if (!at || drawing.pins.has(at)) return null;
        drawing.pins.add(at);
        return { op: "pin", ref, at, text: op.text, color: op.color };
      }
      case "reveal": {
        const ref = normalizeRef(op.ref);
        const drawing = b.drawings.get(ref);
        const layer = drawing?.plate ? plateLayer(drawing.plate, op.layer) : null;
        if (!drawing || !layer || drawing.layers.has(layer)) return null;
        drawing.layers.add(layer);
        return { op: "reveal", ref, layer };
      }
      case "tilt":
        return b.visual === "balance" ? op : null;
      case "line": {
        // A title opens a part: on a board whose zone B or C is begun, it opens the next board.
        if (op.style === "title" && this.boardsMax > 1 && (b.table || b.sketchesB > 0 || b.conclusion || b.traps > 0 || b.keypoint)) return FULL;
        if (op.style === "note") {
          if (b.notes >= 2) return FULL;
          b.notes += 1;
        } else {
          if (b.lines >= L.linesMax) return FULL;
          b.lines += 1;
        }
        return { ...op, id: this.register("l", op.id, op.text) };
      }
      case "table":
        if (b.table || b.sketchesB > 0) return FULL;
        b.table = true;
        this.lastTable = { left: op.left, right: op.right };
        return op;
      case "row": {
        // Zone B already holds drawings: no table can join them.
        if (b.sketchesB > 0 || b.rows[op.col] >= L.rowsPerColumn) return FULL;
        if (!b.table) {
          // Rows without a frame: the table goes on from the previous board, or takes the mechanism steps as headers.
          b.table = true;
          const headers =
            this.board > 0 && this.lastTable
              ? this.lastTable
              : {
                  left: clipBoardText(normalizeBoardText(this.header.outline[1]), L.header),
                  right: clipBoardText(normalizeBoardText(this.header.outline[2]), L.header),
                };
          this.lastTable = headers;
          prepend.push({ op: "table", ...headers });
        }
        b.rows[op.col] += 1;
        return { ...op, id: this.register("r", op.id, op.text) };
      }
      case "divider":
        if (!b.table || b.divider) return null;
        b.divider = true;
        return op;
      case "conclusion":
        if (b.conclusion) return FULL;
        b.conclusion = true;
        return { ...op, id: this.register("c", op.id, op.text) };
      case "trap":
        // Zone C holds 3 traps above the keypoint, or 2 once the keypoint is drawn.
        if (b.traps >= L.trapsMax || (b.keypoint && b.traps >= 2)) return FULL;
        b.traps += 1;
        return { ...op, id: this.register("t", op.id, op.text) };
      case "keypoint": {
        if (b.keypoint) return FULL;
        b.keypoint = true;
        const repaired: TableauOp = { op: "keypoint", id: this.register("k", op.id, op.text), text: op.text };
        if (op.note) repaired.note = op.note;
        return repaired;
      }
      case "question":
        // One closing question per board: a second one is dropped (it never opens a board of its own).
        if (b.question) return null;
        b.question = true;
        return { op: "question", text: op.text };
      case "underline": {
        const ref = normalizeRef(op.ref);
        if (!this.known(ref)) return null;
        const repaired: TableauOp = { op: "underline", ref, color: op.color, wavy: op.wavy };
        const word = op.word ? visibleText(op.word).trim() : "";
        const host = TABLE_REFS.has(ref) ? "" : (b.texts.get(ref) ?? "");
        if (word && !Array.from(word).some((ch) => TOKEN_CHARS.has(ch))) {
          const at = host.toLowerCase().indexOf(word.toLowerCase());
          if (at >= 0) repaired.word = host.slice(at, at + word.length);
        }
        return repaired;
      }
      case "circle": {
        const ref = normalizeRef(op.ref);
        return this.known(ref) ? { ...op, ref } : null;
      }
      case "highlight": {
        const ref = normalizeRef(op.ref);
        return this.known(ref) ? { op: "highlight", ref } : null;
      }
      case "box": {
        const ref = normalizeRef(op.ref);
        return this.known(ref) ? { op: "box", ref, color: op.color } : null;
      }
      case "arrow": {
        const from = normalizeRef(op.from);
        const to = normalizeRef(op.to);
        return from !== to && this.known(from) && this.known(to) ? { ...op, from, to } : null;
      }
      default:
        return null;
    }
  }
}

/* ───────────── answers (POST /api/tableau/question) ───────────── */

const answerLineZ = z.object({
  text: board(L.boardText),
  color: color("slate"),
  big: z.boolean().catch(false),
});
const graphZ = z.object(graphFields);

/** Repairs a question answer; null when there is nothing usable (no `say`, no line). */
export function repairAnswer(raw: unknown, question: string): TableauAnswer | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const say = cleanSpoken(record.say, L.answerSay);
  if (!say) return null;
  const lines = (Array.isArray(record.lines) ? record.lines : [])
    .map((line) => answerLineZ.safeParse(line))
    .flatMap((parsed) => (parsed.success ? [parsed.data] : []))
    .slice(0, L.answerLinesMax)
    .map((line) => (line.big ? line : { text: line.text, color: line.color }));
  if (lines.length === 0) return null;
  const q = clipBoardText(normalizeBoardText(typeof record.q === "string" && record.q.trim() ? record.q : question), L.answerQuestion);
  const answer: TableauAnswer = { q, say, lines };
  const graph = record.graph ? graphZ.safeParse(record.graph) : null;
  if (graph?.success) answer.graph = graph.data as TableauGraph;
  return answer;
}
