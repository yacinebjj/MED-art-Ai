import { ABORT, clamp, ease, el, f1, tween, type Ctx, type Ease } from "./clock";
import { classes, type Board, type ItemBox } from "./board";
import type { PenColor, PenMode } from "./pen";
import type { TableauColor } from "@/lib/ai/tableau/types";

/** Strokes: stroke-dash reveal with the pen riding the path (prototype lines 365–422). */

export interface StrokeOpts {
  speed?: number;
  min?: number;
  max?: number;
  ez?: Ease;
  /** Pen colour while drawing; null hides the pen. Defaults to the ink colour. */
  pen?: PenColor | null;
  color?: PenColor;
  /** What the pen pill says while this stroke is traced (handwriting symbols: "write"). */
  mode?: PenMode;
  attrs?: Record<string, string>;
}

export function pathEl(B: Board, layer: Element, d: string, color: TableauColor, w = 3.4, extra?: Record<string, string>): SVGPathElement {
  const p = el("path", { d, class: classes(B, "ink", `k-${color}`), "stroke-width": w }, layer);
  if (extra) for (const key in extra) p.setAttribute(key, extra[key]);
  return p;
}

export async function stroke(B: Board, ctx: Ctx, p: SVGPathElement, o: StrokeOpts = {}): Promise<SVGPathElement> {
  if (ctx.aborted) throw ABORT;
  if (ctx.ff) return p;
  const len = p.getTotalLength();
  const color = o.pen === undefined ? o.color : o.pen;
  p.style.strokeDasharray = `${len} ${len + 4}`;
  p.style.strokeDashoffset = `${len}`;
  const dur = clamp(len / (o.speed || 950), o.min || 0.14, o.max || 1.3);
  // The pen rides the path through samples taken once each (40 a second of drawing), not a getPointAtLength
  // every frame: on a long path (a trace, a plate's outline) that call is what costs, on phones above all.
  const n = color ? Math.max(6, Math.min(160, Math.round(dur * 40))) : 0;
  const pts = new Float64Array(2 * n + 2).fill(NaN);
  const sample = (i: number): void => {
    if (!Number.isNaN(pts[2 * i])) return;
    const q = p.getPointAtLength((len * i) / n);
    pts[2 * i] = q.x;
    pts[2 * i + 1] = q.y;
  };
  await tween(
    ctx,
    dur,
    (e) => {
      p.style.strokeDashoffset = `${len * (1 - e)}`;
      if (color) {
        const f = Math.min(n, Math.max(0, e * n));
        const i = Math.min(n - 1, Math.floor(f));
        const t = f - i;
        sample(i);
        sample(i + 1);
        B.pen.at(pts[2 * i] + (pts[2 * i + 2] - pts[2 * i]) * t, pts[2 * i + 1] + (pts[2 * i + 3] - pts[2 * i + 1]) * t, color, o.mode);
      }
    },
    o.ez || ease.io
  );
  p.style.strokeDasharray = "";
  p.style.strokeDashoffset = "";
  return p;
}

export function draw(B: Board, ctx: Ctx, layer: Element, d: string, color: TableauColor, w?: number, o: StrokeOpts = {}): Promise<SVGPathElement> {
  return stroke(B, ctx, pathEl(B, layer, d, color, w, o.attrs), Object.assign({ color }, o));
}

export async function line(B: Board, ctx: Ctx, layer: Element, x1: number, y1: number, x2: number, y2: number, color: TableauColor = "slate", w = 3.2, o?: StrokeOpts, side?: 1 | -1): Promise<SVGPathElement> {
  if (ctx.aborted) throw ABORT;
  return draw(B, ctx, layer, B.paths.rLine(x1, y1, x2, y2, 1, side), color, w, o);
}

export async function arrow(B: Board, ctx: Ctx, layer: Element, x1: number, y1: number, x2: number, y2: number, color: TableauColor = "blue", w = 3, bend = 0): Promise<void> {
  if (ctx.aborted) throw ABORT;
  const mx = (x1 + x2) / 2 - (y2 - y1) * bend;
  const my = (y1 + y2) / 2 + (x2 - x1) * bend;
  await draw(B, ctx, layer, `M${f1(x1)} ${f1(y1)}Q${f1(mx)} ${f1(my)} ${f1(x2)} ${f1(y2)}`, color, w);
  await draw(B, ctx, layer, B.paths.headPath(x2, y2, Math.atan2(y2 - my, x2 - mx), 14), color, w, { speed: 500 });
}

export async function circle(B: Board, ctx: Ctx, layer: Element, b: ItemBox, color: TableauColor = "red", pad = 14): Promise<SVGPathElement> {
  if (ctx.aborted) throw ABORT;
  return draw(B, ctx, layer, B.paths.rEllipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2 + pad * 1.3, b.h / 2 + pad * 1.05, 0.14), color, 3.2, { speed: 1300, max: 1.1 });
}

export async function underline(B: Board, ctx: Ctx, layer: Element, b: ItemBox, color: TableauColor = "red", wavy = false, w = 3): Promise<SVGPathElement> {
  if (ctx.aborted) throw ABORT;
  const y = b.y + b.h + 7;
  const { rLine, rWave } = B.paths;
  return draw(B, ctx, layer, wavy ? rWave(b.x - 4, b.x + b.w + 4, y) : rLine(b.x - 6, y + B.rng.jit(1.5), b.x + b.w + 6, y + B.rng.jit(2)), color, w, { speed: 900 });
}

export async function box(B: Board, ctx: Ctx, layer: Element, b: ItemBox, color: TableauColor = "slate", w = 2.6): Promise<void> {
  const { x, y, w: W, h: H } = b;
  const o = 5;
  const { jit } = B.rng;
  await line(B, ctx, layer, x - o, y + jit(2), x + W + o, y + jit(2), color, w);
  await line(B, ctx, layer, x + W + jit(2), y - o, x + W + jit(2), y + H + o, color, w);
  await line(B, ctx, layer, x + W + o, y + H + jit(2), x - o, y + H + jit(2), color, w);
  await line(B, ctx, layer, x + jit(2), y + H + o, x + jit(2), y - o, color, w);
}

/**
 * Realistic highlighter: wide, translucent, rough-edged, swept left→right then a lighter return pass. `tone`:
 * the yellow marker, or the pastel sage / soft blue ones behind the big titles.
 */
export async function highlight(B: Board, ctx: Ctx, b: ItemBox, tone: "hl" | "sage" | "sky" = "hl"): Promise<void> {
  if (ctx.aborted) throw ABORT;
  const { rLine } = B.paths;
  const { jit } = B.rng;
  const h = b.h * 0.8;
  const y = b.y + b.h * 0.56;
  const x0 = b.x - 18;
  const x1 = b.x + b.w + 20;
  const attrs: Record<string, string> = { class: tone === "hl" ? classes(B, "hl") : classes(B, "hl", `hl-${tone}`) };
  // The rough-edge filter is re-rendered on every camera move: phones and tablets draw the band without it.
  if (!B.lite) attrs.filter = `url(#${B.ids.rough})`;
  const p1 = el("path", Object.assign({ d: rLine(x0, y + jit(2), x1, y + jit(3), 0.5), "stroke-width": f1(h) }, attrs), B.layers.hl);
  await stroke(B, ctx, p1, { speed: 950, min: 0.55, max: 1.15, pen: tone, ez: ease.io });
  const p2 = el("path", Object.assign({ d: rLine(x1 - 16, y + h * 0.16, x0 + 50, y + h * 0.1, 0.5), "stroke-width": f1(h * 0.5), opacity: 0.55 }, attrs), B.layers.hl);
  await stroke(B, ctx, p2, { speed: 1500, min: 0.35, max: 0.8, pen: tone });
  // Dark board: dark ink on the bright yellow band (the pastel ones stay deep enough for light ink).
  if (tone === "hl" && b.g) b.g.classList.add(B.cls["on-hl"]);
}
