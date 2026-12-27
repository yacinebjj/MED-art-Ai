import { STAGE_HEIGHT, STAGE_WIDTH } from "@/lib/slides/constants";

/**
 * The pen of the Slides presentation, without React: strokes live in the
 * slide's own 1280 × 720 frame, never in screen pixels. Full screen, a
 * resized window, a turned phone: the same numbers fall on the same word.
 */

export const INK_COLORS = ["#F6F1E7", "#7FE3F4", "#FFD15C", "#FF8674"] as const;
/** Pen, highlighter: thin, medium, thick. */
const WIDTHS = [
  [3, 6, 11],
  [18, 30, 46],
] as const;
export const ERASER_RADII = [12, 22, 38] as const;
export const MARKER_OPACITY = 0.34;

export interface Stroke {
  /** 0: pen. 1: highlighter. */
  tool: 0 | 1;
  color: 0 | 1 | 2 | 3;
  size: 0 | 1 | 2;
  /** x, y, x, y… in the slide's frame. */
  points: readonly number[];
}

export const strokeWidth = ({ tool, size }: Pick<Stroke, "tool" | "size">): number => WIDTHS[tool][size];

/**
 * A point of the screen in the slide's frame. `rect` is the slide's box on
 * screen (getBoundingClientRect); `turned`: the slide is shown rotated a
 * quarter turn clockwise (landscape on a phone held upright).
 */
export function stagePoint(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number }, turned = false): [number, number] {
  const across = (clientX - rect.left) / (rect.width || 1);
  const down = (clientY - rect.top) / (rect.height || 1);
  const x = (turned ? down : across) * STAGE_WIDTH;
  const y = (turned ? 1 - across : down) * STAGE_HEIGHT;
  return [Math.min(STAGE_WIDTH, Math.max(0, x)), Math.min(STAGE_HEIGHT, Math.max(0, y))];
}

// ─── drawing ───────────────────────────────────────────────────────────────

/** Closer than this to the last kept point: adds nothing to the line. */
const MIN_STEP = 1.6;

export function addPoint(points: number[], x: number, y: number): boolean {
  const n = points.length;
  if (n >= 2 && Math.hypot(x - points[n - 2], y - points[n - 1]) < MIN_STEP) return false;
  points.push(x, y);
  return true;
}

/** Removes what a straight line already says, never leaving a gap wide enough to round a corner. */
export function thin(points: readonly number[]): number[] {
  if (points.length <= 4) return [...points];
  const kept = [points[0], points[1]];
  for (let i = 2; i < points.length - 2; i += 2) {
    const [ax, ay] = [kept[kept.length - 2], kept[kept.length - 1]];
    const straight = distanceToSegment(points[i], points[i + 1], ax, ay, points[i + 2], points[i + 3]) < 0.4;
    if (!straight || Math.hypot(points[i + 2] - ax, points[i + 3] - ay) > 12) kept.push(points[i], points[i + 1]);
  }
  kept.push(points[points.length - 2], points[points.length - 1]);
  return kept;
}

const at = (value: number) => Math.round(value * 10) / 10;

/** The stroke as an SVG path: a dot, or a smooth line through the middle of each step. */
export function strokePath(points: readonly number[]): string {
  if (points.length < 2) return "";
  let d = `M${at(points[0])} ${at(points[1])}`;
  if (points.length === 2) return `${d}l.01 0`;
  for (let i = 2; i < points.length - 2; i += 2) {
    d += `Q${at(points[i])} ${at(points[i + 1])} ${at((points[i] + points[i + 2]) / 2)} ${at((points[i + 1] + points[i + 3]) / 2)}`;
  }
  return `${d}L${at(points[points.length - 2])} ${at(points[points.length - 1])}`;
}

// ─── erasing ───────────────────────────────────────────────────────────────

function distanceToSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** The stroke's points with none further than 3 units apart: an eraser cuts a long straight line where it passes. */
function dense(points: readonly number[]): number[] {
  const out = [points[0], points[1]];
  for (let i = 2; i < points.length; i += 2) {
    const [ax, ay, bx, by] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 3));
    for (let k = 1; k <= steps; k += 1) out.push(ax + ((bx - ax) * k) / steps, ay + ((by - ay) * k) / steps);
  }
  return out;
}

function far(points: readonly number[], ax: number, ay: number, bx: number, by: number, reach: number): boolean {
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < points.length; i += 2) {
    left = Math.min(left, points[i]);
    right = Math.max(right, points[i]);
    top = Math.min(top, points[i + 1]);
    bottom = Math.max(bottom, points[i + 1]);
  }
  return Math.max(ax, bx) < left - reach || Math.min(ax, bx) > right + reach || Math.max(ay, by) < top - reach || Math.min(ay, by) > bottom + reach;
}

/** Rubs out what the eraser touched from a to b: a stroke is cut, not removed whole. The same array when nothing was touched. */
export function erase(strokes: readonly Stroke[], ax: number, ay: number, bx: number, by: number, radius: number): readonly Stroke[] {
  let changed = false;
  const out: Stroke[] = [];
  for (const stroke of strokes) {
    const reach = radius + strokeWidth(stroke) / 2;
    if (far(stroke.points, ax, ay, bx, by, reach)) {
      out.push(stroke);
      continue;
    }
    const points = dense(stroke.points);
    const pieces: number[][] = [[]];
    let cut = false;
    for (let i = 0; i < points.length; i += 2) {
      if (distanceToSegment(points[i], points[i + 1], ax, ay, bx, by) > reach) {
        pieces[pieces.length - 1].push(points[i], points[i + 1]);
        continue;
      }
      cut = true;
      if (pieces[pieces.length - 1].length > 0) pieces.push([]);
    }
    if (!cut) {
      out.push(stroke);
      continue;
    }
    changed = true;
    // A crumb of a line is not left behind.
    for (const piece of pieces) if (piece.length >= 6) out.push({ ...stroke, points: thin(piece) });
  }
  return changed ? out : strokes;
}

// ─── keeping ───────────────────────────────────────────────────────────────

/** Half a unit is finer than any screen shows. */
const PRECISION = 2;

/** Steps between points, as small whole numbers: a full page of handwriting is some 20 kB. */
export function encodeInk(strokes: readonly Stroke[]): string {
  return JSON.stringify(
    strokes.map(({ tool, color, size, points }) => {
      const out: number[] = [tool, color, size];
      let [px, py] = [0, 0];
      for (let i = 0; i < points.length; i += 2) {
        const [x, y] = [Math.round(points[i] * PRECISION), Math.round(points[i + 1] * PRECISION)];
        out.push(x - px, y - py);
        [px, py] = [x, y];
      }
      return out;
    })
  );
}

/** [] for anything that is not a drawing of this version. */
export function decodeInk(text: string | null): Stroke[] {
  if (!text) return [];
  try {
    const raw: unknown = JSON.parse(text);
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((entry): Stroke[] => {
      if (!Array.isArray(entry) || entry.length < 5 || entry.length % 2 === 0 || !entry.every((n) => Number.isInteger(n))) return [];
      const [tool, color, size, ...steps] = entry as number[];
      if (tool < 0 || tool > 1 || color < 0 || color > 3 || size < 0 || size > 2) return [];
      const points: number[] = [];
      let [x, y] = [0, 0];
      for (let i = 0; i < steps.length; i += 2) {
        x += steps[i];
        y += steps[i + 1];
        points.push(x / PRECISION, y / PRECISION);
      }
      return [{ tool: tool as Stroke["tool"], color: color as Stroke["color"], size: size as Stroke["size"], points }];
    });
  } catch {
    return [];
  }
}
