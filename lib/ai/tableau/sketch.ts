/**
 * Mode Tableau — free drawings (the `sketch` op).
 *
 * The model draws on its own 200 × 100 canvas (x to the right, y down) with
 * SVG path strings; the client layout decides where that canvas sits on the
 * board and how big it is. Shared by the server (repair) and the client
 * (placement): no dependency, safe in a client chunk.
 *
 * A path is parsed into absolute segments and written back from numbers
 * only, so the board never receives anything but M/L/C/S/Q/T/A/Z commands
 * and finite, clamped numbers, whatever the model sent.
 */

export const SKETCH_W = 200;
export const SKETCH_H = 100;
/** How far outside the canvas a coordinate may stray before it is clamped. */
const SKETCH_PAD = 6;

export type SketchCommand = "M" | "L" | "C" | "S" | "Q" | "T" | "A" | "Z";
export type SketchSegment = { c: SketchCommand; v: number[] };
/** Where a canvas sits on the board: its top-left corner, and board units per canvas unit. */
export type SketchFrame = { x: number; y: number; s: number };

const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 };
const TOKENS = /[MLHVCSQTAZmlhvcsqtaz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
const COMMAND = /^[a-z]$/i;

const clampTo = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const round1 = (n: number): number => Math.round(n * 10) / 10;

/**
 * The absolute segments of a path (H and V become L); null when it does not
 * start with a move or draws nothing. Stops at the first malformed command,
 * and after `maxSegments` segments.
 */
export function parseSketchPath(d: string, maxSegments: number): SketchSegment[] | null {
  const tokens = d.match(TOKENS);
  if (!tokens) return null;
  const segments: SketchSegment[] = [];
  let command = "";
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let i = 0;
  while (i < tokens.length && segments.length < maxSegments) {
    const token = tokens[i];
    if (COMMAND.test(token)) {
      i += 1;
      if (token === "Z" || token === "z") {
        if (segments.length > 0 && segments[segments.length - 1].c !== "Z") segments.push({ c: "Z", v: [] });
        cx = sx;
        cy = sy;
        command = "";
      } else {
        command = token;
      }
      continue;
    }
    const upper = command.toUpperCase();
    const arity = ARITY[upper];
    // Numbers before any command, or right after a close: the path ends here.
    if (!arity) break;
    const args = tokens.slice(i, i + arity);
    if (args.length < arity || args.some((t) => COMMAND.test(t))) break;
    const a = args.map(Number);
    if (!a.every(Number.isFinite)) break;
    i += arity;
    const relative = command !== upper;
    const ox = relative ? cx : 0;
    const oy = relative ? cy : 0;
    if (upper === "H") {
      cx = a[0] + ox;
      segments.push({ c: "L", v: [cx, cy] });
    } else if (upper === "V") {
      cy = a[0] + oy;
      segments.push({ c: "L", v: [cx, cy] });
    } else if (upper === "A") {
      cx = a[5] + ox;
      cy = a[6] + oy;
      segments.push({ c: "A", v: [Math.abs(a[0]), Math.abs(a[1]), a[2], a[3] ? 1 : 0, a[4] ? 1 : 0, cx, cy] });
    } else {
      // M L T C S Q: every pair is a point.
      const v = a.map((n, k) => n + (k % 2 ? oy : ox));
      cx = v[v.length - 2];
      cy = v[v.length - 1];
      segments.push({ c: upper as SketchCommand, v });
      if (upper === "M") {
        sx = cx;
        sy = cy;
        // Pairs after a move are lines (SVG rule).
        command = relative ? "l" : "L";
      }
    }
  }
  if (segments.length < 2 || segments[0].c !== "M") return null;
  return segments.some((s) => s.c !== "M" && s.c !== "Z") ? segments : null;
}

/** The path written back from numbers only: absolute, on the canvas (± a small margin), one decimal. */
export function normalizeSketchPath(raw: unknown, maxSegments: number): { d: string; segments: number } | null {
  if (typeof raw !== "string") return null;
  const segments = parseSketchPath(raw.slice(0, 4000), maxSegments);
  if (!segments) return null;
  const x = (n: number) => round1(clampTo(n, -SKETCH_PAD, SKETCH_W + SKETCH_PAD));
  const y = (n: number) => round1(clampTo(n, -SKETCH_PAD, SKETCH_H + SKETCH_PAD));
  const d = segments
    .map(({ c, v }) =>
      c === "A"
        ? `A${round1(Math.min(v[0], 2 * SKETCH_W))} ${round1(Math.min(v[1], 2 * SKETCH_W))} ${round1(v[2] % 360)} ${v[3]} ${v[4]} ${x(v[5])} ${y(v[6])}`
        : c + v.map((n, k) => (k % 2 ? y(n) : x(n))).join(" ")
    )
    .join("");
  return { d, segments: segments.length };
}

/**
 * A repaired path in board units (the canvas scaled and moved into `frame`),
 * with its end point and the point it arrives from (an arrow tip's direction).
 */
export function placeSketchPath(d: string, frame: SketchFrame): { d: string; end: [number, number]; from: [number, number] } | null {
  const segments = parseSketchPath(d, 400);
  if (!segments) return null;
  const { x: fx, y: fy, s } = frame;
  let start: [number, number] = [fx, fy];
  let end: [number, number] = [fx, fy];
  let from: [number, number] = [fx, fy];
  const parts = segments.map(({ c, v }) => {
    const before = end;
    if (c === "Z") {
      from = before;
      end = start;
      return "Z";
    }
    const w = c === "A" ? [v[0] * s, v[1] * s, v[2], v[3], v[4], fx + v[5] * s, fy + v[6] * s] : v.map((n, k) => (k % 2 ? fy : fx) + n * s);
    end = [w[w.length - 2], w[w.length - 1]];
    if (c === "M") start = end;
    const control: [number, number] | null = c === "C" ? [w[2], w[3]] : c === "S" || c === "Q" ? [w[0], w[1]] : null;
    from = control && Math.hypot(control[0] - end[0], control[1] - end[1]) > 0.5 ? control : before;
    return c + w.map((n) => String(round1(n))).join(" ");
  });
  return { d: parts.join(""), end, from };
}
