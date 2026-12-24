/**
 * Mode Tableau — the lesson format shared by the server (validation, stream)
 * and the client (engine, layout). Types and plain constants only: no runtime
 * dependency, so the client can import it without pulling zod.
 *
 * The model returns semantic content only; the client layout decides every
 * coordinate (see components/tableau/engine/flow.ts). The one exception is a
 * free drawing (sketch), drawn on its own 200 × 100 canvas that the layout
 * then places (see ./sketch).
 */

/** The board's palette (Tableau.module.css calibrates every colour for the light and the dark board). */
export const TABLEAU_COLORS = ["slate", "blue", "red", "green", "orange", "purple", "cyan", "amber", "pink", "indigo"] as const;
export type TableauColor = (typeof TABLEAU_COLORS)[number];
export type TableauLanguage = "fr" | "en";
export type TableauSurface = "dashboard" | "workspace";
/** Cours au Tableau Live chapters only (saved with them); a Mode Tableau lesson is one continuous board. */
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

/**
 * Tableau Live 2.0 (prompt v7): drawings the code draws. The model only picks and annotates — an anatomical
 * plate from ./plates, a physiological trace from ./traces, a tree, a cascade, a cycle — and the board lays
 * them out (zone A's visual slot or one half of zone B, like a sketch). `pin` writes a label beside a named
 * point of a plate or a trace (leader line, placed in the margin by the board); `reveal` draws one of a
 * plate's layers over it (the blood flow, the conduction system, a plaque…).
 */
export const TABLEAU_PLATES = ["heart", "vessel", "neuron", "synapse", "nephron", "cell", "alveolus", "joint"] as const;
export type TableauPlateName = (typeof TABLEAU_PLATES)[number];
export const TABLEAU_TRACES = ["ecg", "ecg_st", "ecg_af", "ap_neuron", "ap_cardiac", "ap_nodal", "pressure", "pk", "spiro"] as const;
export type TableauTraceKind = (typeof TABLEAU_TRACES)[number];
export type TableauTreeBranch = { text: string; leaves: string[] };

/**
 * The continuous lesson (./lesson): one board that grows downwards, written like a lecture. Its texts carry
 * `**key term**` and `==to remember==` besides the board's `_{sub}` and `^{sup}` (see ./text). `num`: one link of a
 * chain, numbered by the board; a `num` after anything else starts again at 1.
 */
export type TableauTextKind = "p" | "bullet" | "num" | "formula" | "note";
/** A structure named on an Atlas plate: where it is, as fractions of the picture. */
export type TableauPicturePin = { x: number; y: number; t: string };

export type TableauOp =
  | { op: "section"; id: string; text: string }
  | { op: "text"; id: string; kind: TableauTextKind; text: string }
  /** A comparison: 2 to 4 columns, wrapped cells. */
  | { op: "grid"; id: string; headers: string[]; rows: string[][] }
  | { op: "mnemo"; id: string; key: string; text: string }
  /** A plate of MedArt's own Atlas (./atlas): the server adds its address, its size and its named structures. */
  | { op: "atlas"; id: string; src: string; w: number; h: number; title: string; pins: TableauPicturePin[] }
  /** A real picture of an exact medical subject: the browser asks the strictly filtered picture banks for it. */
  | { op: "image"; id: string; subject: string; en: string }
  | { op: "balance"; left: TableauPan; right: TableauPan }
  | { op: "flow"; nodes: string[]; loop: boolean }
  | ({ op: "graph" } & TableauGraph)
  | { op: "tilt"; side: "left" | "right" | "level"; strength: "slight" | "strong" }
  | { op: "line"; id: string; text: string; style: TableauLineStyle; color: TableauColor }
  | { op: "table"; left: string; right: string }
  | { op: "row"; id: string; col: "left" | "right"; text: string; color: TableauColor }
  | { op: "divider" }
  | { op: "conclusion"; id: string; text: string; loop: boolean }
  /** `alert`: a red flag; otherwise a classic exam trap. */
  | { op: "trap"; id: string; text: string; kind?: "exam" | "alert" }
  | { op: "keypoint"; id: string; text: string; note?: string }
  /** The closing question put to the student, in zone D (the board writes « Question : » before it). */
  | { op: "question"; text: string }
  | { op: "underline"; ref: string; word?: string; color: TableauColor; wavy: boolean }
  | { op: "circle"; ref: string; color: TableauColor }
  | { op: "highlight"; ref: string }
  /** A tinted frame around an item already written (a threshold, a formula, a criterion). */
  | { op: "box"; ref: string; color: TableauColor }
  | { op: "arrow"; from: string; to: string; color: TableauColor }
  | ({ op: "sketch" } & TableauSketch)
  | { op: "plate"; id: string; name: TableauPlateName; title: string; slot?: TableauSketchSlot }
  | { op: "trace"; id: string; kind: TableauTraceKind; title: string; color: TableauColor; slot?: TableauSketchSlot }
  | { op: "pin"; ref: string; at: string; text: string; color: TableauColor }
  | { op: "reveal"; ref: string; layer: string }
  | { op: "tree"; id: string; root: string; branches: TableauTreeBranch[]; color: TableauColor; slot?: TableauSketchSlot }
  | { op: "cascade"; id: string; steps: string[]; color: TableauColor; slot?: TableauSketchSlot }
  | { op: "cycle"; id: string; nodes: string[]; center: string; color: TableauColor; slot?: TableauSketchSlot };

export type TableauOpName = TableauOp["op"];

/**
 * What is said, and what is written meanwhile. `step` and `board` only exist on Cours au Tableau Live chapters: the
 * client writes them on the same continuous board (`board`: the next part of the chapter, from 0, absent on the first).
 */
export type TableauBeat = { say: string; ops: TableauOp[]; step?: TableauStep; board?: number };

export type TableauLesson = {
  title: string;
  subtitle: string;
  outline: [string, string, string, string];
  beats: TableauBeat[];
};

export type TableauAnswerLine = { text: string; color: TableauColor; big?: boolean };
/** The voice an answer is read with: the lesson's language, or Arabic for a question asked in Arabic or darja. */
export type TableauSpeechLang = TableauLanguage | "ar";
export type TableauAnswer = { q: string; say: string; lines: TableauAnswerLine[]; graph?: TableauGraph; lang?: TableauSpeechLang };

/** Lesson header as streamed in the `meta` line. */
export type TableauMeta = {
  lessonId: string | null;
  title: string;
  subtitle: string;
  /** The lesson's medical subject in a few words: what its pictures are looked for beside. */
  topic?: string;
  /** Cours au Tableau Live only: the names of a chapter's four parts. */
  outline?: string[];
  lang: TableauLanguage;
  /** The voice and the writing of the lesson when they are not `lang`'s: a question asked in Arabic gets a lesson in Arabic. */
  speech?: TableauSpeechLang;
  quota: { remaining: number; cap: number; resetsAt: string | null } | null;
  /** Cours au Tableau Live: this chapter (0-based) and the course's number of chapters. */
  chapter?: number;
  chapters?: number;
};

/** One NDJSON line of POST /api/tableau. */
export type TableauStreamEvent =
  | { t: "start" }
  | ({ t: "meta" } & TableauMeta)
  | { t: "beat"; i: number; say: string; ops: TableauOp[]; step?: TableauStep; board?: number }
  | { t: "done"; beats: number; truncated: boolean }
  | { t: "error"; message: string; retryable: boolean; refunded: boolean };

/** References the layout understands besides item ids. */
export const TABLEAU_TABLE_REFS = ["table:left", "table:right"] as const;

/** Visual ops: exactly one per board in zone A. A drawing (sketch, plate, trace, tree, cascade, cycle) may also fill zone B (two at most, instead of a table). */
export const TABLEAU_VISUAL_OPS = ["balance", "flow", "graph", "sketch", "plate", "trace", "tree", "cascade", "cycle"] as const;
/** The drawings that take a slot of their own: zone A's visual slot, or one half of zone B. */
export const TABLEAU_SLOT_OPS = ["sketch", "plate", "trace", "tree", "cascade", "cycle"] as const;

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
  answerSay: 1400,
  boardText: 60,
  header: 32,
  /** Above the lengths the prompt asks for (36, 90): room for the model's overshoot, never a sentence cut. */
  keypoint: 48,
  keypointNote: 32,
  question: 150,
  trap: 80,
  panLabel: 18,
  panUnder: 24,
  flowNode: 32,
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
  answerLinesMax: 9,
  sketchTitle: 32,
  sketchLabel: 26,
  sketchStrokesMax: 24,
  sketchLabelsMax: 8,
  /** Path segments per stroke, and per drawing: room for a detailed sketch, light for a phone. */
  sketchSegmentsPerStroke: 60,
  sketchSegmentsMax: 480,
  /** Tableau Live 2.0 drawings (prompt v7). */
  pinText: 40,
  pinsPerDrawing: 8,
  treeRoot: 34,
  treeBranch: 26,
  treeLeaf: 24,
  treeBranchesMin: 2,
  treeBranchesMax: 4,
  treeLeavesMax: 3,
  cascadeStep: 36,
  cascadeStepsMin: 3,
  cascadeStepsMax: 5,
  cycleNode: 26,
  cycleNodesMin: 3,
  cycleNodesMax: 6,
  cycleCenter: 24,
} as const;

/** Limits of the continuous lesson (./lesson), in visible characters: above what the prompt asks for, so no sentence is cut. */
export const TABLEAU_LESSON_LIMITS = {
  title: 96,
  subtitle: 80,
  topic: 80,
  say: 520,
  beatsMax: 46,
  opsPerBeat: 5,
  section: 70,
  text: 420,
  formula: 130,
  gridColumnsMin: 2,
  gridColumnsMax: 4,
  gridRowsMax: 8,
  gridHeader: 44,
  gridCell: 130,
  trap: 280,
  mnemoKey: 48,
  mnemoText: 280,
  keypoint: 220,
  question: 260,
  /** What the picture banks accept (lib/medical-images.ts MAX_TOPIC_CHARS). */
  subject: 80,
  atlasMax: 5,
  imagesMax: 5,
  figuresMax: 6,
  /** The board's own diagrams: their boxes wrap their text, nothing shrinks any more. */
  figureTitle: 70,
  pin: 44,
  axis: 44,
  curve: 44,
  treeRoot: 60,
  treeBranch: 48,
  treeLeaf: 64,
  cascadeStep: 70,
  cycleNode: 44,
  cycleCenter: 34,
} as const;

/**
 * What the page sends with a lesson request: the board it can draw. A page opened before the continuous board sends
 * nothing, and is asked to reload before a lesson is counted (app/api/tableau/route.ts).
 */
export const TABLEAU_BOARD = 2;

/** Questions allowed per lesson (enforced server-side by reserve_tableau_question). */
export const TABLEAU_QUESTIONS_PER_LESSON = 5;
