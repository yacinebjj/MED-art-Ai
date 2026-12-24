import { clamp, ease, el, f1, tween, type Ctx } from "./clock";
import { classes, type Board, type ItemBox } from "./board";
import type { Rect } from "./page";
import { createBalance, type Balance } from "./balance";
import { crPath, type Pt } from "./paths";
import { arrow, circle, draw, highlight, line, underline } from "./strokes";
import { drawWarn, oneLine, write, type TextBox } from "./handwriting";
import type { Badge, SketchLabelPlan, Spot, TextPlan } from "./figures";
import type { CardTone, GraphGeom, MarkOp, Placed, Seg, TextAt } from "./flow";
import type { DiagramItem } from "./diagrams";
import { mountPicture } from "./pictures";
import { TABLEAU_FILLS, type TableauColor, type TableauCurveShape, type TableauFill, type TableauGraph, type TableauSketchStroke } from "@/lib/ai/tableau/types";
import { placeSketchPath } from "@/lib/ai/tableau/sketch";

/**
 * Draws what flow.ts placed: the writing, the tables and the cards, the
 * diagrams and the graphs, the free drawings painted like atlas plates, and
 * the discs that name the structures of a real picture.
 */

export interface Scene {
  /** Written items by id, plus "table:left" / "table:right" (the column headers). */
  reg: Map<string, TextBox>;
  balance: Balance | null;
  /** What the laser can point at (labels, pins, boxes of a diagram, drawings), as they are drawn. */
  spots: Spot[];
  /** « Agrandir l'image ». */
  enlarge: string;
}

export function createScene(enlarge: string): Scene {
  return { reg: new Map(), balance: null, spots: [], enlarge };
}

/** Older drawings leave the laser: it points at what is on the screen. */
const SPOTS_KEPT = 60;

function writeAt(B: Board, ctx: Ctx, layer: Element, t: TextAt, follow = true, pace?: number): Promise<TextBox> {
  return write(B, ctx, layer, t.x, t.y, t.lay, { color: t.color, accent: t.accent, align: t.align, follow, pace });
}

/** A name placed by its left edge, its middle or its right edge, whatever its script. */
function writePlan(B: Board, ctx: Ctx, layer: Element, t: TextPlan, pace?: number): Promise<TextBox> {
  const lay = oneLine(B, t.src, t.size, t.maxW);
  const align = t.anchor === "middle" ? "middle" : (t.anchor === "start") !== lay.rtl ? "start" : "end";
  return write(B, ctx, layer, t.x, t.y, lay, { color: t.color, align, follow: false, pace });
}

/** Fades nodes in (at once when fast-forwarding). */
async function fadeIn(ctx: Ctx, nodes: Element[], dur: number): Promise<void> {
  if (!ctx.ff) {
    await tween(ctx, dur, (e) => {
      const o = e.toFixed(2);
      for (const n of nodes) n.setAttribute("opacity", o);
    });
  }
  for (const n of nodes) n.setAttribute("opacity", "1");
}

/** A rounded rectangle's path. */
function roundRect(r: Rect, radius: number): string {
  const { x, y, w, h } = r;
  const k = Math.max(0, Math.min(radius, h / 2, w / 2));
  const c = f1(k);
  return (
    `M${f1(x + k)} ${f1(y)}H${f1(x + w - k)}A${c} ${c} 0 0 1 ${f1(x + w)} ${f1(y + k)}V${f1(y + h - k)}` +
    `A${c} ${c} 0 0 1 ${f1(x + w - k)} ${f1(y + h)}H${f1(x + k)}A${c} ${c} 0 0 1 ${f1(x)} ${f1(y + h - k)}V${f1(y + k)}A${c} ${c} 0 0 1 ${f1(x + k)} ${f1(y)}Z`
  );
}

const straight = ([x1, y1, x2, y2]: Seg): string => `M${f1(x1)} ${f1(y1)}L${f1(x2)} ${f1(y2)}`;

async function loopArrow(B: Board, ctx: Ctx, layer: Element, x: number, y: number, r: number, color: TableauColor): Promise<void> {
  await draw(B, ctx, layer, B.paths.rArc(x, y, r, -200, 120), color, 3);
  const a = (120 * Math.PI) / 180;
  await draw(B, ctx, layer, B.paths.headPath(x + Math.cos(a) * r, y + Math.sin(a) * r, a + Math.PI / 2, 10), color, 3, { speed: 400 });
}

// ───────────── graphs ─────────────

const PLATEAU_T = [0, 0.186, 0.393, 0.625, 0.858, 1];

function shapeValue(shape: TableauCurveShape, t: number): number {
  switch (shape) {
    case "rise":
      return 0.04 + 0.92 * Math.pow(t, 1.15);
    case "plateau":
      return (1 - Math.exp(-4 * t)) / (1 - Math.exp(-4));
    case "fall":
      return 0.96 - 0.9 * Math.pow(t, 0.85);
    case "bell":
      return 0.05 + 0.95 * Math.exp(-Math.pow((t - 0.5) / 0.22, 2));
    case "sigmoid":
      return 0.04 + 0.92 / (1 + Math.exp(-10 * (t - 0.5)));
    case "u":
      return 0.08 + 0.9 * Math.pow(2 * t - 1, 2);
  }
  return t;
}

function curvePoints(shape: TableauCurveShape, geom: GraphGeom, amp: number): Pt[] {
  const ts = shape === "plateau" ? PLATEAU_T : shape === "bell" || shape === "u" ? [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1] : [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 1];
  const base = amp < 1 ? 6 : 8;
  const w = geom.xLen - 34;
  const h = geom.yLen * 0.84;
  return ts.map((t) => [geom.ox + 8 + t * w, geom.oy - base - shapeValue(shape, t) * h * amp]);
}

/** Axes with arrow heads and their names, then the curves, each one named under the graph in its own colour. */
async function drawGraph(B: Board, ctx: Ctx, layer: Element, graph: TableauGraph, geom: GraphGeom): Promise<void> {
  const { ox, oy, xLen, yLen } = geom;
  B.page.follow({ x: ox - 10, y: oy - yLen - 20, w: xLen + 20, h: yLen + 60 });
  await arrow(B, ctx, layer, ox, oy, ox + xLen, oy, "slate", 2.6);
  await arrow(B, ctx, layer, ox, oy, ox, oy - yLen, "slate", 2.6);
  await writeAt(B, ctx, layer, geom.y, false);
  await writeAt(B, ctx, layer, geom.x, false);
  for (let i = 0; i < geom.legend.length; i++) {
    const curve = graph.curves[i];
    const { line: sample, text } = geom.legend[i];
    const same = i > 0 && graph.curves[0].shape === curve.shape;
    await draw(B, ctx, layer, crPath(curvePoints(curve.shape, geom, same ? 0.45 : 1)), curve.color, 3.6, { speed: 520 });
    await draw(B, ctx, layer, straight(sample), curve.color, 5, { speed: 700, max: 0.2 });
    await writeAt(B, ctx, layer, text, false);
  }
}

// ───────────── free drawings ─────────────

/** An arrow from one written item to another, leaving from the facing edges. */
async function drawItemArrow(B: Board, ctx: Ctx, layer: Element, a: ItemBox, b: ItemBox, color: TableauColor): Promise<void> {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  if (Math.abs(bc.y - ac.y) > Math.abs(bc.x - ac.x) * 0.5) {
    const down = bc.y > ac.y;
    await arrow(B, ctx, layer, ac.x, down ? a.y + a.h + 8 : a.y - 8, bc.x, down ? b.y - 10 : b.y + b.h + 10, color, 3, 0.08);
  } else {
    const right = bc.x > ac.x;
    await arrow(B, ctx, layer, right ? a.x + a.w + 10 : a.x - 10, ac.y, right ? b.x - 12 : b.x + b.w + 12, bc.y, color, 3, 0.08);
  }
}

const SKETCH_STROKE_W = { fine: 2.2, normal: 3.2, bold: 4.6 } as const;

/** The paint of each material: its gradient in the overlay's <defs> (volume, lumen, fluid), and its texture. */
const GRADIENT: Partial<Record<TableauFill, "r" | "l" | "f">> = { lumen: "l", fluid: "f" };
const TEXTURE: Partial<Record<TableauFill, string>> = { muscle: "fib", plaque: "drop", clot: "mesh", blood: "rbc" };

/** A stroke's material; the boolean of lessons stored before prompt v6 reads as a flat wash. */
function fillOf(raw: TableauSketchStroke["fill"]): TableauFill {
  if (raw === true) return "tint";
  return typeof raw === "string" && (TABLEAU_FILLS as readonly string[]).includes(raw) ? (raw as TableauFill) : "none";
}

/** A closed shape's paint, invisible until coloured in: a soft gradient body, then its material's texture. */
function paint(B: Board, g: Element, d: string, color: TableauColor, fill: TableauFill): Element[] {
  if (fill === "tint") return [el("path", { d, class: classes(B, "skfill", `k-${color}`), opacity: 0 }, g)];
  const P = B.ids.paint;
  const parts: Element[] = [el("path", { d, class: classes(B, "skbody", `f-${fill}`), fill: `url(#${P}${GRADIENT[fill] ?? "r"}-${color})`, opacity: 0 }, g)];
  const tex = TEXTURE[fill];
  if (tex) parts.push(el("path", { d, class: classes(B, "sktex"), fill: `url(#${P}${tex})`, opacity: 0 }, g));
  return parts;
}

interface Shape {
  parts: Element[];
  outline: SVGPathElement;
  color: TableauColor;
}

/** Colours a shape in: its paint fades in while the pen sweeps across it, as a hand colouring with a marker. */
async function colorIn(B: Board, ctx: Ctx, shape: Shape): Promise<void> {
  if (ctx.ff) {
    for (const n of shape.parts) n.setAttribute("opacity", "1");
    return;
  }
  let bb: { x: number; y: number; width: number; height: number } | null = null;
  try {
    bb = shape.outline.getBBox();
  } catch {
    bb = null;
  }
  const dur = clamp(0.28 + (bb ? Math.sqrt(bb.width * bb.height) : 0) / 900, 0.32, 0.62);
  await tween(
    ctx,
    dur,
    (e) => {
      const o = e.toFixed(2);
      for (const n of shape.parts) n.setAttribute("opacity", o);
      if (bb && bb.width > 0) {
        const sweep = 0.5 - 0.5 * Math.cos(e * Math.PI * 5);
        B.pen.at(bb.x + bb.width * (0.18 + 0.64 * sweep), bb.y + bb.height * (0.24 + 0.52 * e), shape.color, "draw");
      }
    },
    ease.out
  );
  for (const n of shape.parts) n.setAttribute("opacity", "1");
}

/** A numbered disc: its rim drawn by the pen, then its colour and its number fade in. */
async function drawBadge(B: Board, ctx: Ctx, layer: Element, b: Badge, onPicture = false): Promise<void> {
  const g = el("g", null, layer);
  // On a picture: a pale ring around the disc, so it stands out on any background.
  const ring = onPicture ? el("circle", { cx: f1(b.cx), cy: f1(b.cy), r: f1(b.r + 3), class: classes(B, "badgering"), opacity: 0 }, g) : null;
  const disc = el("circle", { cx: f1(b.cx), cy: f1(b.cy), r: f1(b.r), class: classes(B, "badge"), style: `fill:var(--${b.color})`, opacity: 0 }, g);
  const r = f1(b.r);
  await draw(B, ctx, g, `M${f1(b.cx - b.r)} ${f1(b.cy)}A${r} ${r} 0 1 1 ${f1(b.cx + b.r)} ${f1(b.cy)}A${r} ${r} 0 1 1 ${f1(b.cx - b.r)} ${f1(b.cy)}`, b.color, 2.2, { speed: 600, max: 0.24 });
  const num = el("text", { x: f1(b.cx), y: f1(b.cy + b.r * 0.42), "text-anchor": "middle", "font-size": f1(b.r * 1.22), class: classes(B, "badgenum"), opacity: 0 }, g);
  num.textContent = String(b.n);
  await fadeIn(ctx, ring ? [ring, disc, num] : [disc, num], 0.18);
}

/** The dot a pin's leader ends on, popped in on the point it names. */
async function drawDot(B: Board, ctx: Ctx, layer: Element, x: number, y: number, color: TableauColor, r = 5.5): Promise<void> {
  const dot = el("circle", { cx: f1(x), cy: f1(y), r: f1(r), class: classes(B, "skdot", `k-${color}`), opacity: 0 }, layer);
  await fadeIn(ctx, [dot], 0.14);
}

/** A label: written (or set as a numbered disc), then a clean leader to the point it names (an arrow head, or a pin's dot). */
async function drawLabel(B: Board, ctx: Ctx, layer: Element, label: SketchLabelPlan, pace?: number): Promise<void> {
  const color = label.text.color;
  if (label.badge) await drawBadge(B, ctx, layer, label.badge);
  else {
    await writePlan(B, ctx, layer, label.text, pace);
    for (const more of label.more ?? []) await writePlan(B, ctx, layer, more, pace);
  }
  if (!label.leader) return;
  const [x1, y1, x2, y2] = label.leader;
  await draw(B, ctx, layer, straight(label.leader), color, 2, { speed: 1300, max: 0.5 });
  if (label.dot) await drawDot(B, ctx, layer, x2, y2, color);
  else await draw(B, ctx, layer, B.paths.headPath(x2, y2, Math.atan2(y2 - y1, x2 - x1), 9), color, 2, { speed: 500, max: 0.18 });
}

/**
 * A free drawing, as an illustrator draws an atlas plate: the title, every contour in the model's order (each
 * shape in its own group, its paint under its outline; an arrow tip closes a stroke that asks for one), then the
 * colours shape after shape, then the labels with their leader arrows.
 */
async function drawSketch(B: Board, ctx: Ctx, layer: Element, p: Extract<Placed, { kind: "sketch" }>): Promise<void> {
  if (p.title) await writeAt(B, ctx, layer, p.title);
  B.page.follow({ x: p.frame.x, y: p.frame.y, w: 200 * p.frame.s, h: 100 * p.frame.s });
  const shapes: Shape[] = [];
  for (const s of p.strokes) {
    const path = placeSketchPath(s.d, p.frame);
    if (!path) continue;
    const w = SKETCH_STROKE_W[s.width] ?? SKETCH_STROKE_W.normal;
    const g = el("g", null, layer);
    const fill = fillOf(s.fill);
    const parts = fill === "none" ? [] : paint(B, g, path.d, s.color, fill);
    const outline = await draw(B, ctx, g, path.d, s.color, w, { speed: 900, max: 1.8 });
    if (s.tip) {
      const [ex, ey] = path.end;
      const [fx, fy] = path.from;
      await draw(B, ctx, g, B.paths.headPath(ex, ey, Math.atan2(ey - fy, ex - fx), 7 + 2 * w), s.color, w, { speed: 500 });
    }
    if (parts.length) shapes.push({ parts, outline, color: s.color });
  }
  for (const shape of shapes) await colorIn(B, ctx, shape);
  for (const label of p.labels) await drawLabel(B, ctx, layer, label);
}

/** A trace, as on a monitor: its axes, tick values and reference lines, then the curve swept from left to right. */
async function drawTrace(B: Board, ctx: Ctx, layer: Element, p: Extract<Placed, { kind: "trace" }>): Promise<void> {
  if (p.title) await writeAt(B, ctx, layer, p.title);
  if (p.axes) {
    const { x, y } = p.axes;
    B.page.follow({ x: y[2], y: y[3], w: x[2] - x[0], h: y[1] - y[3] + 40 });
    await arrow(B, ctx, layer, y[0], y[1], y[2], y[3], "slate", 2.4);
    await arrow(B, ctx, layer, x[0], x[1], x[2], x[3], "slate", 2.4);
    for (const mark of p.axes.marks) await draw(B, ctx, layer, straight(mark), "slate", 2, { speed: 600, max: 0.1 });
    for (const t of p.axes.texts) await writePlan(B, ctx, layer, t, 1.6);
  } else if (p.refs.length) B.page.follow({ x: p.refs[0][0], y: p.refs[0][1] - 160, w: 10, h: 200 });
  for (const ref of p.refs) await draw(B, ctx, layer, straight(ref), "slate", 1.8, { speed: 2600, max: 0.45, attrs: { "stroke-dasharray": "8 9", opacity: "0.55" } });
  await draw(B, ctx, layer, p.d, p.color, 3.2, { speed: 640, min: 1.4, max: 3.2, ez: ease.lin });
}

/** A classification, a chain, a loop: each box drawn by the pen (a soft wash under the main one), its text, the links between them. */
async function drawDiagram(B: Board, ctx: Ctx, layer: Element, items: DiagramItem[]): Promise<void> {
  for (const it of items) {
    if (it.t === "link") {
      await draw(B, ctx, layer, it.d, it.color, it.color === "slate" ? 1.9 : 2.6, { speed: 1400, max: 0.45 });
      if (it.tip) {
        const [ex, ey] = it.end;
        await draw(B, ctx, layer, B.paths.headPath(ex, ey, Math.atan2(ey - it.from[1], ex - it.from[0]), 11), it.color, 2.6, { speed: 500, max: 0.14 });
      }
      continue;
    }
    const { node } = it;
    const strong = node.tone === "root" || node.tone === "center";
    B.page.follow(node.rect);
    if (node.tone !== "leaf") {
      const d = roundRect(node.rect, node.tone === "center" ? 26 : 14);
      const wash = el("path", { d, class: classes(B, strong ? "skfill" : "nodefill", `k-${node.color}`), opacity: 0 }, B.layers.hl);
      await draw(B, ctx, layer, d, node.color, strong ? 2.8 : 2.2, { speed: 2000, max: 0.5 });
      await fadeIn(ctx, [wash], 0.18);
    }
    const edge = node.lay.rtl ? node.rect.x + node.rect.w - 4 : node.rect.x + 4;
    await write(B, ctx, layer, node.start ? edge : node.cx, node.y, node.lay, { color: strong ? node.color : "slate", accent: node.color, align: node.start ? "start" : "middle", follow: false, pace: 1.5 });
  }
}

// ───────────── cards, tables ─────────────

/** A tinted frame around a written item (a threshold, a formula, a criterion): a clean rounded outline over a soft wash. */
async function tintedFrame(B: Board, ctx: Ctx, layer: Element, r: Rect, color: TableauColor): Promise<void> {
  const d = roundRect(r, 16);
  const wash = el("path", { d, class: classes(B, "skfill", `k-${color}`), opacity: 0 }, B.layers.hl);
  await draw(B, ctx, layer, d, color, 2.6, { speed: 1800, max: 0.9 });
  await fadeIn(ctx, [wash], 0.3);
}

/** A soft panel: its outline drawn by the pen, then its wash fades in. */
async function panel(B: Board, ctx: Ctx, washLayer: Element, lineLayer: Element, r: Rect, wash: string, color: TableauColor): Promise<void> {
  const d = roundRect(r, 22);
  const fill = el("path", { d, class: classes(B, wash), opacity: 0 }, washLayer);
  await draw(B, ctx, lineLayer, d, color, 2.4, { speed: 2600, max: 0.8 });
  await fadeIn(ctx, [fill], 0.3);
}

interface Icon {
  x: number;
  y: number;
  s: number;
}

/** « À retenir »: a light bulb — the globe and its glow, the filament, the base, the rays. */
async function drawBulb(B: Board, ctx: Ctx, layer: Element, ic: Icon): Promise<void> {
  const { x, s } = ic;
  const top = ic.y + 0.1 * s - s;
  const P = (u: number, v: number) => `${f1(x + u * s)} ${f1(top + v * s)}`;
  const g = el("g", null, layer);
  const globe = `M${P(0.36, 0.66)}C${P(0.12, 0.54)} ${P(0.12, 0.1)} ${P(0.5, 0.08)}C${P(0.88, 0.1)} ${P(0.88, 0.54)} ${P(0.64, 0.66)}Z`;
  const glow = el("path", { d: globe, class: classes(B, "bulb"), opacity: 0 }, g);
  const w = Math.max(1.8, s * 0.07);
  await draw(B, ctx, g, globe, "amber", w, { speed: 700, max: 0.4 });
  await fadeIn(ctx, [glow], 0.2);
  const details = [
    `M${P(0.42, 0.58)}L${P(0.46, 0.42)}L${P(0.5, 0.52)}L${P(0.54, 0.42)}L${P(0.58, 0.58)}`,
    `M${P(0.38, 0.76)}L${P(0.62, 0.76)}`,
    `M${P(0.4, 0.86)}L${P(0.6, 0.86)}`,
    `M${P(0.45, 0.96)}L${P(0.55, 0.96)}`,
  ];
  for (const d of details) await draw(B, ctx, g, d, "amber", w * 0.8, { speed: 500, max: 0.1 });
  const rays = [`M${P(0.5, -0.16)}L${P(0.5, -0.04)}`, `M${P(0.12, -0.02)}L${P(0.2, 0.07)}`, `M${P(0.88, -0.02)}L${P(0.8, 0.07)}`, `M${P(-0.08, 0.34)}L${P(0.03, 0.34)}`, `M${P(1.08, 0.34)}L${P(0.97, 0.34)}`];
  for (const d of rays) await draw(B, ctx, g, d, "amber", w * 0.75, { speed: 400, max: 0.07 });
}

/** A red flag, waving. */
async function drawFlag(B: Board, ctx: Ctx, layer: Element, ic: Icon): Promise<void> {
  const { x, y, s } = ic;
  const P = (u: number, v: number) => `${f1(x + u * s)} ${f1(y + v * s)}`;
  const g = el("g", null, layer);
  const cloth = `M${P(0.18, -0.84)}C${P(0.36, -0.98)} ${P(0.56, -0.7)} ${P(0.92, -0.86)}L${P(0.84, -0.36)}C${P(0.56, -0.22)} ${P(0.38, -0.5)} ${P(0.18, -0.36)}Z`;
  const fill = el("path", { d: cloth, class: classes(B, "flag"), opacity: 0 }, g);
  const w = Math.max(2, s * 0.08);
  await draw(B, ctx, g, `M${P(0.18, 0.1)}L${P(0.18, -0.92)}`, "red", w, { speed: 600, max: 0.2 });
  await draw(B, ctx, g, cloth, "red", w * 0.8, { speed: 700, max: 0.35 });
  await fadeIn(ctx, [fill], 0.15);
}

/** The key of a mnemonic. */
async function drawKey(B: Board, ctx: Ctx, layer: Element, ic: Icon): Promise<void> {
  const { x, y, s } = ic;
  const P = (u: number, v: number) => `${f1(x + u * s)} ${f1(y + v * s)}`;
  const r = f1(0.23 * s);
  const w = Math.max(2, s * 0.085);
  const g = el("g", null, layer);
  await draw(B, ctx, g, `M${P(0.05, -0.36)}A${r} ${r} 0 1 1 ${P(0.51, -0.36)}A${r} ${r} 0 1 1 ${P(0.05, -0.36)}`, "purple", w, { speed: 700, max: 0.3 });
  await draw(B, ctx, g, `M${P(0.51, -0.36)}L${P(1.02, -0.36)}L${P(1.02, -0.12)}`, "purple", w, { speed: 700, max: 0.2 });
  await draw(B, ctx, g, `M${P(0.82, -0.36)}L${P(0.82, -0.16)}`, "purple", w, { speed: 500, max: 0.1 });
}

const CARD: Record<CardTone, { wash: string; color: TableauColor }> = {
  exam: { wash: "wash-exam", color: "orange" },
  alert: { wash: "wash-alert", color: "red" },
  mnemo: { wash: "wash-mnemo", color: "purple" },
  rule: { wash: "rwash", color: "amber" },
};

async function drawCard(B: Board, ctx: Ctx, scene: Scene, p: Extract<Placed, { kind: "card" }>): Promise<void> {
  const { ink, hl } = B.layers;
  const { wash, color } = CARD[p.tone];
  B.page.follow(p.box);
  await panel(B, ctx, hl, ink, p.box, wash, color);
  if (p.tone === "rule") await drawBulb(B, ctx, ink, p.icon);
  else if (p.tone === "alert") await drawFlag(B, ctx, ink, p.icon);
  else if (p.tone === "mnemo") await drawKey(B, ctx, ink, p.icon);
  else await drawWarn(B, ctx, ink, p.icon.x, p.icon.y, p.icon.s, color);
  await writeAt(B, ctx, ink, p.head, true, 1.3);
  for (let i = 0; i < p.texts.length; i++) {
    const box = await writeAt(B, ctx, ink, p.texts[i]);
    if (i === 0 && p.id) scene.reg.set(p.id, box);
  }
}

async function drawGrid(B: Board, ctx: Ctx, p: Extract<Placed, { kind: "grid" }>): Promise<void> {
  const { ink, hl } = B.layers;
  const { x, y, w, h } = p.box;
  B.page.follow({ x, y, w, h: p.headBottom - y });
  const head = el("path", { d: roundRect({ x, y, w, h: p.headBottom - y }, 14), class: classes(B, "gridhead"), opacity: 0 }, hl);
  await draw(B, ctx, ink, roundRect(p.box, 16), "slate", 2.2, { speed: 3400, max: 0.7 });
  await fadeIn(ctx, [head], 0.2);
  for (const t of p.head) await writeAt(B, ctx, ink, t, true, 1.4);
  await draw(B, ctx, ink, straight([x, p.headBottom, x + w, p.headBottom]), "slate", 2.4, { speed: 2600, max: 0.35 });
  for (const cx of p.cols) await draw(B, ctx, ink, straight([cx, y + 6, cx, y + h - 6]), "slate", 1.4, { speed: 3200, max: 0.3, attrs: { class: `${classes(B, "ink", "k-slate", "faint")}` } });
  for (let r = 0; r < p.rows.length; r++) {
    const row = p.rows[r];
    for (const t of row.cells) await writeAt(B, ctx, ink, t, true, 1.25);
    if (r < p.rows.length - 1) await draw(B, ctx, ink, straight([x + 6, row.bottom, x + w - 6, row.bottom]), "slate", 1.4, { speed: 3600, max: 0.25, attrs: { class: `${classes(B, "ink", "k-slate", "faint")}` } });
  }
}

/** The marks a chapter puts on what it already wrote. */
async function drawMark(B: Board, ctx: Ctx, scene: Scene, op: MarkOp): Promise<void> {
  const { ink } = B.layers;
  if (op.op === "arrow") {
    const a = scene.reg.get(op.from);
    const b = scene.reg.get(op.to);
    if (a && b) await drawItemArrow(B, ctx, ink, a, b, op.color);
    return;
  }
  const target = scene.reg.get(op.ref);
  if (!target) return;
  B.page.follow(target);
  if (op.op === "highlight") {
    for (const row of target.lines) await highlight(B, ctx, { ...row, g: target.g });
    return;
  }
  if (op.op === "box") return tintedFrame(B, ctx, ink, { x: target.x - 12, y: target.y - 7, w: target.w + 24, h: target.h + 16 }, op.color);
  if (op.op === "circle" && target.lines.length <= 2) {
    await circle(B, ctx, ink, target, op.color, 12);
    return;
  }
  const word = op.op === "underline" ? op.word : undefined;
  const rows = word ? [target.find(word)] : target.lines.length <= 3 ? target.lines : target.lines.slice(-1);
  for (const row of rows) await underline(B, ctx, ink, row, op.color, op.op === "underline" && op.wavy);
}

/** A real picture: its frame at once, its name, then a numbered disc on each structure and what it is under it. */
async function drawPicture(B: Board, ctx: Ctx, scene: Scene, p: Extract<Placed, { kind: "picture" }>): Promise<void> {
  const { ink } = B.layers;
  B.page.follow({ x: p.box.x, y: p.box.y - 8, w: p.box.w, h: p.box.h + p.credit.h + (p.caption ? p.caption.lay.h : 0) + 16 });
  mountPicture(B, p.pic, p.box, p.credit, ctx.ff, scene.enlarge);
  if (p.caption) await writeAt(B, ctx, ink, p.caption, false);
  for (const { on, badge, text } of p.legends) {
    await drawBadge(B, ctx, ink, on, true);
    await drawBadge(B, ctx, ink, badge);
    await writeAt(B, ctx, ink, text, false, 1.4);
  }
}

// ───────────── everything flow.ts places ─────────────

const HOPPING: ReadonlySet<Placed["kind"]> = new Set<Placed["kind"]>(["picture", "diagram", "graph", "trace", "sketch", "pin", "balance", "tilt", "mark"]);

export async function drawPlaced(B: Board, ctx: Ctx, scene: Scene, p: Placed): Promise<void> {
  const { ink, hl } = B.layers;
  if ("spots" in p && p.spots.length) {
    scene.spots.push(...p.spots);
    if (scene.spots.length > SPOTS_KEPT) scene.spots.splice(0, scene.spots.length - SPOTS_KEPT);
  }
  // Around a drawing the pen goes everywhere: its pill waits below. In a text, it follows the line being written.
  B.pen.under(HOPPING.has(p.kind) ? p.foot : null);
  switch (p.kind) {
    case "title": {
      const box = await writeAt(B, ctx, ink, p.title);
      B.pen.under(p.foot);
      for (const row of box.lines) await highlight(B, ctx, row, "sage");
      if (p.subtitle) await writeAt(B, ctx, ink, p.subtitle);
      return;
    }
    case "section": {
      const box = await writeAt(B, ctx, ink, p.text);
      B.pen.under(p.foot);
      for (const row of box.lines) await highlight(B, ctx, row, p.text.color);
      return;
    }
    case "text": {
      if (p.dot) await drawDot(B, ctx, ink, p.dot.x, p.dot.y, p.text.accent ?? p.text.color, p.dot.r);
      if (p.badge) await drawBadge(B, ctx, ink, p.badge);
      const box = await writeAt(B, ctx, ink, p.text);
      if (p.id) scene.reg.set(p.id, box);
      if (p.frame || p.tone) B.pen.under(p.foot);
      if (p.frame) await tintedFrame(B, ctx, ink, p.frame, p.text.color);
      if (p.tone) for (const row of box.lines) await highlight(B, ctx, row, p.tone);
      return;
    }
    case "grid":
      return drawGrid(B, ctx, p);
    case "stack":
      for (const item of p.items) {
        await draw(B, ctx, ink, straight(item.bar), item.color, 5, { speed: 1400, max: 0.35 });
        for (const t of item.texts) await writeAt(B, ctx, ink, t, true, 1.2);
      }
      return;
    case "card":
      return drawCard(B, ctx, scene, p);
    case "question": {
      // The closing question: a box the student taps to answer (input.ts reads data-ask).
      const g = el("g", { class: classes(B, "qbox"), "data-ask": p.plain }, ink);
      B.page.follow(p.box);
      await panel(B, ctx, g, g, p.box, "qwash", "blue");
      await writeAt(B, ctx, g, p.head);
      await writeAt(B, ctx, g, p.text);
      const hint = el("text", { x: f1(p.hint.x), y: f1(p.hint.y), "text-anchor": p.hint.end ? "end" : "start", class: classes(B, "askhint"), opacity: 0 }, g);
      hint.textContent = p.hint.text;
      await fadeIn(ctx, [hint], 0.3);
      return;
    }
    case "picture":
      return drawPicture(B, ctx, scene, p);
    case "diagram":
      return drawDiagram(B, ctx, ink, p.items);
    case "graph":
      return drawGraph(B, ctx, ink, p.graph, p.geom);
    case "trace":
      return drawTrace(B, ctx, ink, p);
    case "sketch":
      return drawSketch(B, ctx, ink, p);
    case "pin":
      return drawLabel(B, ctx, ink, p.label, 1.3);
    case "balance":
      scene.balance = createBalance(B, ink, p);
      return scene.balance.draw(ctx);
    case "tilt":
      return scene.balance?.tilt(ctx, p.angle, p.dur);
    case "columns": {
      for (let i = 0; i < 2; i++) scene.reg.set(p.id[i], await writeAt(B, ctx, ink, p.heads[i]));
      const [x1, y1, x2, y2] = p.rule;
      await line(B, ctx, ink, x1, y1, x2, y2, "slate", 3.2, undefined, 1);
      await draw(B, ctx, ink, straight(p.divider), "slate", 3, { speed: 1600, max: 0.3 });
      return;
    }
    case "row": {
      if (p.divider) await draw(B, ctx, ink, straight(p.divider), "slate", 3, { speed: 2200, max: 0.2 });
      scene.reg.set(p.id, await writeAt(B, ctx, ink, p.text));
      return;
    }
    case "rule": {
      const [x1, y1, x2, y2] = p.line;
      await line(B, ctx, ink, x1, y1, x2, y2, "slate", 2.2);
      return;
    }
    case "conclusion": {
      const box = await writeAt(B, ctx, ink, p.text);
      scene.reg.set(p.id, box);
      if (p.loop) await loopArrow(B, ctx, ink, p.loop.x, p.loop.y, 17, "red");
      return;
    }
    case "mark":
      return drawMark(B, ctx, scene, p.op);
    case "answer": {
      B.page.follow({ ...p.box, h: Math.min(p.box.h, 260) });
      await panel(B, ctx, hl, ink, p.box, "qwash", "blue");
      const head = await writeAt(B, ctx, ink, p.head);
      const under = head.lines[head.lines.length - 1];
      if (under) await draw(B, ctx, ink, B.paths.rLine(under.x, under.y + under.h + 9, under.x + under.w, under.y + under.h + 9), "slate", 2, { speed: 1800 });
      for (const t of p.lines) await writeAt(B, ctx, ink, t);
      if (p.graph) await drawGraph(B, ctx, ink, p.graph.graph, p.graph.geom);
      return;
    }
  }
}
