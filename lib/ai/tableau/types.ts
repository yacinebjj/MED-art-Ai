/**
 * Mode Tableau — the lesson format shared by the server (validation, stream)
 * and the client (engine, layout). Types and plain constants only: no runtime
 * dependency, so the client can import it without pulling zod.
 *
 * The model returns semantic content only; the client layout decides every
 * coordinate (see components/tableau/engine/layout.ts).
 */

export type TableauColor = "slate" | "blue" | "red";
export type TableauLanguage = "fr" | "en";
export type TableauSurface = "dashboard" | "workspace";
export type TableauStep = 0 | 1 | 2 | 3;

export type TableauPan = { label: string; under: string; color?: TableauColor };
export type TableauCurveShape = "rise" | "plateau" | "fall" | "bell" | "sigmoid" | "u";
export type TableauCurve = { label: string; color: TableauColor; shape: TableauCurveShape };
export type TableauGraph = { xLabel: string; yLabel: string; curves: TableauCurve[] };
export type TableauLineStyle = "title" | "normal" | "formula" | "note";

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
  | { op: "underline"; ref: string; word?: string; color: TableauColor; wavy: boolean }
  | { op: "circle"; ref: string; color: TableauColor }
  | { op: "highlight"; ref: string }
  | { op: "arrow"; from: string; to: string; color: TableauColor };

export type TableauOpName = TableauOp["op"];

export type TableauBeat = { step: TableauStep; say: string; ops: TableauOp[] };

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
};

/** One NDJSON line of POST /api/tableau. */
export type TableauStreamEvent =
  | { t: "start" }
  | ({ t: "meta" } & TableauMeta)
  | { t: "beat"; i: number; step: TableauStep; say: string; ops: TableauOp[] }
  | { t: "done"; beats: number; truncated: boolean }
  | { t: "error"; message: string; retryable: boolean; refunded: boolean };

/** References the layout understands besides item ids. */
export const TABLEAU_TABLE_REFS = ["table:left", "table:right"] as const;

/** Visual ops: exactly one per lesson, drawn first in zone A. */
export const TABLEAU_VISUAL_OPS = ["balance", "flow", "graph"] as const;

/**
 * Limits. Text limits count VISIBLE characters (markup such as `_{2}` counts
 * only its content). Everything is repaired to fit, never rejected.
 */
export const TABLEAU_LIMITS = {
  title: 70,
  subtitle: 60,
  outlineItem: 40,
  say: 260,
  answerQuestion: 90,
  answerSay: 320,
  boardText: 60,
  header: 32,
  keypoint: 36,
  keypointNote: 32,
  trap: 75,
  panLabel: 18,
  panUnder: 24,
  flowNode: 26,
  graphLabel: 28,
  curveLabel: 24,
  word: 40,
  id: 24,
  beatsMax: 24,
  beatsPerStepMax: 6,
  opsPerBeat: 3,
  linesMax: 5,
  rowsPerColumn: 4,
  trapsMax: 3,
  flowNodesMin: 2,
  flowNodesMax: 4,
  curvesMax: 2,
  answerLinesMin: 2,
  answerLinesMax: 5,
} as const;

/** Questions allowed per lesson (enforced server-side by reserve_tableau_question). */
export const TABLEAU_QUESTIONS_PER_LESSON = 5;
