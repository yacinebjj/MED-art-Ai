import type { Rect } from "./camera";
import type { Measure, SketchLabelPlan, TextPlan } from "./layout";
import { visibleLength, visibleText } from "@/lib/ai/tableau/text";
import type { TableauColor, TableauTreeBranch } from "@/lib/ai/tableau/types";
import { plainWords } from "@/lib/ai/tableau/plates";
import { parseSketchPath, type SketchFrame } from "@/lib/ai/tableau/sketch";
import type { TraceSide } from "@/lib/ai/tableau/traces";

/**
 * Tableau Live 2.0 — placement of what the board draws itself (layout.ts calls these, visuals.ts draws them).
 *
 *  - Labels in the margins (plates, sketches): beside the drawing, on the side of the point they name and
 *    at its height, never over one another; a leader runs to the point.
 *  - Callouts on a trace: above, below or beside their point, never over the curve nor over one another.
 *  - Figures (tree, cascade, cycle): boxes and links laid out in the drawing's slot.
 *  - Sketch v2: a drawing that leaves its canvas half empty is centred and enlarged.
 *
 * Text is wrapped on two lines before it shrinks, and never shrinks under FIG_FLOOR (a phone shows the
 * board at half scale at least). Everything is in world units; the AI never sends a coordinate.
 */

/** Text laid out here is never written smaller (the zone B sketch labels' size). */
export const FIG_FLOOR = 23;
/** The hand font's glyph box per unit of size, and the line pitch of a two-line text. */
const ASC = 0.93;
const DESC = 0.3;
const LINE_H = 1.18;
/** Whitespace between a drawing and the labels in its margins. */
const MARGIN_GAP = 14;

export interface Pt {
  x: number;
  y: number;
}
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** A spot the laser can point at while the narration says its words. */
export interface Spot {
  tokens: string[];
  x: number;
  y: number;
}

/** Articles: never a label's name, never what the laser listens for. */
export const SPOT_STOP = new Set(["le", "la", "les", "l", "un", "une", "des", "du", "de", "d", "au", "aux", "the", "a", "an", "of"]);

/** The words of a label as the laser listens for them: articles dropped, the first two words kept. */
export function spotTokens(text: string): string[] {
  const words = plainWords(visibleText(text)).split(" ").filter(Boolean);
  while (words.length > 1 && SPOT_STOP.has(words[0])) words.shift();
  return words.slice(0, 2);
}

/** The box a label takes (world units). */
export type LabelRect = { top: number; bottom: number; left: number; right: number };
const overlaps = (a: LabelRect, b: LabelRect, gx: number, gy: number): boolean => a.left < b.right + gx && b.left < a.right + gx && a.top < b.bottom + gy && b.top < a.bottom + gy;

/* ───────────── text ───────────── */

const VOWEL = /[aeiouyàâäéèêëîïôöùûüœæ]/i;

/** Where to cut `src` in two lines: the space outside markup that balances them best. */
/** A space a line never breaks at: before « : » or « ) », after « ( », between a number and its unit (« −90 mV »). */
function glued(src: string, i: number): boolean {
  const next = src.slice(i + 1).split(" ")[0];
  return /^[:;!?»)%]/.test(next) || /[«(]$/.test(src.slice(0, i)) || (/\d$/.test(src.slice(0, i)) && /^[a-zA-Zµ°/%]{1,5}[,.;)]?$/.test(next));
}

function balancedCut(src: string): number | null {
  let best: { at: number; diff: number } | null = null;
  let depth = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === " " && depth === 0 && !glued(src, i)) {
      const diff = Math.abs(visibleLength(src.slice(0, i)) - visibleLength(src.slice(i + 1)));
      if (!best || diff < best.diff) best = { at: i, diff };
    }
  }
  return best ? best.at : null;
}

/** A single long plain word cut near its middle, before a consonant that follows a vowel (« glomérulo- / néphrite »). */
function hyphenate(word: string): string[] | null {
  if (word.length < 10 || /[^a-zà-öø-ÿœæ]/i.test(word)) return null;
  const mid = Math.floor(word.length / 2);
  for (let d = 0; d <= mid - 4; d++) {
    for (const i of [mid - d, mid + d]) {
      if (i >= 4 && word.length - i >= 4 && VOWEL.test(word[i - 1]) && !VOWEL.test(word[i])) return [`${word.slice(0, i)}-`, word.slice(i)];
    }
  }
  return null;
}

/** `src` on one line, else two (a long word hyphenated), shrunk last and never under the floor. */
export function wrapText(measure: Measure, src: string, size: number, maxW: number, floor = FIG_FLOOR): { lines: string[]; w: number; s: number } {
  const one = measure(src, size);
  if (one.w <= maxW) return { lines: [src], w: one.w, s: size };
  const cut = balancedCut(src);
  const lines = cut !== null ? [src.slice(0, cut).trim(), src.slice(cut + 1).trim()] : hyphenate(src) ?? [src];
  const widest = Math.max(...lines.map((line) => measure(line, size).w));
  const s = widest > maxW ? Math.max(Math.min(size, floor), (size * maxW) / widest) : size;
  return { lines, w: Math.min(maxW, (widest * s) / size), s };
}

/* ───────────── extents ───────────── */

/** Points along an SVG arc (endpoint parametrisation, SVG 1.1 F.6.5). */
function arcPoints(x1: number, y1: number, rxIn: number, ryIn: number, rot: number, large: number, sweep: number, x2: number, y2: number): [number, number][] {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [[x2, y2]];
  const phi = (rot * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const xp = cos * dx + sin * dy;
  const yp = -sin * dx + cos * dy;
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lam > 1) {
    rx *= Math.sqrt(lam);
    ry *= Math.sqrt(lam);
  }
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  let co = den ? Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / den)) : 0;
  if (Boolean(large) === Boolean(sweep)) co = -co;
  const cxp = (co * rx * yp) / ry;
  const cyp = (-co * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number): number => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = angle(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = angle((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  else if (sweep && dt < 0) dt += 2 * Math.PI;
  const out: [number, number][] = [];
  for (let i = 1; i <= 16; i++) {
    const t = t1 + (dt * i) / 16;
    const ex = rx * Math.cos(t);
    const ey = ry * Math.sin(t);
    out.push([cos * ex - sin * ey + cx, sin * ex + cos * ey + cy]);
  }
  return out;
}

/** The extent of paths on the sketch canvas (curve control points included: a little generous). */
export function pathsBox(strokes: readonly { d: string }[]): Box | null {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const add = (x: number, y: number): void => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    b.x0 = Math.min(b.x0, x);
    b.y0 = Math.min(b.y0, y);
    b.x1 = Math.max(b.x1, x);
    b.y1 = Math.max(b.y1, y);
  };
  for (const stroke of strokes) {
    const segments = parseSketchPath(stroke.d, 400);
    if (!segments) continue;
    let px = 0;
    let py = 0;
    let sx = 0;
    let sy = 0;
    for (const { c, v } of segments) {
      if (c === "Z") {
        px = sx;
        py = sy;
        continue;
      }
      if (c === "A") {
        for (const [x, y] of arcPoints(px, py, v[0], v[1], v[2], v[3], v[4], v[5], v[6])) add(x, y);
      } else {
        for (let i = 0; i + 1 < v.length; i += 2) add(v[i], v[i + 1]);
      }
      px = v[v.length - 2];
      py = v[v.length - 1];
      if (c === "M") {
        sx = px;
        sy = py;
      }
    }
  }
  return b.x0 <= b.x1 ? b : null;
}

/**
 * Sketch v2: a drawing narrower than 130 canvas units is centred and enlarged (up to 1.6×) into x 40–160,
 * y 4–96, which leaves both margins free for its labels. A wider one keeps its frame (null).
 */
export function cropFrame(box: Box | null, frame: SketchFrame): SketchFrame | null {
  if (!box) return null;
  const bw = box.x1 - box.x0;
  const bh = box.y1 - box.y0;
  if (bw <= 0 || bh <= 0 || bw > 130) return null;
  const k = Math.min(1.6, Math.max(1, Math.min(120 / bw, 92 / bh)));
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  return { x: frame.x + frame.s * (100 - k * cx), y: frame.y + frame.s * (50 - k * cy), s: frame.s * k };
}

/** A canvas box in world units, through a frame. */
export function worldBox(b: Box, frame: SketchFrame): Box {
  return { x0: frame.x + b.x0 * frame.s, y0: frame.y + b.y0 * frame.s, x1: frame.x + b.x1 * frame.s, y1: frame.y + b.y1 * frame.s };
}

/* ───────────── labels in the margins ───────────── */

/** How a label meets its point: a dot on the point (pins), an arrow head (sketch labels), or no leader. */
export type LeaderMode = "dot" | "arrow" | "none";

/** The labels around one drawing: its box (world units), the zone's horizontal span and vertical range. */
export class MarginLabels {
  private readonly taken: LabelRect[] = [];

  constructor(
    private readonly measure: Measure,
    private readonly box: Box,
    private readonly span: [number, number],
    private readonly range: [number, number],
    private readonly size: number
  ) {}

  /** A text written on the drawing itself: no margin label may cover it. */
  reserve(r: LabelRect): void {
    this.taken.push(r);
  }

  /** A label beside the drawing, level with `at`; null when neither margin has room left. */
  place(text: string, at: Pt, color: TableauColor, mode: LeaderMode): SketchLabelPlan | null {
    const mid = (this.box.x0 + this.box.x1) / 2;
    const sides: ("left" | "right")[] = at.x <= mid ? ["left", "right"] : ["right", "left"];
    for (const side of sides) {
      const edge = side === "left" ? this.box.x0 - MARGIN_GAP : this.box.x1 + MARGIN_GAP;
      const maxW = side === "left" ? edge - this.span[0] : this.span[1] - edge;
      if (maxW < 90) continue;
      const { lines, w, s } = wrapText(this.measure, text, this.size, maxW);
      const lh = LINE_H * s;
      const extra = (lines.length - 1) * lh;
      const rectAt = (y: number): LabelRect => ({ top: y - ASC * s, bottom: y + extra + DESC * s, left: side === "left" ? edge - w : edge, right: side === "left" ? edge : edge + w });
      const lo = this.range[0] + ASC * s;
      const hi = this.range[1] - extra - DESC * s;
      if (hi < lo) continue;
      const start = Math.min(hi, Math.max(lo, at.y + 0.33 * s - extra / 2));
      let found: number | null = null;
      for (let d = 0; found === null && d <= hi - lo; d += 4) {
        for (const y of d ? [start - d, start + d] : [start]) {
          if (y < lo || y > hi || this.taken.some((o) => overlaps(o, rectAt(y), 8, 6))) continue;
          found = y;
          break;
        }
      }
      if (found === null) continue;
      const y0 = found;
      this.taken.push(rectAt(y0));
      const anchor: TextPlan["anchor"] = side === "left" ? "end" : "start";
      const plans = lines.map((src, i): TextPlan => ({ id: null, x: edge, y: y0 + i * lh, size: s, color, anchor, maxW, src }));
      const fx = side === "left" ? edge + 6 : edge - 6;
      const fy = y0 - 0.33 * s + extra / 2;
      const leader: SketchLabelPlan["leader"] = mode !== "none" && Math.hypot(at.x - fx, at.y - fy) >= 10 ? [fx, fy, at.x, at.y] : null;
      return { text: plans[0], more: plans.slice(1), leader, badge: null, dot: mode === "dot" };
    }
    return null;
  }
}

/* ───────────── callouts on a trace ───────────── */

/** Whether the segment meets the rectangle grown by `m` (Liang–Barsky clipping). */
function crosses(x1: number, y1: number, x2: number, y2: number, r: LabelRect, m: number): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const edges: [number, number][] = [
    [-dx, x1 - (r.left - m)],
    [dx, r.right + m - x1],
    [-dy, y1 - (r.top - m)],
    [dy, r.bottom + m - y1],
  ];
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
    } else if (p < 0) t0 = Math.max(t0, q / p);
    else t1 = Math.min(t1, q / p);
    if (t0 > t1) return false;
  }
  return true;
}

/** The polyline resampled every `step` units (a steep upstroke keeps its points), sorted by x. */
function densify(curve: readonly [number, number][], step: number): [number, number][] {
  const out: [number, number][] = [];
  curve.forEach(([x, y], i) => {
    if (i > 0) {
      const [px, py] = curve[i - 1];
      const n = Math.ceil(Math.hypot(x - px, y - py) / step);
      for (let k = 1; k < n; k++) out.push([px + ((x - px) * k) / n, py + ((y - py) * k) / n]);
    }
    out.push([x, y]);
  });
  return out.sort((a, b) => a[0] - b[0]);
}

export class TraceLabels {
  private readonly taken: LabelRect[] = [];
  /** The curve every 3 units, by x: a callout never covers it. */
  private readonly pts: [number, number][];
  /** The straight lines drawn with the trace (axes, dashed thresholds, baseline): no callout crosses them. */
  private readonly rules: [number, number, number, number][] = [];
  /** Every named point of the trace, where a dot may come: no callout covers one, no leader runs through one. */
  private readonly dots: [number, number][] = [];
  /** The leaders already drawn: no callout covers one. */
  private readonly leaders: [number, number, number, number][] = [];

  constructor(
    private readonly measure: Measure,
    private readonly span: [number, number],
    private readonly range: [number, number],
    private readonly size: number,
    /** The curve's samples in world units. */
    curve: readonly [number, number][]
  ) {
    this.pts = densify(curve, 3);
  }

  /** A text already on the trace (a tick value, an axis name): no callout may cover it. */
  reserve(r: LabelRect): void {
    this.taken.push(r);
  }

  /** A horizontal or vertical line of the trace. */
  rule(x1: number, y1: number, x2: number, y2: number): void {
    this.rules.push([x1, y1, x2, y2]);
  }

  /** A named point of the trace (the QT interval sits off the curve). */
  mark(x: number, y: number): void {
    this.dots.push([x, y]);
  }

  /** Whether a callout for `at` may sit at `r`; `strict`: off the dots of the other points and the leaders too. */
  private free(r: LabelRect, at: Pt, strict: boolean): boolean {
    if (this.taken.some((o) => overlaps(o, r, 8, 5))) return false;
    if (strict && this.dots.some(([x, y]) => x > r.left - 7 && x < r.right + 7 && y > r.top - 7 && y < r.bottom + 7 && Math.hypot(x - at.x, y - at.y) > 1)) return false;
    if (strict && this.leaders.some(([x1, y1, x2, y2]) => crosses(x1, y1, x2, y2, r, 4))) return false;
    const { pts } = this;
    let lo = 0;
    let hi = pts.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pts[mid][0] < r.left - 6) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < pts.length && pts[i][0] < r.right + 6; i++) if (pts[i][1] > r.top - 6 && pts[i][1] < r.bottom + 6) return false;
    for (const [x1, y1, x2, y2] of this.rules) {
      if (Math.max(x1, x2) > r.left - 4 && Math.min(x1, x2) < r.right + 4 && Math.max(y1, y2) > r.top - 4 && Math.min(y1, y2) < r.bottom + 4) return false;
    }
    return true;
  }

  /** Whether a leader to `at` would cross a callout, a text of the trace or the dot of another point. */
  private blocked(seg: SketchLabelPlan["leader"], at: Pt): boolean {
    if (!seg) return false;
    const [x1, y1, x2, y2] = seg;
    return (
      this.taken.some((o) => crosses(x1, y1, x2, y2, o, 2)) ||
      this.dots.some(([x, y]) => Math.hypot(x - at.x, y - at.y) > 1 && crosses(x1, y1, x2, y2, { top: y, bottom: y, left: x, right: x }, 5))
    );
  }

  /** A callout on the side the point asks for, else the nearest free side; a dot on the curve and a leader to it. */
  place(text: string, at: Pt, side: TraceSide, color: TableauColor): SketchLabelPlan {
    const maxW = 230;
    const { lines, w, s } = wrapText(this.measure, text, this.size, maxW);
    const lh = LINE_H * s;
    const extra = (lines.length - 1) * lh;
    const rectOf = (x: number, y: number, anchor: TextPlan["anchor"]): LabelRect => {
      const left = anchor === "middle" ? x - w / 2 : anchor === "end" ? x - w : x;
      return { top: y - ASC * s, bottom: y + extra + DESC * s, left, right: left + w };
    };
    const inSpan = (x: number, anchor: TextPlan["anchor"]): number => {
      const r = rectOf(x, 0, anchor);
      if (r.left < this.span[0]) return x + (this.span[0] - r.left);
      if (r.right > this.span[1]) return x - (r.right - this.span[1]);
      return x;
    };
    // From the callout's nearest edge to the point, unless the callout touches it.
    const leaderOf = (r: LabelRect): SketchLabelPlan["leader"] => {
      const nx = Math.max(r.left, Math.min(at.x, r.right));
      const ny = Math.max(r.top + 2, Math.min(at.y, r.bottom));
      const d = Math.hypot(at.x - nx, at.y - ny);
      return d >= 14 ? [nx + ((at.x - nx) * 4) / d, ny + ((at.y - ny) * 4) / d, at.x, at.y] : null;
    };
    const order: Record<TraceSide, TraceSide[]> = {
      up: ["up", "down", "right", "left"],
      down: ["down", "up", "right", "left"],
      left: ["left", "right", "up", "down"],
      right: ["right", "left", "up", "down"],
    };
    // The free spot nearest to the point, on the side it asks for unless another is much nearer: above or
    // below it, slid sideways when its neighbours took the place, outwards first so that the callouts of
    // one ECG complex fan out. When none is free, the same search may cover the other dots and leaders.
    const out = at.x < (this.span[0] + this.span[1]) / 2 ? -1 : 1;
    let chosen: { x: number; y: number; anchor: TextPlan["anchor"] } | null = null;
    for (const strict of [true, false]) {
      let best = Infinity;
      order[side].forEach((dir, k) => {
        const anchor: TextPlan["anchor"] = dir === "left" ? "end" : dir === "right" ? "start" : "middle";
        const vertical = dir === "up" || dir === "down";
        for (let step = 0; step < 9; step++) {
          const off = 16 + step * 0.8 * s;
          for (const shift of vertical ? [0, 40, -40, 80, -80, 120, -120, 160, -160] : [0, -26, 26, -52, 52]) {
            const x = inSpan(dir === "left" ? at.x - off : dir === "right" ? at.x + off : at.x + shift * out, anchor);
            const y = (dir === "up" ? at.y - off - DESC * s - extra : dir === "down" ? at.y + off + ASC * s : at.y + 0.33 * s - extra / 2) + (vertical ? 0 : shift);
            const r = rectOf(x, y, anchor);
            if (r.top < this.range[0] || r.bottom > this.range[1]) continue;
            const score = Math.hypot((r.left + r.right) / 2 - at.x, (r.top + r.bottom) / 2 - at.y) + k * 40;
            if (score < best && this.free(r, at, strict) && !(strict && this.blocked(leaderOf(r), at))) {
              best = score;
              chosen = { x, y, anchor };
            }
          }
        }
      });
      if (chosen) break;
    }
    if (!chosen) {
      const asked = side === "down" ? at.y + 16 + ASC * s : at.y - 16 - DESC * s - extra;
      const y = Math.max(this.range[0] + ASC * s, Math.min(this.range[1] - extra - DESC * s, asked));
      chosen = { x: inSpan(at.x, "middle"), y, anchor: "middle" };
    }
    const r = rectOf(chosen.x, chosen.y, chosen.anchor);
    this.taken.push(r);
    const leader = leaderOf(r);
    if (leader) this.leaders.push(leader);
    const { x: tx, y: ty, anchor } = chosen;
    const plans = lines.map((src, i): TextPlan => ({ id: null, x: tx, y: ty + i * lh, size: s, color, anchor, maxW, src }));
    return { text: plans[0], more: plans.slice(1), leader, badge: null, dot: true };
  }
}

/* ───────────── figures: tree, cascade, cycle ───────────── */

export interface FigureNode {
  rect: Rect;
  lines: TextPlan[];
  color: TableauColor;
  tone: "root" | "node" | "leaf" | "center";
  src: string;
}
export type FigureItem =
  | { t: "node"; node: FigureNode }
  | { t: "link"; d: string; color: TableauColor; tip: boolean; end: [number, number]; from: [number, number] };

const f1 = (n: number): string => (Math.round(n * 10) / 10).toString();
const fl = (n: number): number => Math.max(FIG_FLOOR, n);

/** A text in its box, centred on `cx` from `top` down: its lines wrapped within `maxW`. */
function node(measure: Measure, src: string, size: number, maxW: number, cx: number, top: number, color: TableauColor, tone: FigureNode["tone"], padX: number, padY: number): FigureNode {
  const { lines, w, s } = wrapText(measure, src, size, maxW);
  const lh = LINE_H * s;
  const h = (lines.length - 1) * lh + (ASC + DESC) * s + 2 * padY;
  const width = w + 2 * padX;
  const first = top + padY + ASC * s;
  return {
    rect: { x: cx - width / 2, y: top, w: width, h },
    color,
    tone,
    src,
    lines: lines.map((line, i): TextPlan => ({ id: null, x: cx, y: first + i * lh, size: s, color: tone === "leaf" ? "slate" : color, anchor: "middle", maxW, src: line })),
  };
}

/** Moves a node (its box and its lines). */
function moved(n: FigureNode, dx: number, dy: number): FigureNode {
  return { ...n, rect: { ...n.rect, x: n.rect.x + dx, y: n.rect.y + dy }, lines: n.lines.map((l) => ({ ...l, x: l.x + dx, y: l.y + dy })) };
}

const link = (pts: [number, number][], color: TableauColor, tip: boolean): FigureItem => ({
  t: "link",
  d: `M${pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join("L")}`,
  color,
  tip,
  end: pts[pts.length - 1],
  from: pts[pts.length - 2] ?? pts[0],
});

/** A classification: the root on top, 2–4 branches in columns under it, their leaves hanging below each. */
export function planTree(measure: Measure, R: Rect, root: string, branches: TableauTreeBranch[], color: TableauColor): FigureItem[] {
  let last: FigureItem[] = [];
  for (const k of [1, 0.9, 0.8]) {
    const { items, bottom } = treeAt(measure, R, root, branches, color, k);
    last = items;
    if (bottom <= R.y + R.h) break;
  }
  return last;
}

function treeAt(measure: Measure, R: Rect, root: string, branches: TableauTreeBranch[], color: TableauColor, k: number): { items: FigureItem[]; bottom: number } {
  const c = R.h < 320 ? 0.94 : 1;
  const n = Math.max(1, branches.length);
  const gap = 18;
  const colW = (R.w - (n - 1) * gap) / n;
  const cx = R.x + R.w / 2;
  const items: FigureItem[] = [];
  const top = node(measure, root, fl(30 * k * c), Math.min(R.w * 0.7, 480), cx, R.y, color, "root", 22, 10);
  items.push({ t: "node", node: top });
  const rowTop = top.rect.y + top.rect.h + 34 * k;
  const heads = branches.map((b, i) => node(measure, b.text, fl(26 * k * c), colW - 24, R.x + i * (colW + gap) + colW / 2, rowTop, color, "node", 12, 8));
  const headH = Math.max(0, ...heads.map((h) => h.rect.h));
  let bottom = rowTop + headH;
  heads.forEach((head, i) => {
    // Every branch box as tall as the tallest, its text centred in it.
    const pad = (headH - head.rect.h) / 2;
    const even: FigureNode = { ...moved(head, 0, pad), rect: { ...head.rect, h: headH } };
    const x0 = cx;
    const y0 = top.rect.y + top.rect.h + 3;
    const x1 = even.rect.x + even.rect.w / 2;
    const y1 = even.rect.y - 3;
    const my = (y0 + y1) / 2;
    items.push({ t: "link", d: `M${f1(x0)} ${f1(y0)}C${f1(x0)} ${f1(my)} ${f1(x1)} ${f1(my)} ${f1(x1)} ${f1(y1)}`, color, tip: false, end: [x1, y1], from: [x1, my] });
    items.push({ t: "node", node: even });
    let y = even.rect.y + headH;
    for (const leaf of branches[i].leaves) {
      const top2 = y + 16 * k;
      const leafNode = node(measure, leaf, fl(24 * k * c), colW - 8, x1, top2, color, "leaf", 4, 2);
      items.push(link([[x1, y + 3], [x1, top2]], "slate", false));
      items.push({ t: "node", node: leafNode });
      y = leafNode.rect.y + leafNode.rect.h;
    }
    bottom = Math.max(bottom, y);
  });
  return { items, bottom };
}

/** A sequence of 3–5 steps, top to bottom, an arrow between each. */
export function planCascade(measure: Measure, R: Rect, steps: string[], color: TableauColor): FigureItem[] {
  const c = R.h < 320 ? 0.94 : 1;
  const cx = R.x + R.w / 2;
  let last: FigureItem[] = [];
  for (const k of [1, 0.9, 0.8]) {
    const size = fl((steps.length >= 5 ? 25 : 27) * k * c);
    const arrow = (steps.length >= 5 ? 22 : 28) * k;
    const nodes = steps.map((step, i) => node(measure, step, size, R.w * 0.86, cx, 0, color, i === 0 ? "root" : "node", 20, 8));
    const width = Math.min(R.w * 0.92, Math.max(0, ...nodes.map((x) => x.rect.w)));
    const total = nodes.reduce((sum, x) => sum + x.rect.h, 0) + (steps.length - 1) * arrow;
    const items: FigureItem[] = [];
    let y = R.y + Math.max(0, (R.h - total) / 2);
    nodes.forEach((raw, i) => {
      const placed = moved({ ...raw, rect: { ...raw.rect, x: cx - width / 2, w: width } }, 0, y);
      if (i > 0) items.push(link([[cx, y - arrow + 4], [cx, y - 5]], color, true));
      items.push({ t: "node", node: placed });
      y += placed.rect.h + arrow;
    });
    last = items;
    if (total <= R.h) break;
  }
  return last;
}

/** A loop of 3–6 stages around an ellipse, arrows between them, an optional centre. */
export function planCycle(measure: Measure, R: Rect, nodes: string[], center: string, color: TableauColor): FigureItem[] {
  const n = Math.max(1, nodes.length);
  const c = R.h < 320 ? 0.94 : 1;
  const size = fl((n >= 6 ? 23 : n >= 5 ? 24 : 26) * c);
  const maxW = Math.min(210, R.w * 0.3);
  const cx = R.x + R.w / 2;
  const cy = R.y + R.h / 2;
  const raw = nodes.map((src) => node(measure, src, size, maxW, 0, 0, color, "node", 12, 7));
  const bw = Math.max(0, ...raw.map((x) => x.rect.w));
  const bh = Math.max(0, ...raw.map((x) => x.rect.h));
  const rx = Math.max(120, R.w / 2 - bw / 2 - 6);
  const ry = Math.max(70, R.h / 2 - bh / 2 - 4);
  const angle = (i: number): number => -Math.PI / 2 + (2 * Math.PI * i) / n;
  const placed = raw.map((x, i) => moved(x, cx + rx * Math.cos(angle(i)), cy + ry * Math.sin(angle(i)) - x.rect.h / 2));
  const inside = (b: Rect, x: number, y: number, pad: number): boolean => x > b.x - pad && x < b.x + b.w + pad && y > b.y - pad && y < b.y + b.h + pad;
  const items: FigureItem[] = [];
  if (center.trim()) {
    const mid = node(measure, center, size + 1, Math.min(rx * 0.9, 240), cx, 0, color, "center", 16, 8);
    items.push({ t: "node", node: moved(mid, 0, cy - mid.rect.h / 2) });
  }
  placed.forEach((x, i) => {
    items.push({ t: "node", node: x });
    if (n < 2) return;
    const next = placed[(i + 1) % n];
    // Along the ellipse, from where it leaves this box to where it meets the next one.
    const a0 = angle(i);
    const a1 = angle(i + 1);
    const pts: [number, number][] = [];
    for (let s = 0; s <= 48; s++) {
      const a = a0 + ((a1 - a0) * s) / 48;
      const px = cx + rx * Math.cos(a);
      const py = cy + ry * Math.sin(a);
      if (!inside(x.rect, px, py, 8) && !inside(next.rect, px, py, 10)) pts.push([px, py]);
    }
    if (pts.length >= 2) items.push(link(pts, color, true));
  });
  return items;
}
