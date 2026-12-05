import { f1, type Rng } from "./clock";

/** Hand-drawn path generators (prototype lines 324–364). */

export type Pt = [number, number];

/** Catmull-Rom → cubic Bézier. */
export function crPath(pts: Pt[]): string {
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    d += `C${f1(p1[0] + (p2[0] - p0[0]) / 6)} ${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)} ${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${f1(p2[0])} ${f1(p2[1])}`;
  }
  return d;
}

export interface Paths {
  /** A hand-drawn line; with `side`, its bow falls on that side of the direction x1 → x2 (+1: below a left-to-right line). */
  rLine(x1: number, y1: number, x2: number, y2: number, wob?: number, side?: 1 | -1): string;
  rEllipse(cx: number, cy: number, rx: number, ry: number, over?: number): string;
  rArc(cx: number, cy: number, r: number, a0: number, a1: number): string;
  rWave(x1: number, x2: number, y: number, amp?: number, per?: number): string;
  headPath(x: number, y: number, ang: number, size?: number): string;
}

export function createPaths(rng: Rng): Paths {
  const { rnd, jit } = rng;
  return {
    rLine(x1, y1, x2, y2, wob = 1, side) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const n = Math.max(2, Math.round(len / 110));
      // Same draws either way, so the strokes after this one keep their wobble.
      let bow = jit(len * 0.011) * wob;
      if (side) bow = Math.abs(bow) * side;
      const pts: Pt[] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const b = Math.sin(Math.PI * t) * bow + (i > 0 && i < n ? jit(1.2 * wob) : jit(0.7));
        pts.push([x1 + dx * t + nx * b, y1 + dy * t + ny * b]);
      }
      return crPath(pts);
    },
    // A marker circle that overshoots its start.
    rEllipse(cx, cy, rx, ry, over = 0.2) {
      const a0 = -Math.PI * (0.6 + rnd() * 0.3);
      const sweep = Math.PI * 2 * (1 + over);
      const n = 28;
      const tilt = jit(Math.min(0.06, 5 / Math.max(rx, 1)));
      const pts: Pt[] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const a = a0 + sweep * t;
        const k = 1 + jit(0.03) + t * 0.06;
        const x = Math.cos(a) * rx * k;
        const y = Math.sin(a) * ry * k;
        pts.push([cx + x * Math.cos(tilt) - y * Math.sin(tilt), cy + x * Math.sin(tilt) + y * Math.cos(tilt)]);
      }
      return crPath(pts);
    },
    rArc(cx, cy, r, a0, a1) {
      const pts: Pt[] = [];
      const n = 10;
      for (let i = 0; i <= n; i++) {
        const a = ((a0 + (a1 - a0) * (i / n)) * Math.PI) / 180;
        const k = r + jit(0.8);
        pts.push([cx + Math.cos(a) * k, cy + Math.sin(a) * k]);
      }
      return crPath(pts);
    },
    rWave(x1, x2, y, amp = 3.6, per = 22) {
      const pts: Pt[] = [];
      for (let x = x1, i = 0; x <= x2 + 0.1; x += per / 4, i++) pts.push([x, y + (i % 2 ? (i % 4 === 1 ? -amp : amp) : 0) + jit(0.6)]);
      return crPath(pts);
    },
    headPath(x, y, ang, size = 15) {
      const a1 = ang + Math.PI * 0.8 + jit(0.06);
      const a2 = ang - Math.PI * 0.8 + jit(0.06);
      return `M${f1(x + Math.cos(a1) * size)} ${f1(y + Math.sin(a1) * size)}L${f1(x)} ${f1(y)}L${f1(x + Math.cos(a2) * size)} ${f1(y + Math.sin(a2) * size)}`;
    },
  };
}
