import { clamp, ease, el, f1, tween, type Ctx } from "./clock";
import { classes, type Board, type ItemBox } from "./board";
import type { Rect } from "./camera";
import { createBalance, type Balance } from "./balance";
import { crPath, type Pt } from "./paths";
import { arrow, box, circle, draw, highlight, line, underline } from "./strokes";
import { write, type TextBox } from "./handwriting";
import type { Badge, FlowNodePlan, GraphGeom, IconPlan, Placed, SketchLabelPlan, TextPlan } from "./layout";
import type { Spot } from "./figures";
import { TABLEAU_FILLS, type TableauColor, type TableauCurveShape, type TableauFill, type TableauGraph, type TableauSketchStroke } from "@/lib/ai/tableau/types";
import { placeSketchPath } from "@/lib/ai/tableau/sketch";

/**
 * Drawing of the planned ops: the prototype's tableFrame / loopArrow plus the flow and graph visuals, free
 * drawings painted like atlas plates, numbered discs, the title band, the golden rule and the closing question.
 */

export interface Scene {
  /** Drawn items by id, plus "table:left" / "table:right" (the column headers). */
  reg: Map<string, TextBox>;
  balance: Balance | null;
  /** What the laser can point at on this board (labels, pins, figure boxes, drawings), as they are drawn. */
  spots: Spot[];
}

export function createScene(): Scene {
  return { reg: new Map(), balance: null, spots: [] };
}

function writePlan(B: Board, ctx: Ctx, layer: Element, t: TextPlan, follow = true, bold = false, pace?: number): Promise<TextBox> {
  return write(B, ctx, layer, t.x, t.y, t.src, { size: t.size, color: t.color, anchor: t.anchor, maxW: t.maxW, follow, bold, pace });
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
function roundRect(x: number, y: number, w: number, h: number, radius: number): string {
  const k = Math.max(0, Math.min(radius, h / 2, w / 2));
  const r = f1(k);
  return (
    `M${f1(x + k)} ${f1(y)}H${f1(x + w - k)}A${r} ${r} 0 0 1 ${f1(x + w)} ${f1(y + k)}V${f1(y + h - k)}` +
    `A${r} ${r} 0 0 1 ${f1(x + w - k)} ${f1(y + h)}H${f1(x + k)}A${r} ${r} 0 0 1 ${f1(x)} ${f1(y + h - k)}V${f1(y + k)}A${r} ${r} 0 0 1 ${f1(x + k)} ${f1(y)}Z`
  );
}

export async function loopArrow(B: Board, ctx: Ctx, layer: Element, x: number, y: number, r: number, color: TableauColor): Promise<void> {
  await draw(B, ctx, layer, B.paths.rArc(x, y, r, -200, 120), color, 3);
  const a = (120 * Math.PI) / 180;
  await draw(B, ctx, layer, B.paths.headPath(x + Math.cos(a) * r, y + Math.sin(a) * r, a + Math.PI / 2, 10), color, 3, { speed: 400 });
}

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
  return ts.map((t) => [geom.ox + 8 + t * geom.curveW, geom.oy - base - shapeValue(shape, t) * (geom.curveH - 8) * amp]);
}

/** Axes with arrow heads, axis labels, then 1–2 labelled curves (the prototype's Frank-Starling sketch, generalised). */
export async function drawGraph(B: Board, ctx: Ctx, layer: Element, graph: TableauGraph, geom: GraphGeom): Promise<void> {
  const { ox, oy, xLen, yLen } = geom;
  await arrow(B, ctx, layer, ox, oy, ox + xLen, oy, "slate", 2.6);
  await arrow(B, ctx, layer, ox, oy, ox, oy - yLen, "slate", 2.6);
  await write(B, ctx, layer, ox + xLen, oy + 38, graph.xLabel, { size: 25, anchor: "end", maxW: xLen - 30, follow: false });
  await write(B, ctx, layer, ox + 14, oy - yLen + 14, graph.yLabel, { size: 26, maxW: xLen - 60, follow: false });
  let lastLabelY: number | null = null;
  for (let i = 0; i < Math.min(2, graph.curves.length); i++) {
    const curve = graph.curves[i];
    const sameShape = i > 0 && graph.curves[0].shape === curve.shape;
    const pts = curvePoints(curve.shape, geom, sameShape ? 0.45 : 1);
    await draw(B, ctx, layer, crPath(pts), curve.color, 3.4, { speed: 520 });
    const end = pts[pts.length - 1];
    let ly = end[1] + (sameShape ? 6 : 2);
    if (lastLabelY !== null && Math.abs(ly - lastLabelY) < 28) ly = lastLabelY + 28;
    lastLabelY = ly;
    await write(B, ctx, layer, end[0] + 10, ly, curve.label, { size: 23, color: curve.color, maxW: geom.labelMaxW, follow: false });
  }
}

async function drawFlow(B: Board, ctx: Ctx, layer: Element, nodes: FlowNodePlan[], loop: boolean): Promise<void> {
  for (let i = 0; i < nodes.length; i++) {
    const { rect, text } = nodes[i];
    await box(B, ctx, layer, rect, "slate", 2.6);
    await writePlan(B, ctx, layer, text);
    const next = nodes[i + 1];
    if (next) await arrow(B, ctx, layer, text.x, rect.y + rect.h + 6, text.x, next.rect.y - 6, "blue", 3);
  }
  if (loop && nodes.length > 1) {
    const first = nodes[0].rect;
    const last = nodes[nodes.length - 1].rect;
    const right = first.x + first.w;
    const sx = right + 10;
    const sy = last.y + last.h / 2;
    const ex = right + 14;
    const ey = first.y + first.h / 2;
    const bulge = right + 62;
    await draw(B, ctx, layer, crPath([[sx, sy], [bulge - 14, sy - 6], [bulge, (sy + ey) / 2], [bulge - 14, ey + 6], [ex + 6, ey]]), "red", 3, { speed: 700 });
    await draw(B, ctx, layer, B.paths.headPath(ex, ey, Math.PI, 12), "red", 3, { speed: 400 });
  }
}

/** An arrow from one drawn item to another, leaving from the facing edges. */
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
async function drawBadge(B: Board, ctx: Ctx, layer: Element, b: Badge): Promise<void> {
  const g = el("g", null, layer);
  const disc = el("circle", { cx: f1(b.cx), cy: f1(b.cy), r: f1(b.r), class: classes(B, "badge"), style: `fill:var(--${b.color})`, opacity: 0 }, g);
  const r = f1(b.r);
  await draw(B, ctx, g, `M${f1(b.cx - b.r)} ${f1(b.cy)}A${r} ${r} 0 1 1 ${f1(b.cx + b.r)} ${f1(b.cy)}A${r} ${r} 0 1 1 ${f1(b.cx - b.r)} ${f1(b.cy)}`, b.color, 2.2, { speed: 600, max: 0.32 });
  const num = el("text", { x: f1(b.cx), y: f1(b.cy + b.r * 0.42), "text-anchor": "middle", "font-size": f1(b.r * 1.22), class: classes(B, "badgenum"), opacity: 0 }, g);
  num.textContent = String(b.n);
  await fadeIn(ctx, [disc, num], 0.22);
}

/** The dot a pin's leader ends on, popped in on the point it names. */
async function drawDot(B: Board, ctx: Ctx, layer: Element, x: number, y: number, color: TableauColor): Promise<void> {
  const dot = el("circle", { cx: f1(x), cy: f1(y), r: 5.5, class: classes(B, "skdot", `k-${color}`), opacity: 0 }, layer);
  await fadeIn(ctx, [dot], 0.16);
}

/** A label: written (or set as a numbered disc), then a clean leader to the point it names (an arrow head, or a pin's dot). */
async function drawLabel(B: Board, ctx: Ctx, layer: Element, label: SketchLabelPlan, pace?: number): Promise<void> {
  const color = label.text.color;
  if (label.badge) await drawBadge(B, ctx, layer, label.badge);
  else {
    await writePlan(B, ctx, layer, label.text, false, false, pace);
    for (const more of label.more ?? []) await writePlan(B, ctx, layer, more, false, false, pace);
  }
  if (!label.leader) return;
  const [x1, y1, x2, y2] = label.leader;
  await draw(B, ctx, layer, `M${f1(x1)} ${f1(y1)}L${f1(x2)} ${f1(y2)}`, color, 2, { speed: 1300, max: 0.5 });
  if (label.dot) await drawDot(B, ctx, layer, x2, y2, color);
  else await draw(B, ctx, layer, B.paths.headPath(x2, y2, Math.atan2(y2 - y1, x2 - x1), 9), color, 2, { speed: 500, max: 0.18 });
}

/**
 * A free drawing, as an illustrator draws an atlas plate: the title, every contour in the model's order (each
 * shape in its own group, its paint under its outline; an arrow tip closes a stroke that asks for one), then the
 * colours shape after shape, then the labels with their leader arrows.
 */
async function drawSketch(B: Board, ctx: Ctx, layer: Element, p: Extract<Placed, { kind: "sketch" }>): Promise<void> {
  if (p.title) await writePlan(B, ctx, layer, p.title, false);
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
  if (p.title) await writePlan(B, ctx, layer, p.title, false);
  if (p.axes) {
    const { x, y } = p.axes;
    await arrow(B, ctx, layer, y[0], y[1], y[2], y[3], "slate", 2.4);
    await arrow(B, ctx, layer, x[0], x[1], x[2], x[3], "slate", 2.4);
    for (const [x1, y1, x2, y2] of p.axes.marks) await draw(B, ctx, layer, `M${f1(x1)} ${f1(y1)}L${f1(x2)} ${f1(y2)}`, "slate", 2, { speed: 600, max: 0.1 });
    for (const t of p.axes.texts) await writePlan(B, ctx, layer, t, false, false, 1.6);
  }
  for (const [x1, y1, x2, y2] of p.refs) {
    await draw(B, ctx, layer, `M${f1(x1)} ${f1(y1)}L${f1(x2)} ${f1(y2)}`, "slate", 1.8, { speed: 2600, max: 0.45, attrs: { "stroke-dasharray": "8 9", opacity: "0.55" } });
  }
  await draw(B, ctx, layer, p.d, p.color, 3.2, { speed: 640, min: 1.4, max: 3.2, ez: ease.lin });
}

/** A figure (tree, cascade, cycle): each box drawn by the pen (a soft wash under the root), its text, the links between them. */
async function drawFigure(B: Board, ctx: Ctx, layer: Element, p: Extract<Placed, { kind: "figure" }>): Promise<void> {
  for (const it of p.items) {
    if (it.t === "link") {
      await draw(B, ctx, layer, it.d, it.color, 2.4, { speed: 1400, max: 0.5 });
      if (it.tip) {
        const [ex, ey] = it.end;
        await draw(B, ctx, layer, B.paths.headPath(ex, ey, Math.atan2(ey - it.from[1], ex - it.from[0]), 11), it.color, 2.4, { speed: 500, max: 0.15 });
      }
      continue;
    }
    const { node } = it;
    if (node.tone !== "leaf") {
      const r = node.rect;
      const d = roundRect(r.x, r.y, r.w, r.h, node.tone === "center" ? r.h / 2 : 14);
      const wash = node.tone === "node" ? null : el("path", { d, class: classes(B, "skfill", `k-${node.color}`), opacity: 0 }, B.layers.hl);
      await draw(B, ctx, layer, d, node.color, node.tone === "root" ? 2.8 : 2.3, { speed: 2000, max: 0.6 });
      if (wash) await fadeIn(ctx, [wash], 0.25);
    }
    for (const line of node.lines) await writePlan(B, ctx, layer, line, false, node.tone === "root" || node.tone === "center", 1.5);
  }
}

/** A tinted frame around a written item (a threshold, a formula, a criterion): a clean rounded outline over a soft wash. */
async function tintedBox(B: Board, ctx: Ctx, layer: Element, b: ItemBox, color: TableauColor): Promise<void> {
  const d = roundRect(b.x - 12, b.y - 7, b.w + 24, b.h + 14, 14);
  const wash = el("path", { d, class: classes(B, "skfill", `k-${color}`), opacity: 0 }, B.layers.hl);
  await draw(B, ctx, layer, d, color, 2.6, { speed: 1600, max: 1 });
  await fadeIn(ctx, [wash], 0.35);
}

/** A soft panel (the golden rule's, the closing question's): its outline drawn by the pen, then its wash fades in. */
async function panel(B: Board, ctx: Ctx, washLayer: Element, lineLayer: Element, r: Rect, wash: "rwash" | "qwash", color: TableauColor): Promise<void> {
  const d = roundRect(r.x, r.y, r.w, r.h, 20);
  const fill = el("path", { d, class: classes(B, wash), opacity: 0 }, washLayer);
  await draw(B, ctx, lineLayer, d, color, 2.4, { speed: 2400, max: 1 });
  await fadeIn(ctx, [fill], 0.35);
}

/** The golden rule's light bulb, drawn like everything else: the globe and its glow, the filament, the base, the rays. */
async function drawBulb(B: Board, ctx: Ctx, layer: Element, ic: IconPlan): Promise<void> {
  const { x, s } = ic;
  const top = ic.y + 0.1 * s - s;
  const P = (u: number, v: number) => `${f1(x + u * s)} ${f1(top + v * s)}`;
  const g = el("g", null, layer);
  const globe = `M${P(0.36, 0.66)}C${P(0.12, 0.54)} ${P(0.12, 0.1)} ${P(0.5, 0.08)}C${P(0.88, 0.1)} ${P(0.88, 0.54)} ${P(0.64, 0.66)}Z`;
  const glow = el("path", { d: globe, class: classes(B, "bulb"), opacity: 0 }, g);
  const w = Math.max(1.8, s * 0.07);
  await draw(B, ctx, g, globe, "amber", w, { speed: 700, max: 0.45 });
  await fadeIn(ctx, [glow], 0.2);
  const details = [
    `M${P(0.42, 0.58)}L${P(0.46, 0.42)}L${P(0.5, 0.52)}L${P(0.54, 0.42)}L${P(0.58, 0.58)}`,
    `M${P(0.38, 0.76)}L${P(0.62, 0.76)}`,
    `M${P(0.4, 0.86)}L${P(0.6, 0.86)}`,
    `M${P(0.45, 0.96)}L${P(0.55, 0.96)}`,
  ];
  for (const d of details) await draw(B, ctx, g, d, "amber", w * 0.8, { speed: 500, max: 0.16 });
  const rays = [`M${P(0.5, -0.16)}L${P(0.5, -0.04)}`, `M${P(0.12, -0.02)}L${P(0.2, 0.07)}`, `M${P(0.88, -0.02)}L${P(0.8, 0.07)}`, `M${P(-0.08, 0.34)}L${P(0.03, 0.34)}`, `M${P(1.08, 0.34)}L${P(0.97, 0.34)}`];
  for (const d of rays) await draw(B, ctx, g, d, "amber", w * 0.75, { speed: 400, max: 0.1 });
}

export async function drawPlaced(B: Board, ctx: Ctx, scene: Scene, p: Placed): Promise<void> {
  const ink = B.layers.ink;
  switch (p.kind) {
    case "balance": {
      scene.balance = createBalance(B, ink, 480, 175);
      await scene.balance.draw(ctx, [
        { t: p.left.label, c: p.left.color, under: p.left.under },
        { t: p.right.label, c: p.right.color, under: p.right.under },
      ]);
      return;
    }
    case "tilt":
      if (scene.balance) await scene.balance.tilt(ctx, p.angle, p.dur);
      return;
    case "flow":
      await drawFlow(B, ctx, ink, p.nodes, p.loop);
      return;
    case "graph":
      await drawGraph(B, ctx, ink, p.graph, p.geom);
      return;
    case "text": {
      if (p.extend) await line(B, ctx, ink, 800, p.extend[0], 800, p.extend[1], "slate", 3.4);
      if (p.badge) await drawBadge(B, ctx, ink, p.badge);
      const tb = await writePlan(B, ctx, ink, p.text, true, p.mark === "sky");
      if (p.text.id) scene.reg.set(p.text.id, tb);
      // A big title: a soft blue marker behind it.
      if (p.mark) await highlight(B, ctx, tb, p.mark);
      return;
    }
    case "table": {
      const h1 = await write(B, ctx, ink, 450, 506, p.h1, { size: 37, anchor: "middle", maxW: 640 });
      scene.reg.set("table:left", h1);
      const h2 = await write(B, ctx, ink, 1150, 506, p.h2, { size: 37, anchor: "middle", maxW: 640 });
      scene.reg.set("table:right", h2);
      // The rule bows down, away from the headers: 24 below their baseline, a bow of up to 16 towards them
      // (prototype: either way) reached their descenders and the underline marks under them.
      await line(B, ctx, ink, 105, 530, 1495, 530, "slate", 3.4, undefined, 1);
      await line(B, ctx, ink, 800, 464, 800, p.yBot, "slate", 3.4);
      return;
    }
    case "hline":
      await line(B, ctx, ink, 105, p.y, 1495, p.y, "slate", 2.2);
      return;
    case "conclusion": {
      const tb = await writePlan(B, ctx, ink, p.text);
      if (p.text.id) scene.reg.set(p.text.id, tb);
      if (p.loop) await loopArrow(B, ctx, ink, tb.x - 34, p.text.y - 12, 17, "red");
      return;
    }
    case "keypoint": {
      // « 💡 Règle d'or : » — the bulb drawn, the label, the rule, its note, in a soft yellow box.
      await panel(B, ctx, B.layers.hl, ink, p.box, "rwash", "amber");
      await drawBulb(B, ctx, ink, p.icon);
      await writePlan(B, ctx, ink, p.label, true, true);
      const tb = await writePlan(B, ctx, ink, p.text, true, true);
      if (p.text.id) scene.reg.set(p.text.id, tb);
      if (p.note) await writePlan(B, ctx, ink, p.note);
      return;
    }
    case "question": {
      // The closing question: a box the student taps to answer (input.ts reads data-ask).
      const g = el("g", { class: classes(B, "qbox"), "data-ask": p.plain }, ink);
      await panel(B, ctx, g, g, p.box, "qwash", "blue");
      await writePlan(B, ctx, g, p.label, true, true);
      await writePlan(B, ctx, g, p.text);
      const hint = el("text", { x: f1(p.hint.x), y: f1(p.hint.y), "text-anchor": "end", class: classes(B, "askhint"), opacity: 0 }, g);
      hint.textContent = p.hint.text;
      await fadeIn(ctx, [hint], 0.3);
      return;
    }
    case "titleband": {
      // The lesson's title, a pastel sage marker behind it, then its subtitle.
      const tb = await writePlan(B, ctx, ink, p.title, true, true);
      await highlight(B, ctx, tb, "sage");
      if (p.subtitle) await writePlan(B, ctx, ink, p.subtitle);
      return;
    }
    case "underline": {
      const target = scene.reg.get(p.ref);
      if (target) await underline(B, ctx, ink, p.word ? target.find(p.word) : target, p.color, p.wavy);
      return;
    }
    case "circle": {
      const target = scene.reg.get(p.ref);
      if (target) await circle(B, ctx, ink, target, p.color, 12);
      return;
    }
    case "highlight": {
      const target = scene.reg.get(p.ref);
      if (target) await highlight(B, ctx, target);
      return;
    }
    case "box": {
      const target = scene.reg.get(p.ref);
      if (target) await tintedBox(B, ctx, ink, target, p.color);
      return;
    }
    case "arrow": {
      const a = scene.reg.get(p.from);
      const b = scene.reg.get(p.to);
      if (a && b) await drawItemArrow(B, ctx, ink, a, b, p.color);
      return;
    }
    case "sketch":
      scene.spots.push(...p.spots);
      await drawSketch(B, ctx, ink, p);
      return;
    case "trace":
      scene.spots.push(...p.spots);
      await drawTrace(B, ctx, ink, p);
      return;
    case "pin":
      scene.spots.push(...p.spots);
      await drawLabel(B, ctx, ink, p.label, 1.3);
      return;
    case "figure":
      scene.spots.push(...p.spots);
      await drawFigure(B, ctx, ink, p);
      return;
  }
}
