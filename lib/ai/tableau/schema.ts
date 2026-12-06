/**
 * Mode Tableau — validation and repair of what the model sends.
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
  TABLEAU_LIMITS as L,
  type TableauAnswer,
  type TableauBeat,
  type TableauColor,
  type TableauGraph,
  type TableauLanguage,
  type TableauOp,
  type TableauSketchLabel,
  type TableauSketchStroke,
  type TableauSketchWidth,
  type TableauStep,
} from "./types";
import { clipBoardText, clipPlainText, clipSpokenText, markupToPlain, normalizeBoardText, visibleText, TABLEAU_TOKENS } from "./text";
import { normalizeSketchPath, SKETCH_H, SKETCH_W } from "./sketch";

/* ───────────── provider-facing JSON Schemas ───────────── */

type JsonSchema = Record<string, unknown>;

const obj = (properties: Record<string, JsonSchema>): JsonSchema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const str: JsonSchema = { type: "string" };
const bool: JsonSchema = { type: "boolean" };
const oneOf = (...values: string[]): JsonSchema => ({ type: "string", enum: values });
const colorSchema = oneOf("slate", "blue", "red", "green", "orange", "purple");
const opName = (name: string): JsonSchema => oneOf(name);

const panSchema = obj({ label: str, under: str, color: colorSchema });
const curveSchema = obj({ label: str, color: colorSchema, shape: oneOf("rise", "plateau", "fall", "bell", "sigmoid", "u") });
const graphProps = { xLabel: str, yLabel: str, curves: { type: "array", items: curveSchema } };
const num: JsonSchema = { type: "number" };
const sketchStrokeSchema = obj({ d: str, color: colorSchema, width: oneOf("fine", "normal", "bold"), fill: bool, tip: bool });
const sketchLabelSchema = obj({ text: str, x: num, y: num, color: colorSchema, to: { anyOf: [obj({ x: num, y: num }), { type: "null" }] } });

const OP_SCHEMAS: JsonSchema[] = [
  obj({ op: opName("balance"), left: panSchema, right: panSchema }),
  obj({ op: opName("flow"), nodes: { type: "array", items: str }, loop: bool }),
  obj({ op: opName("graph"), ...graphProps }),
  obj({ op: opName("tilt"), side: oneOf("left", "right", "level"), strength: oneOf("slight", "strong") }),
  obj({ op: opName("line"), id: str, text: str, style: oneOf("title", "normal", "formula", "note"), color: colorSchema }),
  obj({ op: opName("table"), left: str, right: str }),
  obj({ op: opName("row"), id: str, col: oneOf("left", "right"), text: str, color: colorSchema }),
  obj({ op: opName("divider") }),
  obj({ op: opName("conclusion"), id: str, text: str, loop: bool }),
  obj({ op: opName("trap"), id: str, text: str }),
  obj({ op: opName("keypoint"), id: str, text: str, note: str }),
  obj({ op: opName("underline"), ref: str, word: str, color: colorSchema, wavy: bool }),
  obj({ op: opName("circle"), ref: str, color: colorSchema }),
  obj({ op: opName("highlight"), ref: str }),
  obj({ op: opName("arrow"), from: str, to: str, color: colorSchema }),
  obj({ op: opName("sketch"), title: str, strokes: { type: "array", items: sketchStrokeSchema }, labels: { type: "array", items: sketchLabelSchema } }),
];

/** Property order matters: the stream yields the header before the beats. */
export const TABLEAU_LESSON_JSON_SCHEMA: JsonSchema = obj({
  title: str,
  subtitle: str,
  outline: { type: "array", items: str },
  beats: {
    type: "array",
    items: obj({
      step: { type: "integer", enum: [0, 1, 2, 3] },
      say: str,
      ops: { type: "array", items: { anyOf: OP_SCHEMAS } },
    }),
  },
});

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
  const text = markupToPlain(raw)
    .replace(EMOJI, "")
    .replace(/\*\*|__|`+|^#+\s*/g, "")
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
const color = (fallback: TableauColor) => z.enum(["slate", "blue", "red", "green", "orange", "purple"]).catch(fallback);
const id = z.string().catch("");

/* ───────────── free drawings (sketch op) ───────────── */

const SKETCH_COLORS: readonly TableauColor[] = ["slate", "blue", "red", "green", "orange", "purple"];
const SKETCH_WIDTHS: readonly TableauSketchWidth[] = ["fine", "normal", "bold"];

function pick<T extends string>(raw: unknown, allowed: readonly T[], fallback: T): T {
  return typeof raw === "string" && (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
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
      fill: record.fill === true,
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

/* ───────────── zod op schemas (structure; the repairer adds the rules that need state) ───────────── */

const panZ = z.object({
  label: board(L.panLabel),
  under: optionalBoard(L.panUnder),
  color: z.enum(["slate", "blue", "red", "green", "orange", "purple"]).optional().catch(undefined),
});
const curveZ = z.object({
  label: optionalBoard(L.curveLabel),
  color: color("blue"),
  shape: z.enum(["rise", "plateau", "fall", "bell", "sigmoid", "u"]).catch("rise"),
});
const graphFields = {
  xLabel: optionalBoard(L.graphLabel),
  yLabel: optionalBoard(L.graphLabel),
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
    style: z.enum(["title", "normal", "formula", "note"]).catch("normal"),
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
    op: z.literal("underline"),
    ref: z.string(),
    word: optionalBoard(L.word).optional(),
    color: color("red"),
    wavy: z.boolean().catch(false),
  }),
  z.object({ op: z.literal("circle"), ref: z.string(), color: color("red") }),
  z.object({ op: z.literal("highlight"), ref: z.string() }),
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

/**
 * Repairs beats one at a time, in stream order. Keeps the state needed for
 * the rules that span beats: unique ids, refs to earlier ids only, one
 * visual in zone A, tilts only on a balance, zone B holding either one table
 * (≤ 4 rows per column) or up to two sketches, ≤ 5 lines, ≤ 3 traps, one
 * keypoint, monotonic steps, ≤ 9 beats per step, ≤ 30 beats.
 */
export class TableauLessonRepairer {
  private readonly texts = new Map<string, string>();
  private seq = 0;
  private visual: "balance" | "flow" | "graph" | "sketch" | null = null;
  /** Sketches drawn in zone B (side by side, in a lesson without a table). */
  private sketchesB = 0;
  private table = false;
  private rows = { left: 0, right: 0 };
  private lines = 0;
  private notes = 0;
  private divider = false;
  private conclusion = false;
  private traps = 0;
  private keypoint = false;
  private step: TableauStep = 0;
  private readonly perStep = [0, 0, 0, 0];
  private accepted = 0;

  constructor(private readonly header: TableauHeader) {}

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
    const ops: TableauOp[] = [];
    const prepend: TableauOp[] = [];
    // A lesson without a visual gets a flow of its outline once step 0 is over.
    const visualInBeat = candidates.some((op) => op.op === "balance" || op.op === "flow" || op.op === "graph" || op.op === "sketch");
    if (step >= 1 && !this.visual && !visualInBeat) {
      this.visual = "flow";
      prepend.push({ op: "flow", nodes: this.header.outline.map((name) => clipBoardText(normalizeBoardText(name), L.flowNode)), loop: false });
    }
    for (const candidate of candidates) {
      if (ops.length >= L.opsPerBeat) break;
      const accepted = this.accept(candidate, prepend);
      if (accepted) ops.push(accepted);
    }

    this.step = step;
    this.perStep[step] += 1;
    this.accepted += 1;
    return { step, say, ops: [...prepend, ...ops] };
  }

  private register(prefix: string, rawId: string, text: string): string {
    let id = normalizeId(rawId);
    if (!id || this.texts.has(id) || TABLE_REFS.has(id)) {
      do id = `${prefix}${++this.seq}`;
      while (this.texts.has(id));
    }
    this.texts.set(id, visibleText(text));
    return id;
  }

  private known(ref: string): boolean {
    return TABLE_REFS.has(ref) ? this.table : this.texts.has(ref);
  }

  /** Applies the cross-beat rules to one structurally valid op. */
  private accept(op: TableauOp, prepend: TableauOp[]): TableauOp | null {
    switch (op.op) {
      case "balance":
      case "flow":
      case "graph":
        if (this.visual) return null;
        this.visual = op.op;
        return op;
      case "sketch":
        if (!this.visual) {
          this.visual = "sketch";
          return { ...op, slot: "a" };
        }
        // Zone B holds two drawings side by side, in a lesson without a table.
        if (this.table || this.sketchesB >= 2) return null;
        this.sketchesB += 1;
        return { ...op, slot: this.sketchesB === 1 ? "left" : "right" };
      case "tilt":
        return this.visual === "balance" ? op : null;
      case "line": {
        if (op.style === "note") {
          if (this.notes >= 2) return null;
          this.notes += 1;
        } else {
          if (this.lines >= L.linesMax) return null;
          this.lines += 1;
        }
        return { ...op, id: this.register("l", op.id, op.text) };
      }
      case "table":
        if (this.table || this.sketchesB > 0) return null;
        this.table = true;
        return op;
      case "row": {
        // Zone B already holds drawings: no table can join them.
        if (this.sketchesB > 0 || this.rows[op.col] >= L.rowsPerColumn) return null;
        if (!this.table) {
          // Rows without a frame: draw the table with the mechanism steps as headers.
          this.table = true;
          prepend.push({
            op: "table",
            left: clipBoardText(normalizeBoardText(this.header.outline[1]), L.header),
            right: clipBoardText(normalizeBoardText(this.header.outline[2]), L.header),
          });
        }
        this.rows[op.col] += 1;
        return { ...op, id: this.register("r", op.id, op.text) };
      }
      case "divider":
        if (!this.table || this.divider) return null;
        this.divider = true;
        return op;
      case "conclusion":
        if (this.conclusion) return null;
        this.conclusion = true;
        return { ...op, id: this.register("c", op.id, op.text) };
      case "trap":
        // Zone C holds 3 traps above the keypoint, or 2 once the keypoint is drawn.
        if (this.traps >= L.trapsMax || (this.keypoint && this.traps >= 2)) return null;
        this.traps += 1;
        return { ...op, id: this.register("t", op.id, op.text) };
      case "keypoint": {
        if (this.keypoint) return null;
        this.keypoint = true;
        const repaired: TableauOp = { op: "keypoint", id: this.register("k", op.id, op.text), text: op.text };
        if (op.note) repaired.note = op.note;
        return repaired;
      }
      case "underline": {
        const ref = normalizeRef(op.ref);
        if (!this.known(ref)) return null;
        const repaired: TableauOp = { op: "underline", ref, color: op.color, wavy: op.wavy };
        const word = op.word ? visibleText(op.word).trim() : "";
        const host = TABLE_REFS.has(ref) ? "" : (this.texts.get(ref) ?? "");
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
