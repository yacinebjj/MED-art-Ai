import { el, f1, tween, type Ctx } from "./clock";
import { classes, type Board, type ItemBox } from "./board";
import { createBalance, type Balance } from "./balance";
import { crPath, type Pt } from "./paths";
import { arrow, box, circle, draw, highlight, line, pathEl, underline } from "./strokes";
import { write, type TextBox } from "./handwriting";
import type { FlowNodePlan, GraphGeom, Placed, TextPlan } from "./layout";
import type { TableauColor, TableauCurveShape, TableauGraph } from "@/lib/ai/tableau/types";
import { placeSketchPath } from "@/lib/ai/tableau/sketch";

/** Drawing of the planned ops: the prototype's tableFrame / loopArrow plus the flow and graph visuals and free drawings. */

export interface Scene {
  /** Drawn items by id, plus "table:left" / "table:right" (the column headers). */
  reg: Map<string, TextBox>;
  balance: Balance | null;
}

export function createScene(): Scene {
  return { reg: new Map(), balance: null };
}

function writePlan(B: Board, ctx: Ctx, layer: Element, t: TextPlan, follow = true): Promise<TextBox> {
  return write(B, ctx, layer, t.x, t.y, t.src, { size: t.size, color: t.color, anchor: t.anchor, maxW: t.maxW, follow });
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

/**
 * A free drawing, as a hand would draw it: the title, the strokes in the model's order (a wash fades into a
 * closed shape once its outline is drawn, an arrow tip closes a stroke that asks for one), then the labels with
 * their leader lines.
 */
async function drawSketch(B: Board, ctx: Ctx, layer: Element, p: Extract<Placed, { kind: "sketch" }>): Promise<void> {
  if (p.title) await writePlan(B, ctx, layer, p.title, false);
  for (const s of p.strokes) {
    const path = placeSketchPath(s.d, p.frame);
    if (!path) continue;
    const w = SKETCH_STROKE_W[s.width] ?? SKETCH_STROKE_W.normal;
    const wash = s.fill ? el("path", { d: path.d, class: classes(B, "skfill", `k-${s.color}`), opacity: 0 }, layer) : null;
    await draw(B, ctx, layer, path.d, s.color, w, { speed: 900, max: 1.8 });
    if (wash) {
      if (ctx.ff) wash.setAttribute("opacity", "1");
      else await tween(ctx, 0.45, (e) => wash.setAttribute("opacity", f1(e)));
    }
    if (s.tip) {
      const [ex, ey] = path.end;
      const [fx, fy] = path.from;
      await draw(B, ctx, layer, B.paths.headPath(ex, ey, Math.atan2(ey - fy, ex - fx), 7 + 2 * w), s.color, w, { speed: 500 });
    }
  }
  for (const label of p.labels) {
    if (label.leader) {
      const [x1, y1, x2, y2] = label.leader;
      // A dotted leader line, as in an atlas: it fades in, then a dot lands on the point it names.
      const leader = pathEl(B, layer, `M${f1(x1)} ${f1(y1)}L${f1(x2)} ${f1(y2)}`, label.text.color, 2.2, { "stroke-dasharray": "2.5 6.5" });
      if (!ctx.ff) {
        leader.style.opacity = "0";
        await tween(ctx, 0.3, (e) => {
          leader.style.opacity = e.toFixed(2);
        });
        leader.style.opacity = "";
      }
      el("circle", { cx: f1(x2), cy: f1(y2), r: 3.4, class: classes(B, "skdot", `k-${label.text.color}`) }, layer);
    }
    await writePlan(B, ctx, layer, label.text, false);
  }
}

/** A tinted frame around a written item (a threshold, a formula, a criterion): a clean rounded outline over a soft wash. */
async function tintedBox(B: Board, ctx: Ctx, layer: Element, b: ItemBox, color: TableauColor): Promise<void> {
  const x = b.x - 12;
  const y = b.y - 7;
  const w = b.w + 24;
  const h = b.h + 14;
  const r = f1(Math.min(14, h / 2));
  const k = Math.min(14, h / 2);
  const d =
    `M${f1(x + k)} ${f1(y)}H${f1(x + w - k)}A${r} ${r} 0 0 1 ${f1(x + w)} ${f1(y + k)}V${f1(y + h - k)}` +
    `A${r} ${r} 0 0 1 ${f1(x + w - k)} ${f1(y + h)}H${f1(x + k)}A${r} ${r} 0 0 1 ${f1(x)} ${f1(y + h - k)}V${f1(y + k)}A${r} ${r} 0 0 1 ${f1(x + k)} ${f1(y)}Z`;
  const wash = el("path", { d, class: classes(B, "skfill", `k-${color}`), opacity: 0 }, B.layers.hl);
  await draw(B, ctx, layer, d, color, 2.6, { speed: 1600, max: 1 });
  if (ctx.ff) wash.setAttribute("opacity", "1");
  else await tween(ctx, 0.35, (e) => wash.setAttribute("opacity", f1(e)));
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
      const tb = await writePlan(B, ctx, ink, p.text);
      if (p.text.id) scene.reg.set(p.text.id, tb);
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
      const tb = await writePlan(B, ctx, ink, p.text);
      if (p.text.id) scene.reg.set(p.text.id, tb);
      await highlight(B, ctx, tb);
      if (p.note) await writePlan(B, ctx, ink, p.note);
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
      await drawSketch(B, ctx, ink, p);
      return;
  }
}
