import { visibleLength, visibleText } from "@/lib/ai/tableau/text";
import type { TableauColor } from "@/lib/ai/tableau/types";
import { plainWords } from "@/lib/ai/tableau/plates";
import { parseSketchPath, type SketchFrame } from "@/lib/ai/tableau/sketch";
import type { TraceSide } from "@/lib/ai/tableau/traces";

/**
 * The names around a drawing (flow.ts calls these, visuals.ts writes them).
 *
 *  - Labels in the margins (plates, sketches): beside the drawing, on the side of the point they name and
 *    at its height, never over one another; a leader runs to the point.
 *  - Callouts on a trace: above, below or beside their point, never over the curve nor over one another.
 *  - Sketch v2: a drawing that leaves its canvas half empty is centred and enlarged.
 *
 * Text is wrapped on two lines before it shrinks, and never shrinks under FIG_FLOOR. Everything is in page
 * units; the AI never sends a coordinate.
 */

/** Width and size of a text on one line, shrunk to `maxW` when given. */
export type Measure = (src: string, size: number, maxW?: number) => { w: number; s: number };

/** A label on one line, where it goes. */
export interface TextPlan {
  x: number;
  y: number;
  size: number;
  color: TableauColor;
  anchor: "start" | "middle" | "end";
  maxW?: number;
  src: string;
}

/** A numbered disc: the number of a link of a chain, a legend on a plate, or a sketch label "1"–"9" set on the drawing. */
export interface Badge {
  n: number;
  cx: number;
  cy: number;
  r: number;
  color: TableauColor;
}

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

/** Text laid out here is never written smaller. */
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
      const plans = lines.map((src, i): TextPlan => ({ x: edge, y: y0 + i * lh, size: s, color, anchor, maxW, src }));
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
    const plans = lines.map((src, i): TextPlan => ({ x: tx, y: ty + i * lh, size: s, color, anchor, maxW, src }));
    return { text: plans[0], more: plans.slice(1), leader, badge: null, dot: true };
  }
}
