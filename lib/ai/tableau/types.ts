/**
 * Mode Tableau — the lesson format shared by the server (validation, stream)
 * and the client (engine, layout). Types and plain constants only: no runtime
 * dependency, so the client can import it without pulling zod.
 *
 * The model returns semantic content only; the client layout decides every
 * coordinate (see components/tableau/engine/layout.ts). The one exception is a
 * free drawing (sketch), drawn on its own 200 × 100 canvas that the layout
 * then places (see ./sketch).
 */

/** The board's palette (Tableau.module.css calibrates every colour for the light and the dark board). */
export const TABLEAU_COLORS = ["slate", "blue", "red", "green", "orange", "purple", "cyan", "amber", "pink", "indigo"] as const;
export type TableauColor = (typeof TABLEAU_COLORS)[number];
export type TableauLanguage = "fr" | "en";
export type TableauSurface = "dashboard" | "workspace";
export type TableauStep = 0 | 1 | 2 | 3;

export type TableauPan = { label: string; under: string; color?: TableauColor };
export type TableauCurveShape = "rise" | "plateau" | "fall" | "bell" | "sigmoid" | "u";
export type TableauCurve = { label: string; color: TableauColor; shape: TableauCurveShape };
export type TableauGraph = { xLabel: string; yLabel: string; curves: TableauCurve[] };
/** `step`: one numbered step of a mechanism (the board numbers the steps of each board: 1, 2, 3…). */
export type TableauLineStyle = "title" | "normal" | "formula" | "note" | "step";
export type TableauSketchWidth = "fine" | "normal" | "bold";
/**
 * How a closed shape of a free drawing is painted: "none" (outline only), "tint" (a flat wash), or a material the
 * client renders as a soft gradient plus its texture (muscle fibres, lipid droplets, a fibrin mesh, red cells).
 */
export const TABLEAU_FILLS = ["none", "tint", "tissue", "muscle", "lumen", "blood", "plaque", "clot", "cell", "fluid"] as const;
export type TableauFill = (typeof TABLEAU_FILLS)[number];
/**
 * One stroke of a free drawing: an SVG path on the sketch's own 200 × 100 canvas (./sketch). Lessons stored before
 * prompt v6 carry a boolean `fill` (true: "tint").
 */
export type TableauSketchStroke = { d: string; color: TableauColor; width: TableauSketchWidth; fill: TableauFill | boolean; tip: boolean };
/** A label written from (x, y) on the canvas, with a leader line to `to` when given. */
export type TableauSketchLabel = { text: string; x: number; y: number; color: TableauColor; to: { x: number; y: number } | null };
/** Set by the server's repairer: zone A's visual slot, or one half of zone B (in a lesson without a table). */
export type TableauSketchSlot = "a" | "left" | "right";
export type TableauSketch = { title: string; strokes: TableauSketchStroke[]; labels: TableauSketchLabel[]; slot?: TableauSketchSlot };

export type TableauOp =
  | { op: "balance"; left: TableauPan; right: TableauPan }
  | { op: "flow"; nodes: string[]; loop: boolean }
  | ({ op: "graph" } & TableauGraph)
  | { op: "tilt"; side: "left" | "right" | "level"; strength: "slight" | "strong" }
  | { op: "line"; id: string; text: string; style: TableauLineStyle; color: TableauColor }
  | { op: "table"; left: string; right: string }
  | { op: "row"; id: string; col: "left" | "right"; text: string; color: TableauColor }
  | { op: "divider" }
  | { op: "conclusion"; id: string; text: string; loop: boolean }
  | { op: "trap"; id: string; text: string }
  | { op: "keypoint"; id: string; text: string; note?: string }
  /** The closing question put to the student, in zone D (the board writes « Question : » before it). */
  | { op: "question"; text: string }
  | { op: "underline"; ref: string; word?: string; color: TableauColor; wavy: boolean }
  | { op: "circle"; ref: string; color: TableauColor }
  | { op: "highlight"; ref: string }
  /** A tinted frame around an item already written (a threshold, a formula, a criterion). */
  | { op: "box"; ref: string; color: TableauColor }
  | { op: "arrow"; from: string; to: string; color: TableauColor }
  | ({ op: "sketch" } & TableauSketch);

export type TableauOpName = TableauOp["op"];

/**
 * `board` (Cours au Tableau Live): the chapter's board the beat is written on, from 0, absent on the first.
 * The client wipes the board before the first beat of the next one.
 */
export type TableauBeat = { step: TableauStep; say: string; ops: TableauOp[]; board?: number };

export type TableauLesson = {
  title: string;
  subtitle: string;
  outline: [string, string, string, string];
  beats: TableauBeat[];
};

export type TableauAnswerLine = { text: string; color: TableauColor; big?: boolean };
export type TableauAnswer = { q: string; say: string; lines: TableauAnswerLine[]; graph?: TableauGraph };

/** Lesson header as streamed in the `meta` line. */
export type TableauMeta = {
  lessonId: string | null;
  title: string;
  subtitle: string;
  outline: [string, string, string, string];
  lang: TableauLanguage;
  quota: { remaining: number; cap: number; resetsAt: string | null } | null;
  /** Cours au Tableau Live: this chapter (0-based) and the course's number of chapters. */
  chapter?: number;
  chapters?: number;
};

/** One NDJSON line of POST /api/tableau. */
export type TableauStreamEvent =
  | { t: "start" }
  | ({ t: "meta" } & TableauMeta)
  | { t: "beat"; i: number; step: TableauStep; say: string; ops: TableauOp[]; board?: number }
  | { t: "done"; beats: number; truncated: boolean }
  | { t: "error"; message: string; retryable: boolean; refunded: boolean };

/** References the layout understands besides item ids. */
export const TABLEAU_TABLE_REFS = ["table:left", "table:right"] as const;

/** Visual ops: exactly one per lesson in zone A. A sketch may also fill zone B (two at most, instead of a table). */
export const TABLEAU_VISUAL_OPS = ["balance", "flow", "graph", "sketch"] as const;

/**
 * Limits. Text limits count VISIBLE characters (markup such as `_{2}` counts
 * only its content). Everything is repaired to fit, never rejected.
 */
export const TABLEAU_LIMITS = {
  title: 70,
  subtitle: 60,
  outlineItem: 40,
  say: 480,
  answerQuestion: 90,
  answerSay: 480,
  boardText: 60,
  header: 32,
  keypoint: 36,
  keypointNote: 32,
  question: 90,
  trap: 75,
  panLabel: 18,
  panUnder: 24,
  flowNode: 26,
  graphLabel: 28,
  curveLabel: 24,
  word: 40,
  id: 24,
  beatsMax: 30,
  beatsPerStepMax: 9,
  opsPerBeat: 3,
  linesMax: 5,
  rowsPerColumn: 4,
  trapsMax: 3,
  flowNodesMin: 2,
  flowNodesMax: 4,
  curvesMax: 2,
  answerLinesMin: 2,
  answerLinesMax: 5,
  sketchTitle: 32,
  sketchLabel: 26,
  sketchStrokesMax: 24,
  sketchLabelsMax: 8,
  /** Path segments per stroke, and per drawing: room for a detailed sketch, light for a phone. */
  sketchSegmentsPerStroke: 60,
  sketchSegmentsMax: 480,
} as const;

/** Questions allowed per lesson (enforced server-side by reserve_tableau_question). */
export const TABLEAU_QUESTIONS_PER_LESSON = 5;
