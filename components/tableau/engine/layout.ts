import { RG, type Rect } from "./camera";
import { visibleLength, visibleText } from "@/lib/ai/tableau/text";
import { TABLEAU_LIMITS, type TableauBeat, type TableauColor, type TableauGraph, type TableauLineStyle, type TableauOp, type TableauPan, type TableauPlateName, type TableauSketchLabel, type TableauTraceKind } from "@/lib/ai/tableau/types";
import { SKETCH_H, SKETCH_W, type SketchFrame } from "@/lib/ai/tableau/sketch";
import { PLATES } from "@/lib/ai/tableau/plates";
import { TRACES } from "@/lib/ai/tableau/traces";
import { cropFrame, MarginLabels, pathsBox, planCascade, planCycle, planTree, spotTokens, TraceLabels, worldBox, type Box, type FigureItem, type LabelRect, type Spot } from "./figures";

/**
 * Deterministic placement of the semantic ops on the prototype's zone grid
 * (world units). The AI never sends coordinates.
 *
 *  Zone A (y 30–450): the visual on the left (x 120–800), a text column at
 *    x 880 stacked by text size, its glyphs ending by y 430.
 *  Zone B (y 450–900): the table — headers at y 506, rule at 530, divider at
 *    x 800, rows at x 125 / 825 from y 594, a centred conclusion ≈ y 862.
 *  Zone C (y 900–1140): traps at x 110 from y 946, the golden rule (keypoint)
 *    in its yellow box under them, centred on x 800.
 *  Zone D (y 1160–1290): the closing question in its box. Above zone A, the
 *    lesson's title band (first board).
 *
 * Text that would overflow its zone closes its gaps, then shrinks (never
 * below 24), looking ahead over every beat received so far — and, while the
 * lesson streams, keeping room for what may still come (one more column note;
 * the rows each table column may still get and a conclusion). Glyph extents
 * (superscripts, subscripts) are measured, so stacked lines never touch.
 * Planning a beat commits its positions, so a fast-forward rebuild replays
 * the same layout.
 */

/** Width and final size of a text, and how far its glyphs reach above / below the baseline. */
export type Measure = (src: string, size: number, maxW?: number) => { w: number; s: number; asc?: number; desc?: number };

export interface TextPlan {
  id: string | null;
  x: number;
  y: number;
  size: number;
  color: TableauColor;
  anchor: "start" | "middle" | "end";
  maxW?: number;
  src: string;
}

export interface FlowNodePlan {
  rect: Rect;
  text: TextPlan;
}

export interface GraphGeom {
  ox: number;
  oy: number;
  xLen: number;
  yLen: number;
  curveW: number;
  curveH: number;
  labelMaxW: number;
}

/** A numbered disc: a step line's number, or a sketch label "1"–"9" set on the drawing. */
export interface Badge {
  n: number;
  cx: number;
  cy: number;
  r: number;
  color: TableauColor;
}

/** The drawn light bulb before « Règle d'or » (its box: x, baseline y, size s). */
export interface IconPlan {
  x: number;
  y: number;
  s: number;
}

export type Placed =
  | { kind: "balance"; left: TableauPan; right: TableauPan }
  | { kind: "flow"; nodes: FlowNodePlan[]; loop: boolean }
  | { kind: "graph"; graph: TableauGraph; geom: GraphGeom }
  | { kind: "tilt"; angle: number; dur: number }
  | { kind: "text"; text: TextPlan; extend: [number, number] | null; badge?: Badge | null; mark?: "sky" | null }
  | { kind: "table"; h1: string; h2: string; yBot: number }
  | { kind: "hline"; y: number }
  | { kind: "conclusion"; text: TextPlan; loop: boolean }
  | { kind: "keypoint"; text: TextPlan; note: TextPlan | null; label: TextPlan; icon: IconPlan; box: Rect }
  | { kind: "question"; text: TextPlan; label: TextPlan; box: Rect; hint: { x: number; y: number; text: string }; plain: string }
  | { kind: "titleband"; title: TextPlan; subtitle: TextPlan | null }
  | { kind: "underline"; ref: string; word: string | null; color: TableauColor; wavy: boolean }
  | { kind: "circle"; ref: string; color: TableauColor }
  | { kind: "highlight"; ref: string }
  | { kind: "box"; ref: string; color: TableauColor }
  | { kind: "arrow"; from: string; to: string; color: TableauColor }
  | { kind: "sketch"; frame: SketchFrame; strokes: SketchOp["strokes"]; title: TextPlan | null; labels: SketchLabelPlan[]; spots: Spot[] }
  | { kind: "trace"; d: string; color: TableauColor; title: TextPlan | null; axes: TraceAxes | null; refs: Seg[]; spots: Spot[] }
  | { kind: "pin"; label: SketchLabelPlan; spots: Spot[] }
  | { kind: "figure"; items: FigureItem[]; spots: Spot[] };

/** A straight segment (x1, y1, x2, y2), world units. */
export type Seg = [number, number, number, number];
/** A trace's axes: both arrows, the tick marks, the tick values and the axis names. */
export interface TraceAxes {
  x: Seg;
  y: Seg;
  marks: Seg[];
  texts: TextPlan[];
}

export interface BeatPlan {
  placed: Placed[];
  /** Vertical centres (world units) of everything the beat draws or points at. */
  centers: number[];
  /** Only the keypoint (and marks on it): the camera zooms to zone C. */
  keypointOnly: boolean;
  /** Only the closing question: the camera frames zones C and D. */
  questionOnly: boolean;
}

/** Visual extents used by the camera rule (centres, not boxes: a note touching y 450 stays in zone A). */
const VISUAL_CENTER = 275;
const BASE_REGIONS: Rect[] = [RG.A, RG.AB, RG.AB, RG.BC];
/** Candidate regions from the smallest to the largest. */
const REGION_ORDER: Rect[] = [RG.T, RG.C, RG.A, RG.B, RG.CD, RG.TA, RG.BC, RG.BCD, RG.AB, RG.ALL];

export function baseRegion(step: number): Rect {
  return BASE_REGIONS[Math.max(0, Math.min(3, step))];
}

/** The smallest predefined region containing the step's base region and every centre. */
export function regionFor(step: number, centers: number[]): Rect {
  const base = baseRegion(step);
  if (!centers.length) return base;
  const top = Math.min(base.y, ...centers);
  const bottom = Math.max(base.y + base.h, ...centers);
  for (const r of REGION_ORDER) if (r.y <= top && r.y + r.h >= bottom) return r;
  return RG.ALL;
}

/** The smallest predefined region containing every centre: a chapter's later boards are framed by what they hold. */
export function regionOf(centers: number[]): Rect {
  if (!centers.length) return RG.ALL;
  const top = Math.min(...centers);
  const bottom = Math.max(...centers);
  for (const r of REGION_ORDER) if (r.y <= top && r.y + r.h >= bottom) return r;
  return RG.ALL;
}

/** The hand font's cell per unit of size, when a measure gives no glyph extents. */
const ASCENT = 0.93;
const DESCENT = 0.3;
/** Least whitespace between the glyphs of two stacked lines. */
const GLYPH_CLEAR = 8;
/** Text never shrinks below this to fit its zone. */
const MIN_TEXT = 24;
/** How far a subscript's glyphs reach below the baseline, per unit of size. */
const SUB_DESCENT = 0.444;

// Zone A text column.
const COL_X = 880;
const COL_MAXW = 670;
const COL_TOP = 112;
/** Lowest point of the column's glyphs: a mark under the last line still fits in zone A. */
const COL_BOTTOM = 430;
/** Whitespace between two column lines (bottom of one to the top of the next), as in the prototype. */
const COL_GAP = 34;
/** A line continuing the title it follows in the same beat hugs it (prototype: « IC = … » then « … ou au prix de … »)… */
const COL_GAP_SUB = 23;
/** …and that two-line block is set apart from the next line. */
const COL_GAP_AFTER_BLOCK = 45;
/** A crowded column closes its gaps down to this before its text shrinks. */
const COL_GAP_MIN = 14;
/** A key formula is written big when it fits the column so, else at the size of a written equation (prototype: « Qc = VES × FC » 56, the acid–base equation 35). */
const FORMULA_BIG = 56;
const FORMULA_LONG = 36;
const CAPTION_SLOT = { x: 120, y: 72, size: 36, maxW: 680 };
/** A step line starts after its numbered disc: indent and disc radius per unit of size. */
const STEP_INDENT = 1.5;
const STEP_R = 0.55;
/** The lesson's title band, above zone A: the title (pastel sage marker) and its subtitle, centred. */
const TITLE_BAND = { x: 800, y: -48, size: 58, maxW: 1320, subY: 8, subSize: 30, subMaxW: 1200 };

/**
 * Free drawings (sketch op): the model's 200 × 100 canvas scaled into zone A's visual slot (left of the column,
 * under the caption), or into one half of zone B in a lesson without a table (title above, the conclusion's
 * line still free below). `span` keeps the labels inside their zone; `center` feeds the camera rule.
 */
type SketchOp = Extract<TableauOp, { op: "sketch" }>;
type SketchSlot = NonNullable<SketchOp["slot"]>;
export interface SketchLabelPlan {
  text: TextPlan;
  /** Leader line from the label to the point it names. */
  leader: [number, number, number, number] | null;
  /** A label "1"–"9": a numbered disc on the drawing instead of handwriting. */
  badge: Badge | null;
  /** A label wrapped on two lines: the lines after the first. */
  more?: TextPlan[];
  /** The leader ends on a dot (a pin on a plate or a trace) rather than an arrow head. */
  dot?: boolean;
}

/** The board's own words: the golden rule's label, the closing question's, and the hint under it. */
export interface LayoutLabels {
  rule: string;
  question: string;
  answer: string;
}
interface SlotDef {
  frame: SketchFrame;
  span: [number, number];
  label: number;
  center: number;
}
const SKETCH_SLOTS: Record<SketchSlot, SlotDef> = {
  a: { frame: { x: 118, y: 96, s: 3.36 }, span: [100, 850], label: 25, center: VISUAL_CENTER },
  left: { frame: { x: 152, y: 508, s: 3 }, span: [110, 790], label: 23, center: 658 },
  right: { frame: { x: 848, y: 508, s: 3 }, span: [810, 1495], label: 23, center: 658 },
};
const SKETCH_TITLE_Y = 492;
const SKETCH_LABEL_MAXW = 250;
/** A sketch label that is a single digit becomes a numbered disc of this radius per unit of label size. */
const BADGE_TEXT = /^\s*[1-9]\s*$/;
const BADGE_R = 0.62;

/**
 * Tableau Live 2.0: the drawings the board draws itself sit in the same slots as a sketch. A plate or a trace
 * is remembered by id until the board is wiped: its pins are laid out around it as they come.
 */
type DrawingOp = Extract<TableauOp, { op: "plate" | "trace" | "tree" | "cascade" | "cycle" }>;
type DrawingPlan =
  | { kind: "plate"; name: TableauPlateName; frame: SketchFrame; labels: MarginLabels; center: number }
  | { kind: "trace"; trace: TableauTraceKind; frame: SketchFrame; labels: TraceLabels; center: number };
/** Tick values and axis names on a trace. */
const TRACE_TEXT = 23;

function slotOf(slot: unknown): { name: SketchSlot; def: SlotDef } {
  const name: SketchSlot = slot === "left" || slot === "right" ? slot : "a";
  return { name, def: SKETCH_SLOTS[name] };
}

/** Where labels may go around a drawing (y): under zone A's caption, or under the title over a half of zone B. */
function labelRange(name: SketchSlot, slot: SlotDef, below: number): [number, number] {
  return [slot.frame.y + (name === "a" ? -4 : 6), slot.frame.y + SKETCH_H * slot.frame.s + below];
}

const PLATE_BOXES = new Map<TableauPlateName, Box>();
/** A plate's extent on the canvas. */
function plateBox(name: TableauPlateName): Box {
  let box = PLATE_BOXES.get(name);
  if (!box) {
    box = pathsBox(PLATES[name].strokes) ?? { x0: 56, y0: 6, x1: 144, y1: 94 };
    PLATE_BOXES.set(name, box);
  }
  return box;
}

/** A trace's frame: with axes, a little smaller and moved right so that its tick values fit left of its axis. */
function traceFrame(f: SketchFrame, axes: boolean): SketchFrame {
  return axes ? { x: f.x + 13 * f.s, y: f.y + 3 * f.s, s: f.s * 0.92 } : { x: f.x + 4 * f.s, y: f.y, s: f.s * 0.96 };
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

// Zone B table.
const ROW_X = { left: 125, right: 825 } as const;
const ROW_TOP = 594;
const ROW_MAXW = 650;
/** Lowest box bottom (y + 0.2 × size) of the last row or the conclusion: a circle or an underline under it stays in zone B. */
const ZONE_B_BOTTOM = 884;
/** The conclusion (prototype): size 35, baseline 862 or 108 below the last row. */
const CONCL_SIZE = 35;
const CONCL_Y = 862;
const CONCL_GAP = 108;
/** The divider's continuation strokes reach 36 below a row, and no lower than this. */
const DIVIDER_END_MAX = 896;
const ROW_LADDER: { size: number; step: number }[] = [
  { size: 31, step: 80 },
  { size: 30, step: 76 },
  { size: 29, step: 74 },
  { size: 28, step: 70 },
  { size: 27, step: 66 },
  { size: 26, step: 62 },
  { size: 25, step: 58 },
  { size: 24, step: 54 },
];

// Zone C.
const TRAP_X = 110;
const TRAP_MAXW = 1380;
/** Two traps above the keypoint (prototype), or three on a tighter grid so the keypoint keeps its size. */
const TRAP_GRID = { top: 946, step: 48, size: 30 };
const TRAP_GRID_THREE = { top: 938, step: 42, size: 27 };
/** The golden rule: its baseline, natural size and widest text; its box ends by ZONE_C_BOTTOM. */
const KEY_Y = 1088;
const KEY_SIZE = 54;
const KEY_MAXW = 1000;
const ZONE_C_BOTTOM = 1140;
/** Its box: padding around the glyphs, and the band it spans (x). */
const KEY_PAD = { x: 24, top: 14, bottom: 14 };
const BOX_LEFT = 118;
const BOX_RIGHT = 1482;
const ZONE_CENTER = 800;
/** Zone D: the closing question's baseline and size, inside its box. */
const QUESTION = { y: 1224, size: 34, pad: { x: 26, top: 16, bottom: 16 } };

/** A column line before its vertical fit: its size after the width fit, and its glyph extents per unit of size. */
interface ColLine {
  style: TableauLineStyle;
  beat: number;
  natural: number;
  size: number;
  ascR: number;
  descR: number;
}

/** A placed column line: baseline, size, glyph descent, and whether it closed a title + continuation block. */
interface ColPlaced {
  y: number;
  s: number;
  desc: number;
  style: TableauLineStyle;
  beat: number;
  block: boolean;
}

/** The largest k in [0, 1] with ok(k), given ok(0) (ok is monotonic). */
function largest(ok: (k: number) => boolean): number {
  let lo = 0;
  let hi = 1;
  if (ok(hi)) return hi;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Gaps close first (gapK from 1 towards 0), then text shrinks (sizeK), until bottom(gapK, sizeK) ≤ limit; both 0 if even that overflows. */
function squeeze(bottom: (gapK: number, sizeK: number) => number, limit: number): { gapK: number; sizeK: number } {
  if (bottom(1, 1) <= limit) return { gapK: 1, sizeK: 1 };
  if (bottom(0, 1) <= limit) return { gapK: largest((k) => bottom(k, 1) <= limit), sizeK: 1 };
  return { gapK: 0, sizeK: bottom(0, 0) <= limit ? largest((k) => bottom(0, k) <= limit) : 0 };
}

interface TablePlan {
  before: { size: number; step: number };
  after: { size: number; step: number };
  /** Scale of the divider and conclusion gaps (44 above, 60 below, 108 to the conclusion): 1 from size 30 up. */
  gap: number;
  yBot: number;
}

/** The sizes of a table whose rows are not all known yet. */
const STREAMING_TABLE: TablePlan = { before: ROW_LADDER[1], after: ROW_LADDER[2], gap: 1, yBot: 800 };

/** A table op still to place: received, or room kept for it while the lesson streams. */
type TableItem = { op: "row"; col: "left" | "right" } | { op: "divider" } | { op: "conclusion" };

interface TableCounts {
  before: { left: number; right: number };
  after: { left: number; right: number };
  divider: boolean;
  conclusion: boolean;
}

function lastRowY(plan: Omit<TablePlan, "yBot">, counts: TableCounts): number {
  const nb = Math.max(counts.before.left, counts.before.right);
  const na = Math.max(counts.after.left, counts.after.right);
  let y = ROW_TOP + Math.max(0, nb - 1) * plan.before.step;
  if (counts.divider) {
    const dividerY = (nb ? y : 530) + 44 * plan.gap;
    y = na ? dividerY + 60 * plan.gap + (na - 1) * plan.after.step : dividerY;
  }
  return y;
}

function planTable(counts: TableCounts, complete: boolean): TablePlan {
  if (!complete) {
    // Rows still streaming: the compact sizes (each table op then fits what may still come, see fitTable), and the
    // divider grows with continuation strokes if needed.
    return STREAMING_TABLE;
  }
  const nb = Math.max(counts.before.left, counts.before.right);
  const roomy = !counts.divider && nb <= 3;
  for (let i = roomy ? 0 : 1; i < ROW_LADDER.length; i++) {
    const before = ROW_LADDER[i];
    const after = ROW_LADDER[Math.min(ROW_LADDER.length - 1, counts.divider ? i + 1 : i)];
    const plan = { before, after, gap: Math.min(1, before.size / 30) };
    const last = lastRowY(plan, counts);
    const bottom = counts.conclusion ? Math.max(862, last + 108 * plan.gap) + 7 : last + 0.2 * after.size;
    if (bottom <= ZONE_B_BOTTOM || i === ROW_LADDER.length - 1) return { ...plan, yBot: Math.max(800, last + 36) };
  }
  return STREAMING_TABLE;
}

/** Tilt angles: strong 12° (14° after a slight tilt the same way), slight 2.5° (4° right after a strong one in the same beat). */
function tiltAngle(op: Extract<TableauOp, { op: "tilt" }>, last: { angle: number; strength: string } | null, strongThisBeat: boolean): number {
  if (op.side === "level") return 0;
  const sign = op.side === "left" ? -1 : 1;
  if (op.strength === "strong") {
    const lastSlightSameSide = last !== null && last.strength === "slight" && Math.sign(last.angle) === sign;
    return sign * (lastSlightSameSide ? 14 : 12);
  }
  return sign * (strongThisBeat ? 4 : 2.5);
}

export const LESSON_GRAPH: GraphGeom = { ox: 200, oy: 395, xLen: 540, yLen: 270, curveW: 392, curveH: 220, labelMaxW: 170 };
export const QA_GRAPH: GraphGeom = { ox: 1770, oy: 700, xLen: 420, yLen: 250, curveW: 387, curveH: 198, labelMaxW: 300 };

export class BoardLayout {
  /** The last column line. */
  private colPrev: ColPlaced | null = null;
  private captionUsed = false;
  private lastTilt: { angle: number; strength: string } | null = null;
  private table: TablePlan | null = null;
  private tableBottomDrawn = 0;
  private rows = { left: null as number | null, right: null as number | null };
  private afterDivider = { left: false, right: false };
  private dividerY: number | null = null;
  /** Size of each column's last row, and how many rows each column has. */
  private rowSizes = { left: 0, right: 0 };
  private rowCounts = { left: 0, right: 0 };
  private conclusionPlaced = false;
  private traps = 0;
  private trapGrid: { top: number; step: number; size: number } | null = null;
  /** Lowest glyph point of the traps so far. */
  private trapLow: number | null = null;
  /** Planned vertical centre of each id (for the camera and for refs drawn in the same beat). */
  private readonly centersById = new Map<string, number>();
  /** Measures by text, size and width (planning looks ahead over the same lines again and again). */
  private readonly measures = new Map<string, ReturnType<Measure>>();
  /** Step lines numbered so far on this board. */
  private steps = 0;
  /** The plates and traces of this board, by id. */
  private readonly drawings = new Map<string, DrawingPlan>();
  /** The cached measure, for the figure planners. */
  private readonly fit: Measure = (src, size, maxW) => this.measured(src, size, maxW);

  constructor(
    private readonly measure: Measure,
    private readonly labels: LayoutLabels
  ) {}

  reset(): void {
    this.colPrev = null;
    this.captionUsed = false;
    this.lastTilt = null;
    this.table = null;
    this.tableBottomDrawn = 0;
    this.rows = { left: null, right: null };
    this.afterDivider = { left: false, right: false };
    this.dividerY = null;
    this.rowSizes = { left: 0, right: 0 };
    this.rowCounts = { left: 0, right: 0 };
    this.conclusionPlaced = false;
    this.traps = 0;
    this.trapGrid = null;
    this.trapLow = null;
    this.steps = 0;
    this.centersById.clear();
    this.drawings.clear();
  }

  private measured(src: string, size: number, maxW?: number): ReturnType<Measure> {
    const key = `${size}|${maxW ?? ""}|${src}`;
    let m = this.measures.get(key);
    if (!m) {
      m = this.measure(src, size, maxW);
      this.measures.set(key, m);
    }
    return m;
  }

  /**
   * Plans one beat. `beats` / `index` give the look-ahead over everything
   * received so far (the table sizes); `complete` says whether the table's
   * rows can no longer change (a later step arrived, or the stream ended).
   * A lesson on several boards (Cours au Tableau Live) is planned board by
   * board: the look-ahead stops at the board's last beat, a board is complete
   * once the next one has begun, and the runner resets the layout when it
   * wipes the board.
   */
  planBeat(beats: TableauBeat[], index: number, complete: (fromIndex: number) => boolean): BeatPlan {
    const board = beats[index].board ?? 0;
    let start = index;
    while (start > 0 && (beats[start - 1].board ?? 0) === board) start -= 1;
    let end = index + 1;
    while (end < beats.length && (beats[end].board ?? 0) === board) end += 1;
    if (start === 0 && end === beats.length) return this.planBoard(beats, index, complete);
    const closed = end < beats.length;
    return this.planBoard(beats.slice(start, end), index - start, (from) => closed || complete(from + start));
  }

  private planBoard(beats: TableauBeat[], index: number, complete: (fromIndex: number) => boolean): BeatPlan {
    const beat = beats[index];
    const placed: Placed[] = [];
    const centers: number[] = [];
    let strongThisBeat = false;
    let keypointOnly = beat.ops.length > 0;
    let questionOnly = beat.ops.length > 0;
    const keypointIds = new Set<string>();
    for (const op of beat.ops) {
      if (op.op !== "question") questionOnly = false;
      if (op.op === "keypoint") keypointIds.add(op.id);
      const marksKeypoint = (op.op === "highlight" || op.op === "underline" || op.op === "circle" || op.op === "box") && keypointIds.has(op.ref);
      if (op.op !== "keypoint" && !marksKeypoint) keypointOnly = false;
      switch (op.op) {
        case "balance":
          placed.push({ kind: "balance", left: op.left, right: op.right });
          centers.push(VISUAL_CENTER);
          break;
        case "flow":
          placed.push(this.planFlow(op.nodes, op.loop));
          centers.push(VISUAL_CENTER);
          break;
        case "graph":
          placed.push({ kind: "graph", graph: { xLabel: op.xLabel, yLabel: op.yLabel, curves: op.curves }, geom: LESSON_GRAPH });
          centers.push(VISUAL_CENTER);
          break;
        case "tilt": {
          const angle = tiltAngle(op, this.lastTilt, strongThisBeat);
          const tiltsInBeat = beat.ops.filter((o) => o.op === "tilt").length;
          const firstOfTwo = tiltsInBeat > 1 && beat.ops.findIndex((o) => o.op === "tilt") === beat.ops.indexOf(op);
          placed.push({ kind: "tilt", angle, dur: firstOfTwo ? 1.3 : 1.9 });
          if (op.side !== "level" && op.strength === "strong") strongThisBeat = true;
          this.lastTilt = { angle, strength: op.side === "level" ? "level" : op.strength };
          centers.push(VISUAL_CENTER);
          break;
        }
        case "line": {
          const { text, badge } = this.planLine(op, beats, index, complete(index));
          placed.push({ kind: "text", text, extend: null, badge, mark: op.style === "title" && text.x === COL_X ? "sky" : null });
          this.track(op.id, text, centers);
          break;
        }
        case "table": {
          this.table = planTable(this.countTable(beats, index), complete(index));
          this.tableBottomDrawn = this.table.yBot;
          placed.push({ kind: "table", h1: op.left, h2: op.right, yBot: this.table.yBot });
          const headerCenter = 506 - 0.3 * 37;
          this.centersById.set("table:left", headerCenter);
          this.centersById.set("table:right", headerCenter);
          centers.push(headerCenter, (464 + this.table.yBot) / 2);
          break;
        }
        case "row": {
          const { text, extend } = this.planRow(op, beats, index, complete(index));
          placed.push({ kind: "text", text, extend });
          this.track(op.id, text, centers);
          break;
        }
        case "divider": {
          const y = this.planDivider(op, beats, index, complete(index));
          placed.push({ kind: "hline", y });
          centers.push(y);
          break;
        }
        case "conclusion": {
          const text = this.planConclusion(op, beats, index, complete(index));
          placed.push({ kind: "conclusion", text, loop: op.loop });
          this.track(op.id, text, centers);
          break;
        }
        case "trap": {
          const text = this.planTrap(op, beats, index);
          placed.push({ kind: "text", text, extend: null });
          this.track(op.id, text, centers);
          break;
        }
        case "keypoint": {
          const plan = this.planKeypoint(op);
          placed.push(plan);
          this.track(op.id, plan.text, centers);
          break;
        }
        case "underline":
          placed.push({ kind: "underline", ref: op.ref, word: op.word ? op.word : null, color: op.color, wavy: op.wavy });
          this.trackRef(op.ref, centers);
          break;
        case "circle":
          placed.push({ kind: "circle", ref: op.ref, color: op.color });
          this.trackRef(op.ref, centers);
          break;
        case "highlight":
          placed.push({ kind: "highlight", ref: op.ref });
          this.trackRef(op.ref, centers);
          break;
        case "box":
          placed.push({ kind: "box", ref: op.ref, color: op.color });
          this.trackRef(op.ref, centers);
          break;
        case "arrow":
          placed.push({ kind: "arrow", from: op.from, to: op.to, color: op.color });
          this.trackRef(op.from, centers);
          this.trackRef(op.to, centers);
          break;
        case "question": {
          const plan = this.planQuestion(op.text);
          placed.push(plan);
          centers.push(plan.box.y + plan.box.h / 2);
          break;
        }
        case "sketch":
          placed.push(this.planSketch(op));
          centers.push(SKETCH_SLOTS[op.slot ?? "a"].center);
          break;
        case "plate":
        case "trace":
        case "tree":
        case "cascade":
        case "cycle": {
          const plan = this.planDrawing(op);
          if (plan) {
            placed.push(plan);
            centers.push(slotOf(op.slot).def.center);
          }
          break;
        }
        case "pin":
        case "reveal": {
          const plan = op.op === "pin" ? this.planPin(op) : this.planReveal(op);
          if (plan) {
            placed.push(plan.placed);
            centers.push(plan.center);
          }
          break;
        }
      }
    }
    return { placed, centers, keypointOnly, questionOnly };
  }

  /** The lesson's title band (first board, written over the first beat): the title, then its subtitle. */
  planTitle(title: string, subtitle: string): Extract<Placed, { kind: "titleband" }> {
    const T = TITLE_BAND;
    const m = this.measured(title, T.size, T.maxW);
    const sub = subtitle.trim();
    return {
      kind: "titleband",
      title: { id: null, x: T.x, y: T.y, size: m.s, color: "slate", anchor: "middle", maxW: T.maxW, src: title },
      subtitle: sub ? { id: null, x: T.x, y: T.subY, size: T.subSize, color: "indigo", anchor: "middle", maxW: T.subMaxW, src: sub } : null,
    };
  }

  private track(id: string, text: TextPlan, centers: number[]): void {
    const c = text.y - 0.3 * text.size;
    this.centersById.set(id, c);
    centers.push(c);
  }

  private trackRef(ref: string, centers: number[]): void {
    const c = this.centersById.get(ref);
    if (c !== undefined) centers.push(c);
  }

  /** A drawing's title: over its half of zone B, or in zone A's caption slot while still free. */
  private drawingTitle(title: string, name: SketchSlot, slot: SlotDef): TextPlan | null {
    if (!title) return null;
    const { frame } = slot;
    const width = SKETCH_W * frame.s;
    if (name !== "a") return { id: null, x: frame.x + width / 2, y: SKETCH_TITLE_Y, size: 30, color: "slate", anchor: "middle", maxW: width, src: title };
    if (this.captionUsed) return null;
    this.captionUsed = true;
    return { id: null, x: CAPTION_SLOT.x, y: CAPTION_SLOT.y, size: CAPTION_SLOT.size, color: "slate", anchor: "start", maxW: CAPTION_SLOT.maxW, src: title };
  }

  /**
   * Labels written where the model put them on its canvas (seen through `frame`), kept inside the slot and
   * never over one another, with the box each one takes.
   */
  private canvasLabels(labels: TableauSketchLabel[], slot: SlotDef, frame: SketchFrame): { plans: SketchLabelPlan[]; rects: LabelRect[] } {
    const top = slot.frame.y;
    const bottom = slot.frame.y + SKETCH_H * slot.frame.s + 12;
    const items = labels.map((label) => {
      const m = this.measured(label.text, slot.label, SKETCH_LABEL_MAXW);
      const w = BADGE_TEXT.test(label.text) ? 2 * BADGE_R * slot.label : Math.min(m.w, SKETCH_LABEL_MAXW);
      const x = Math.max(slot.span[0], Math.min(frame.x + label.x * frame.s, slot.span[1] - w));
      const y = Math.max(top + 0.9 * m.s, Math.min(frame.y + label.y * frame.s, bottom));
      return { label, x, y, w, s: m.s };
    });
    // Labels never write over one another: one that would goes just below the other (above it, at the bottom of the zone).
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
      const text: TextPlan = { id: null, x, y, size: slot.label, color: label.color, anchor: "start", maxW: SKETCH_LABEL_MAXW, src: label.text };
      const badge: Badge | null = BADGE_TEXT.test(label.text) ? { n: Number(label.text.trim()), cx: x + BADGE_R * slot.label, cy: y - 0.35 * slot.label, r: BADGE_R * slot.label, color: label.color } : null;
      let leader: SketchLabelPlan["leader"] = null;
      if (label.to) {
        const tx = frame.x + label.to.x * frame.s;
        const ty = frame.y + label.to.y * frame.s;
        if (badge) {
          // From the disc's rim, towards the point.
          const d = Math.hypot(tx - badge.cx, ty - badge.cy);
          if (d >= badge.r + 14) leader = [badge.cx + ((tx - badge.cx) / d) * badge.r, badge.cy + ((ty - badge.cy) / d) * badge.r, tx, ty];
        } else {
          // From the side of the label that faces the point.
          const bx = Math.max(x - 6, Math.min(tx, x + w + 6));
          const by = Math.max(y - 0.85 * s, Math.min(ty, y + 0.3 * s));
          if (Math.hypot(tx - bx, ty - by) >= 14) leader = [bx, by, tx, ty];
        }
      }
      return { text, leader, badge };
    });
    const rects = items.map(({ x, y, w, s }): LabelRect => ({ top: y - 0.95 * s, bottom: y + 0.3 * s, left: x, right: x + w }));
    return { plans, rects };
  }

  /**
   * A free drawing (sketch v2): its title (zone A: the caption slot, while still free); the drawing centred
   * and enlarged when it leaves its canvas half empty; the names written on it and the numbered discs where
   * the model put them, every other label in a margin beside the drawing, level with the point it names. A
   * wide drawing keeps the model's own placement, as before.
   */
  private planSketch(op: SketchOp): Placed {
    const { name, def: slot } = slotOf(op.slot);
    const strokes = op.strokes ?? [];
    const labels = op.labels ?? [];
    const title = this.drawingTitle(op.title ?? "", name, slot);
    const box = pathsBox(strokes);
    const frame = cropFrame(box, slot.frame);
    const spotsOf = (plans: (SketchLabelPlan | undefined)[]): Spot[] =>
      labels.flatMap((label, i) => {
        const plan = plans[i];
        const spot = plan ? labelSpot(label.text, plan) : null;
        return spot ? [spot] : [];
      });
    if (!frame || !box) {
      const { plans } = this.canvasLabels(labels, slot, slot.frame);
      return { kind: "sketch", frame: slot.frame, strokes, title, labels: plans, spots: spotsOf(plans) };
    }
    const margins = new MarginLabels(this.fit, worldBox(box, frame), slot.span, labelRange(name, slot, 8), slot.label);
    const onDrawing = (l: TableauSketchLabel): boolean => BADGE_TEXT.test(l.text) || (!l.to && l.x >= box.x0 - 4 && l.x <= box.x1 + 4 && l.y >= box.y0 - 4 && l.y <= box.y1 + 4);
    const planned = new Map<TableauSketchLabel, SketchLabelPlan>();
    const kept = labels.filter(onDrawing);
    const own = this.canvasLabels(kept, slot, frame);
    kept.forEach((label, i) => {
      planned.set(label, own.plans[i]);
      margins.reserve(own.rects[i]);
    });
    const left: TableauSketchLabel[] = [];
    for (const label of labels) {
      if (planned.has(label)) continue;
      const p = label.to ?? label;
      const plan = margins.place(label.text, { x: frame.x + p.x * frame.s, y: frame.y + p.y * frame.s }, label.color, label.to ? "arrow" : "none");
      if (plan) planned.set(label, plan);
      else left.push(label);
    }
    const rest = this.canvasLabels(left, slot, frame);
    left.forEach((label, i) => planned.set(label, rest.plans[i]));
    const plans = labels.map((label) => planned.get(label));
    return { kind: "sketch", frame, strokes, title, labels: plans.filter((x): x is SketchLabelPlan => Boolean(x)), spots: spotsOf(plans) };
  }

  /** Tableau Live 2.0: a plate, a trace or a figure, in its slot. */
  private planDrawing(op: DrawingOp): Placed | null {
    const { name, def: slot } = slotOf(op.slot);
    switch (op.op) {
      case "plate": {
        const def = PLATES[op.name];
        if (!def) return null;
        const frame = slot.frame;
        const box = worldBox(plateBox(op.name), frame);
        this.drawings.set(op.id, { kind: "plate", name: op.name, frame, center: slot.center, labels: new MarginLabels(this.fit, box, slot.span, labelRange(name, slot, 8), slot.label) });
        const title = this.drawingTitle(op.title, name, slot);
        return { kind: "sketch", frame, strokes: def.strokes, title, labels: [], spots: wordSpots(def.words, (box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2) };
      }
      case "trace": {
        const def = TRACES[op.kind];
        if (!def) return null;
        const frame = traceFrame(slot.frame, def.axes !== null);
        const X = (x: number): number => frame.x + x * frame.s;
        const Y = (y: number): number => frame.y + y * frame.s;
        const curve = def.sample().map(([x, y]): [number, number] => [X(x), Y(y)]);
        const d = `M${curve.map(([x, y]) => `${r1(x)} ${r1(y)}`).join("L")}`;
        const refs = [...def.refs, ...(def.baseline === null ? [] : [def.baseline])].map((y): Seg => [X(12), Y(y), X(190), Y(y)]);
        const T = TRACE_TEXT;
        const ax = def.axes?.at ?? 97;
        const axes: TraceAxes | null = def.axes
          ? {
              x: [X(8), Y(ax), X(196), Y(ax)],
              y: [X(8), Y(ax), X(8), Y(3)],
              marks: def.axes.ticks.map((t): Seg => [X(8) - 7, Y(t.y), X(8) + 7, Y(t.y)]),
              texts: [
                ...def.axes.ticks.map((t): TextPlan => ({ id: null, x: X(8) - 12, y: Y(t.y) + 0.33 * T, size: T, color: "slate", anchor: "end", maxW: 120, src: t.text })),
                { id: null, x: X(8) + 14, y: Y(3) + 0.93 * T, size: T, color: "slate", anchor: "start", maxW: 160, src: def.axes.y },
                { id: null, x: X(196), y: Y(ax) + 32, size: T, color: "slate", anchor: "end", maxW: 160, src: def.axes.x },
              ],
            }
          : null;
        const labels = new TraceLabels(this.fit, slot.span, labelRange(name, slot, 26), slot.label, curve);
        for (const t of axes?.texts ?? []) {
          const w = this.measured(t.src, t.size, t.maxW).w;
          const left = t.anchor === "end" ? t.x - w : t.anchor === "middle" ? t.x - w / 2 : t.x;
          labels.reserve({ top: t.y - 0.95 * t.size, bottom: t.y + 0.3 * t.size, left, right: left + w });
        }
        // The axes and the dashed lines: a callout never sits on one.
        for (const [x1, y1, x2, y2] of axes ? [axes.x, axes.y, ...refs] : refs) labels.rule(x1, y1, x2, y2);
        // Every named point, pinned now or later: no callout hides its dot, no leader runs through it.
        for (const p of Object.values(def.points)) labels.mark(X(p.x), Y(p.y));
        this.drawings.set(op.id, { kind: "trace", trace: op.kind, frame, center: slot.center, labels });
        const title = this.drawingTitle(op.title, name, slot);
        const mid = curve[Math.floor(curve.length / 2)] ?? [X(100), Y(50)];
        return { kind: "trace", d, color: op.color, title, axes, refs, spots: wordSpots(def.words, mid[0], mid[1]) };
      }
      default: {
        const R: Rect = { x: slot.frame.x, y: slot.frame.y, w: SKETCH_W * slot.frame.s, h: SKETCH_H * slot.frame.s };
        const items =
          op.op === "tree" ? planTree(this.fit, R, op.root, op.branches, op.color) : op.op === "cascade" ? planCascade(this.fit, R, op.steps, op.color) : planCycle(this.fit, R, op.nodes, op.center, op.color);
        const spots = items.flatMap((it): Spot[] => {
          if (it.t !== "node") return [];
          const tokens = spotTokens(it.node.src);
          return tokens.length ? [{ tokens, x: it.node.rect.x + it.node.rect.w / 2, y: it.node.rect.y + it.node.rect.h / 2 }] : [];
        });
        return { kind: "figure", items, spots };
      }
    }
  }

  /** A label beside a named point of a plate or a trace of this board: in a margin of the plate, beside the curve. */
  private planPin(op: Extract<TableauOp, { op: "pin" }>): { placed: Placed; center: number } | null {
    const drawing = this.drawings.get(op.ref);
    if (!drawing) return null;
    const { frame } = drawing;
    const point = drawing.kind === "plate" ? PLATES[drawing.name].points[op.at] : TRACES[drawing.trace].points[op.at];
    if (!point) return null;
    const at = { x: frame.x + point.x * frame.s, y: frame.y + point.y * frame.s };
    const label = drawing.kind === "plate" ? drawing.labels.place(op.text, at, op.color, "dot") : drawing.labels.place(op.text, at, TRACES[drawing.trace].points[op.at].side, op.color);
    if (!label) return null;
    return { placed: { kind: "pin", label, spots: wordSpots([op.text, ...point.words], at.x, at.y, 5) }, center: drawing.center };
  }

  /** One of a plate's layers drawn over it (the blood flow, the conduction system, a plaque…). */
  private planReveal(op: Extract<TableauOp, { op: "reveal" }>): { placed: Placed; center: number } | null {
    const drawing = this.drawings.get(op.ref);
    if (!drawing || drawing.kind !== "plate") return null;
    const layer = PLATES[drawing.name].layers[op.layer];
    if (!layer) return null;
    return { placed: { kind: "sketch", frame: drawing.frame, strokes: layer.strokes, title: null, labels: [], spots: [] }, center: drawing.center };
  }

  private planLine(op: Extract<TableauOp, { op: "line" }>, beats: TableauBeat[], index: number, complete: boolean): { text: TextPlan; badge: Badge | null } {
    if (op.style === "note" && beats[index].step === 0 && !this.captionUsed) {
      this.captionUsed = true;
      return { text: { id: op.id, x: CAPTION_SLOT.x, y: CAPTION_SLOT.y, size: CAPTION_SLOT.size, color: op.color, anchor: "start", maxW: CAPTION_SLOT.maxW, src: op.text }, badge: null };
    }
    // This line and the column lines still to come: gaps close first, then text shrinks, until the last ends by COL_BOTTOM.
    const lines = [this.colLine(op.text, op.style, index), ...this.columnAhead(beats, index, op, complete)];
    const bottom = (gapK: number, sizeK: number): number => {
      const placed = this.stackColumn(lines, gapK, sizeK);
      const last = placed[placed.length - 1];
      return last.y + last.desc;
    };
    const { gapK, sizeK } = squeeze(bottom, COL_BOTTOM);
    const placed = this.stackColumn(lines.slice(0, 1), gapK, sizeK)[0];
    this.colPrev = placed;
    if (op.style === "step") {
      // The board numbers the steps of each board; the text starts after the disc.
      const indent = STEP_INDENT * placed.s;
      const badge: Badge = { n: ++this.steps, cx: COL_X + STEP_R * placed.s, cy: placed.y - 0.34 * placed.s, r: STEP_R * placed.s, color: op.color };
      return { text: { id: op.id, x: COL_X + indent, y: placed.y, size: placed.s, color: op.color, anchor: "start", maxW: COL_MAXW - indent, src: op.text }, badge };
    }
    return { text: { id: op.id, x: COL_X, y: placed.y, size: placed.s, color: op.color, anchor: "start", maxW: COL_MAXW, src: op.text }, badge: null };
  }

  private colLine(text: string, style: TableauLineStyle, beat: number): ColLine {
    let natural = style === "title" ? (visibleLength(text) <= 32 ? 44 : 42) : style === "formula" ? FORMULA_BIG : style === "note" ? 28 : 31;
    let m = this.measured(text, natural, style === "step" ? COL_MAXW - STEP_INDENT * natural : COL_MAXW);
    if (style === "formula" && m.s < natural) {
      natural = FORMULA_LONG;
      m = this.measured(text, natural, COL_MAXW);
    }
    return { style, beat, natural, size: m.s, ascR: (m.asc ?? ASCENT * m.s) / m.s, descR: (m.desc ?? DESCENT * m.s) / m.s };
  }

  /** The column lines after `current` in the beats received so far, plus room for one more note while the lesson streams. */
  private columnAhead(beats: TableauBeat[], index: number, current: TableauOp, complete: boolean): ColLine[] {
    const out: ColLine[] = [];
    let captionUsed = this.captionUsed;
    let seen = false;
    for (let i = index; i < beats.length; i++) {
      for (const op of beats[i].ops) {
        if (i === index && !seen) {
          seen = op === current;
          continue;
        }
        if (op.op !== "line") continue;
        if (op.style === "note" && beats[i].step === 0 && !captionUsed) {
          captionUsed = true;
          continue;
        }
        out.push(this.colLine(op.text, op.style, i));
      }
    }
    const notes = beats.reduce((n, b) => n + b.ops.filter((o) => o.op === "line" && o.style === "note").length, 0);
    if (!complete && notes < 2) out.push({ style: "note", beat: Number.POSITIVE_INFINITY, natural: 28, size: 28, ascR: ASCENT, descR: DESCENT });
    return out;
  }

  /** Baselines of `lines` under the last placed column line, with the gaps and sizes scaled by gapK / sizeK. */
  private stackColumn(lines: ColLine[], gapK: number, sizeK: number): ColPlaced[] {
    let prev = this.colPrev;
    const out: ColPlaced[] = [];
    for (const l of lines) {
      const s = Math.min(l.size, Math.max(MIN_TEXT, l.natural * sizeK));
      let y = COL_TOP;
      let block = false;
      if (prev) {
        block = prev.style === "title" && prev.beat === l.beat && (l.style === "normal" || l.style === "note");
        const gap = Math.max(COL_GAP_MIN, (block ? COL_GAP_SUB : prev.block ? COL_GAP_AFTER_BLOCK : COL_GAP) * gapK);
        y = Math.max(prev.y + 0.2 * prev.s + gap + 0.8 * s, prev.y + prev.desc + GLYPH_CLEAR + l.ascR * s);
      }
      prev = { y, s, desc: l.descR * s, style: l.style, beat: l.beat, block };
      out.push(prev);
    }
    return out;
  }

  private planTrap(op: Extract<TableauOp, { op: "trap" }>, beats: TableauBeat[], index: number): TextPlan {
    if (!this.trapGrid) {
      // Fixed at the first trap, from the beats received so far.
      let traps = 0;
      let keypoint = false;
      for (let i = index; i < beats.length; i++) {
        for (const o of beats[i].ops) {
          if (o.op === "keypoint") keypoint = true;
          else if (o.op === "trap" && !keypoint) traps++;
        }
      }
      this.trapGrid = traps >= 3 && keypoint ? TRAP_GRID_THREE : TRAP_GRID;
    }
    const grid = this.trapGrid;
    const src = `⚠ ${op.text}`;
    const m = this.measured(src, grid.size, TRAP_MAXW);
    let y = grid.top + grid.step * this.traps;
    if (this.trapLow !== null) y = Math.max(y, this.trapLow + GLYPH_CLEAR + (m.asc ?? ASCENT * m.s));
    this.trapLow = y + (m.desc ?? DESCENT * m.s);
    this.traps++;
    return { id: op.id, x: TRAP_X, y, size: grid.size, color: "red", anchor: "start", maxW: TRAP_MAXW, src };
  }

  private countTable(beats: TableauBeat[], index: number): TableCounts {
    const counts: TableCounts = { before: { left: 0, right: 0 }, after: { left: 0, right: 0 }, divider: false, conclusion: false };
    for (let i = index; i < beats.length; i++) {
      for (const op of beats[i].ops) {
        if (op.op === "divider") counts.divider = true;
        else if (op.op === "row") counts[counts.divider ? "after" : "before"][op.col]++;
        else if (op.op === "conclusion") counts.conclusion = true;
      }
    }
    return counts;
  }

  private planRow(op: Extract<TableauOp, { op: "row" }>, beats: TableauBeat[], index: number, complete: boolean): { text: TextPlan; extend: [number, number] | null } {
    const col = op.col;
    const { y, size } = this.fitTable(op, beats, index, complete);
    this.rows[col] = y;
    this.rowSizes[col] = size;
    this.rowCounts[col] += 1;
    let extend: [number, number] | null = null;
    const end = Math.min(y + 36, DIVIDER_END_MAX);
    if (this.table && end > this.tableBottomDrawn) {
      extend = [this.tableBottomDrawn, end];
      this.tableBottomDrawn = end;
    }
    return { text: { id: op.id, x: ROW_X[col], y, size, color: op.color, anchor: "start", maxW: ROW_MAXW, src: op.text }, extend };
  }

  private planDivider(op: TableauOp, beats: TableauBeat[], index: number, complete: boolean): number {
    const { y } = this.fitTable(op, beats, index, complete);
    this.dividerY = y;
    this.afterDivider = { left: true, right: true };
    return y;
  }

  private planConclusion(op: Extract<TableauOp, { op: "conclusion" }>, beats: TableauBeat[], index: number, complete: boolean): TextPlan {
    const { y, size } = this.fitTable(op, beats, index, complete);
    this.conclusionPlaced = true;
    return { id: op.id, x: 820, y, size, color: "red", anchor: "middle", maxW: 1300, src: op.text };
  }

  /**
   * Place of a row, the divider or the conclusion such that it and the table ops received after it — and, while
   * the lesson streams and the conclusion is not in yet, the rows each column may still get and a conclusion —
   * end by ZONE_B_BOTTOM: row steps and the conclusion's gap close first, then their text shrinks. With every
   * table op known and the plan fitting (planTable), this is the plan's place.
   */
  private fitTable(op: TableauOp, beats: TableauBeat[], index: number, complete: boolean): { y: number; size: number } {
    const items = this.tableAhead(beats, index, op, complete);
    const { gapK, sizeK } = squeeze((gk, sk) => this.simTable(items, gk, sk).bottom, ZONE_B_BOTTOM);
    return this.simTable(items, gapK, sizeK).first;
  }

  private tableAhead(beats: TableauBeat[], index: number, current: TableauOp, complete: boolean): TableItem[] {
    const items: TableItem[] = [];
    const rows = { ...this.rowCounts };
    let conclusion = this.conclusionPlaced;
    let seen = false;
    for (let i = index; i < beats.length; i++) {
      for (const op of beats[i].ops) {
        if (!seen) {
          if (op !== current) continue;
          seen = true;
        }
        if (op.op === "row") {
          items.push({ op: "row", col: op.col });
          rows[op.col] += 1;
        } else if (op.op === "divider") {
          items.push({ op: "divider" });
        } else if (op.op === "conclusion") {
          items.push({ op: "conclusion" });
          conclusion = true;
        }
      }
    }
    if (!complete && !conclusion) {
      for (const col of ["left", "right"] as const) for (let n = rows[col]; n < TABLEAU_LIMITS.rowsPerColumn; n++) items.push({ op: "row", col });
      items.push({ op: "conclusion" });
    }
    return items;
  }

  /**
   * Where `items` land after the rows and divider already placed, with the row steps and the conclusion's gap
   * closed by gapK (1: the plan's) and their text scaled by sizeK (never below 24): the first item's baseline
   * and size, and the lowest box bottom (y + 0.2 × size). At gapK = sizeK = 1, planTable's rules.
   */
  private simTable(items: TableItem[], gapK: number, sizeK: number): { first: { y: number; size: number }; bottom: number } {
    const plan = this.table ?? STREAMING_TABLE;
    const g = plan.gap;
    const last = { ...this.rows };
    const sizes = { ...this.rowSizes };
    const after = { ...this.afterDivider };
    let divider = this.dividerY;
    // Lowest point of the vertical divider (it runs through the conclusion's place).
    let end = this.table ? this.tableBottomDrawn : -Infinity;
    let bottom = -Infinity;
    let first: { y: number; size: number } | null = null;
    for (const it of items) {
      let y: number;
      let size = 0;
      if (it.op === "row") {
        const m = after[it.col] ? plan.after : plan.before;
        size = Math.min(m.size, Math.max(MIN_TEXT, m.size * sizeK));
        // Never closer than 2 × size: a subscript above and a superscript below still clear each other.
        const step = 2 * size + gapK * Math.max(0, m.step - 2 * size);
        const prev = last[it.col];
        if (after[it.col] && divider !== null && (prev === null || prev < divider)) y = divider + 60 * g;
        else if (prev === null) y = divider !== null ? divider + 60 * g : ROW_TOP;
        else y = prev + step;
        last[it.col] = y;
        sizes[it.col] = size;
        if (this.table) end = Math.max(end, Math.min(y + 36, DIVIDER_END_MAX));
        bottom = Math.max(bottom, y + 0.2 * size);
      } else if (it.op === "divider") {
        // Its gaps stay: the divider's bow reaches 17 up or down.
        const low = Math.max(last.left ?? -Infinity, last.right ?? -Infinity);
        y = (Number.isFinite(low) ? low : 530) + 44 * g;
        divider = y;
        after.left = true;
        after.right = true;
      } else {
        size = Math.max(MIN_TEXT, CONCL_SIZE * sizeK);
        const low = Math.max(last.left ?? -Infinity, last.right ?? -Infinity, divider ?? -Infinity);
        // At least: a subscript of the last row, the clearance, the conclusion's glyphs — which also start below the
        // vertical divider's end (+ its cap and wobble).
        const least = SUB_DESCENT * Math.max(sizes.left, sizes.right) + GLYPH_CLEAR + ASCENT * size;
        const gap = least + gapK * Math.max(0, CONCL_GAP * g - least);
        y = Number.isFinite(low) ? Math.max(CONCL_Y, low + gap, end + GLYPH_CLEAR + 2 + ASCENT * size) : CONCL_Y;
        bottom = Math.max(bottom, y + 0.2 * size);
      }
      if (!first) first = { y, size };
    }
    return { first: first ?? { y: CONCL_Y, size: CONCL_SIZE }, bottom };
  }

  /**
   * The golden rule: a drawn bulb, « Règle d'or : », the keypoint and its note on one baseline, in a soft yellow
   * box centred in zone C. The box clears the traps' glyphs and ends by ZONE_C_BOTTOM: the keypoint moves down
   * from KEY_Y, then shrinks if the band under the traps is too short.
   */
  private planKeypoint(op: Extract<TableauOp, { op: "keypoint" }>): Extract<Placed, { kind: "keypoint" }> {
    const top = (this.trapLow ?? 900) + GLYPH_CLEAR + KEY_PAD.top;
    const bottom = ZONE_C_BOTTOM - KEY_PAD.bottom;
    const k0 = this.measured(op.text, KEY_SIZE, KEY_MAXW);
    const ascR = (k0.asc ?? ASCENT * k0.s) / k0.s;
    const descR = (k0.desc ?? DESCENT * k0.s) / k0.s;
    const fits = (s: number) => top + (ascR + descR) * s <= bottom;
    let size = k0.s;
    if (!fits(size)) size = size > MIN_TEXT && fits(MIN_TEXT) ? MIN_TEXT + largest((k) => fits(MIN_TEXT + k * (k0.s - MIN_TEXT))) * (k0.s - MIN_TEXT) : Math.min(size, MIN_TEXT);
    const y = Math.min(Math.max(KEY_Y, top + ascR * size), bottom - descR * size);
    const ls = Math.round(Math.max(MIN_TEXT, Math.min(32, size * 0.6)));
    const lm = this.measured(this.labels.rule, ls);
    const iconW = ls * 0.95;
    const head = iconW + 8 + lm.w + 18;
    const noteSrc = op.note && op.note.trim() ? op.note : null;
    const nm = noteSrc ? this.measured(noteSrc, Math.max(MIN_TEXT, Math.min(28, size * 0.56)), 320) : null;
    const tail = nm ? 30 + nm.w : 0;
    const inner = BOX_RIGHT - BOX_LEFT - 2 * KEY_PAD.x;
    const maxW = Math.max(240, Math.min(KEY_MAXW, inner - head - tail));
    const k = this.measured(op.text, size, maxW);
    const total = head + k.w + tail;
    const left = Math.max(BOX_LEFT + KEY_PAD.x, ZONE_CENTER - total / 2);
    const asc = Math.max(ascR * k.s, ASCENT * ls);
    const desc = Math.max(descR * k.s, DESCENT * ls);
    const textX = left + head;
    return {
      kind: "keypoint",
      text: { id: op.id, x: textX, y, size: k.s, color: "slate", anchor: "start", maxW, src: op.text },
      note: nm && noteSrc ? { id: null, x: textX + k.w + 30, y, size: nm.s, color: "blue", anchor: "start", maxW: 320, src: noteSrc } : null,
      label: { id: null, x: left + iconW + 8, y, size: ls, color: "amber", anchor: "start", src: this.labels.rule },
      icon: { x: left, y, s: iconW },
      box: { x: left - KEY_PAD.x, y: y - asc - KEY_PAD.top, w: Math.min(total, inner) + 2 * KEY_PAD.x, h: asc + desc + KEY_PAD.top + KEY_PAD.bottom },
    };
  }

  /** Zone D: « Question : » and the closing question on one line, in a box centred under zone C. */
  private planQuestion(src: string): Extract<Placed, { kind: "question" }> {
    const Q = QUESTION;
    const lm = this.measured(this.labels.question, Q.size);
    const head = lm.w + 14;
    const inner = BOX_RIGHT - BOX_LEFT - 2 * Q.pad.x;
    const maxW = inner - head;
    const m = this.measured(src, Q.size, maxW);
    const total = head + m.w;
    const left = Math.max(BOX_LEFT + Q.pad.x, ZONE_CENTER - total / 2);
    const asc = Math.max(m.asc ?? ASCENT * m.s, lm.asc ?? ASCENT * Q.size);
    const desc = Math.max(m.desc ?? DESCENT * m.s, lm.desc ?? DESCENT * Q.size);
    const box = { x: left - Q.pad.x, y: Q.y - asc - Q.pad.top, w: total + 2 * Q.pad.x, h: asc + desc + Q.pad.top + Q.pad.bottom };
    return {
      kind: "question",
      label: { id: null, x: left, y: Q.y, size: Q.size, color: "blue", anchor: "start", src: this.labels.question },
      text: { id: null, x: left + head, y: Q.y, size: m.s, color: "slate", anchor: "start", maxW, src },
      box,
      hint: { x: box.x + box.w - 6, y: box.y + box.h + 30, text: this.labels.answer },
      plain: visibleText(src),
    };
  }

  private planFlow(nodes: string[], loop: boolean): Extract<Placed, { kind: "flow" }> {
    const n = Math.max(1, nodes.length);
    const size = n >= 4 ? 28 : 30;
    const boxH = n >= 4 ? 52 : 58;
    const gap = n >= 4 ? 34 : n === 3 ? 56 : 70;
    const measured = nodes.map((src) => this.measure(src, size, 560));
    const boxW = Math.max(220, Math.min(640, Math.max(...measured.map((m) => m.w)) + 48));
    const total = n * boxH + (n - 1) * gap;
    const y0 = 110 + (330 - total) / 2;
    const cx = 460;
    return {
      kind: "flow",
      loop,
      nodes: nodes.map((src, i) => {
        const rect = { x: cx - boxW / 2, y: y0 + i * (boxH + gap), w: boxW, h: boxH };
        const s = measured[i].s;
        return { rect, text: { id: null, x: cx, y: rect.y + boxH / 2 + 0.3 * s, size: s, color: "slate", anchor: "middle", maxW: 560, src } };
      }),
    };
  }
}
