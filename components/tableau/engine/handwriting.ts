import { ABORT, clamp, ease, el, f1, lerp, tween, type Ctx } from "./clock";
import { classes, type Board, type ItemBox } from "./board";
import type { Rect } from "./page";
import { layText, runScale, SUB_SHIFT, SUP_SHIFT, tokName, type Run, type TextLay, type TextLine, type TokName } from "./rich";
import { pathEl, stroke } from "./strokes";
import type { TableauColor } from "@/lib/ai/tableau/types";

/**
 * Handwriting: a text laid out by ./rich, written line after line, revealed
 * from its first letter to its last behind a soft edge that the pen rides
 * (from right to left in Arabic), its highlighted words marked at the end.
 */

/** Seconds a letter takes at pace 1. */
export const LETTER = 0.052;

function tokPaths(B: Board, name: TokName, x: number, y: number, s: number): string[] {
  const { rLine, headPath } = B.paths;
  const P = (ax: number, ay: number) => `${f1(x + ax * s)} ${f1(y + ay * s)}`;
  const L = (a: number, b: number, c: number, d: number) => rLine(x + a * s, y + b * s, x + c * s, y + d * s, 0.4);
  switch (name) {
    case "arrow":
      return [L(0.1, -0.3, 0.92, -0.3), headPath(x + 0.94 * s, y - 0.3 * s, 0, 0.26 * s)];
    case "larrow":
      return [L(0.95, -0.3, 0.13, -0.3), headPath(x + 0.11 * s, y - 0.3 * s, Math.PI, 0.26 * s)];
    case "up":
      return [L(0.26, 0.04, 0.26, -0.66), headPath(x + 0.26 * s, y - 0.68 * s, -Math.PI / 2, 0.2 * s)];
    case "down":
      return [L(0.26, -0.7, 0.26, -0.02), headPath(x + 0.26 * s, y, Math.PI / 2, 0.2 * s)];
    case "le":
      return [`M${P(0.54, -0.64)}L${P(0.12, -0.44)}L${P(0.54, -0.24)}`, L(0.12, -0.07, 0.54, -0.07)];
    case "ge":
      return [`M${P(0.12, -0.64)}L${P(0.54, -0.44)}L${P(0.12, -0.24)}`, L(0.12, -0.07, 0.54, -0.07)];
    case "ne":
      return [L(0.1, -0.44, 0.56, -0.44), L(0.1, -0.22, 0.56, -0.22), L(0.46, -0.66, 0.2, 0)];
    case "check":
      return [`M${P(0.08, -0.34)}L${P(0.26, -0.1)}L${P(0.64, -0.64)}`];
    case "eq":
      return [L(0.1, -0.44, 0.96, -0.44), `M${P(0.78, -0.58)}L${P(0.97, -0.44)}`, L(0.96, -0.24, 0.1, -0.24), `M${P(0.28, -0.1)}L${P(0.09, -0.24)}`];
    case "approx":
      return [`M${P(0.08, -0.46)}Q${P(0.19, -0.6)} ${P(0.31, -0.47)}T${P(0.56, -0.49)}`, `M${P(0.08, -0.24)}Q${P(0.19, -0.38)} ${P(0.31, -0.25)}T${P(0.56, -0.27)}`];
    case "warn":
      return [`M${P(0.47, -0.76)}L${P(0.88, -0.02)}L${P(0.06, -0.02)}Z`, L(0.47, -0.54, 0.47, -0.28), L(0.47, -0.15, 0.47, -0.13)];
  }
  return [];
}

/** The « ⚠ » of a warning card. */
export async function drawWarn(B: Board, ctx: Ctx, layer: Element, x: number, y: number, s: number, color: TableauColor): Promise<void> {
  for (const d of tokPaths(B, "warn", x, y, s)) await stroke(B, ctx, pathEl(B, layer, d, color, Math.max(2.4, s * 0.075)), { color, speed: 700, max: 0.3 });
}

export interface TextBox extends ItemBox {
  s: number;
  g: SVGGElement;
  /** The box of each line. */
  lines: Rect[];
  /** The box of `word` (case-insensitive) inside this text, else its last line. */
  find(word: string): Rect;
}

export interface WriteOpts {
  color?: TableauColor;
  /** The ink of its key terms (default: the text's own). */
  accent?: TableauColor;
  /** What `x` is: the edge the writing starts from (default), its middle, or the opposite edge. */
  align?: "start" | "middle" | "end";
  /** False: the page does not scroll to it (a label beside a drawing already framed). */
  follow?: boolean;
  pace?: number;
}

const XML_NS = "http://www.w3.org/XML/1998/namespace";
/** Isolates a figure and its unit from the Arabic around them (U+2066 … U+2069). */
const ISOLATE = ["\u2066", "\u2069"] as const;

/** The left edge of a line. */
function leftOf(lay: TextLay, line: TextLine, x: number, align: WriteOpts["align"]): number {
  if (align === "middle") return x - line.w / 2;
  const fromLeft = (align === "end") === lay.rtl;
  return fromLeft ? x : x - line.w;
}

function runClass(B: Board, run: Run, lay: TextLay, color: TableauColor, accent: TableauColor): string {
  const strong = run.b && !lay.bold;
  const names = ["tx", `t-${strong ? accent : color}`];
  if (strong || lay.bold) names.push("txb");
  return classes(B, ...names);
}

/** One line's letters (and drawn symbols), all visible. */
function lineNodes(B: Board, g: SVGGElement, lay: TextLay, line: TextLine, left: number, y: number, color: TableauColor, accent: TableauColor): void {
  const s = lay.size;
  const text = el("text", { y: f1(y) }, g);
  text.setAttributeNS(XML_NS, "xml:space", "preserve");
  const span = (run: Run, content: string) => {
    const shift = run.k === "sub" ? SUB_SHIFT : run.k === "sup" ? SUP_SHIFT : 0;
    const node = el("tspan", { class: runClass(B, run, lay, color, accent), "font-size": f1(s * runScale(run)) }, text);
    node.textContent = content;
    return { node, y: y + shift * s };
  };
  if (lay.rtl) {
    text.setAttribute("direction", "rtl");
    text.setAttribute("x", f1(left + line.w));
    let base = y;
    line.runs.forEach((run, i) => {
      // A figure or a Latin term keeps its own direction, its neighbours of the same kind with it.
      const opens = run.lat && !(line.runs[i - 1]?.lat && line.runs[i - 1]);
      const closes = run.lat && !line.runs[i + 1]?.lat;
      const { node, y: at } = span(run, `${run.sp ? " " : ""}${opens ? ISOLATE[0] : ""}${run.t}${closes ? ISOLATE[1] : ""}`);
      if (at !== base) node.setAttribute("dy", f1(at - base));
      base = at;
    });
    return;
  }
  const w = Math.max(2.2, s * (lay.bold ? 0.09 : 0.075));
  for (const run of line.runs) {
    if (run.k === "tok") {
      const ink = run.b && !lay.bold ? accent : color;
      for (const d of tokPaths(B, tokName(run.t), left + run.x, y, s)) pathEl(B, g, d, ink, w);
      continue;
    }
    const { node, y: at } = span(run, run.t);
    node.setAttribute("x", f1(left + run.x));
    node.setAttribute("y", f1(at));
  }
}

/** The bands of the highlighted words of a line, drawn once it is written. */
function markBands(line: TextLine, lay: TextLay, left: number, y: number): { x0: number; x1: number; y: number }[] {
  const bands: { x0: number; x1: number; y: number }[] = [];
  let open: { a: number; b: number } | null = null;
  const close = () => {
    if (open) bands.push(lay.rtl ? { x0: left + line.w - open.b, x1: left + line.w - open.a, y } : { x0: left + open.a, x1: left + open.b, y });
    open = null;
  };
  for (const run of line.runs) {
    if (!run.m) close();
    else if (open) (open as { a: number; b: number }).b = run.x + run.w;
    else open = { a: run.x, b: run.x + run.w };
  }
  close();
  return bands;
}

/**
 * Writes `lay`, its first baseline at `y`. Returns the box it takes, for the
 * marks and arrows that point at it later.
 */
export async function write(B: Board, ctx: Ctx, layer: Element, x: number, y: number, lay: TextLay, o: WriteOpts = {}): Promise<TextBox> {
  if (ctx.aborted) throw ABORT;
  const color = o.color ?? "slate";
  const accent = o.accent ?? color;
  const { size: s, lh, rtl } = lay;
  const g = el("g", null, layer);
  const at = lay.lines.map((line, i) => ({ line, left: leftOf(lay, line, x, o.align), y: y + i * lh }));
  const rects = at.map(({ line, left, y: base }): Rect => ({ x: left, y: base - s * 0.8, w: line.w, h: s }));
  const x0 = Math.min(...at.map((l) => l.left), Infinity);
  const x1 = Math.max(...at.map((l) => l.left + l.line.w), -Infinity);
  const box: TextBox = {
    x: Number.isFinite(x0) ? x0 : x,
    y: y - s * 0.8,
    w: Number.isFinite(x1 - x0) ? x1 - x0 : 0,
    h: s + Math.max(0, at.length - 1) * lh,
    s,
    g,
    lines: rects,
    find(word) {
      const needle = word.trim().toLocaleLowerCase();
      for (let i = 0; needle && i < at.length; i++) {
        for (const run of at[i].line.runs) {
          const k = run.k === "n" ? run.t.toLocaleLowerCase().indexOf(needle) : -1;
          if (k < 0) continue;
          const scale = s * runScale(run);
          const bold = lay.bold || run.b;
          const before = B.type.width(run.t.slice(0, k), scale, bold);
          const w = B.type.width(run.t.slice(k, k + needle.length), scale, bold);
          return { x: rtl ? at[i].left + at[i].line.w - run.x - before - w : at[i].left + run.x + before, y: at[i].y - s * 0.72, w, h: s * 0.86 };
        }
      }
      return rects[rects.length - 1] ?? box;
    },
  };
  const bands: { x0: number; x1: number; y: number }[] = [];
  for (const { line, left, y: base } of at) {
    if (ctx.aborted) throw ABORT;
    const row = el("g", null, g);
    lineNodes(B, row, lay, line, left, base, color, accent);
    bands.push(...markBands(line, lay, left, base));
    if (o.follow !== false) B.page.follow({ x: left, y: base - lay.asc, w: line.w, h: lay.asc + lay.desc });
    if (ctx.ff || !line.runs.length) continue;
    await reveal(B, ctx, row, line, left, base, lay, color, o.pace ?? 1);
  }
  for (const band of bands) await markBand(B, ctx, band, s);
  return box;
}

/** Shows a line letter after letter: a white rectangle and its soft edge slide over it in a mask, the pen on the edge. */
async function reveal(B: Board, ctx: Ctx, row: SVGGElement, line: TextLine, left: number, y: number, lay: TextLay, color: TableauColor, pace: number): Promise<void> {
  const s = lay.size;
  const pad = s * 0.35;
  const soft = s * 0.45;
  const top = y - s * 1.5;
  const height = s * (lay.rtl ? 2.7 : 2.3);
  const id = `${B.ids.prefix}mk${B.nextId()}`;
  const W = line.w + 2 * pad;
  const mask = el("mask", { id, maskUnits: "userSpaceOnUse", x: f1(left - pad), y: f1(top), width: f1(W + soft), height: f1(height) }, B.masks);
  // Mirrored for Arabic: the same two rectangles, seen from the right edge.
  const side = el("g", lay.rtl ? { transform: `translate(${f1(2 * left + line.w)} 0) scale(-1 1)` } : null, mask);
  const solid = el("rect", { x: f1(left - pad), y: f1(top), width: 0, height: f1(height), fill: "#fff" }, side);
  const edge = el("rect", { x: f1(left - pad), y: f1(top), width: f1(soft), height: f1(height), fill: `url(#${B.ids.edge})` }, side);
  if (lay.rtl) {
    mask.setAttribute("x", f1(left - pad - soft));
    mask.setAttribute("width", f1(W + soft));
  }
  row.setAttribute("mask", `url(#${id})`);
  const n = Math.max(1, line.n);
  const dur = (n * LETTER * (0.9 + B.rng.rnd() * 0.2)) / (pace * B.pace);
  try {
    await tween(
      ctx,
      dur,
      (_e, raw) => {
        const w = lerp(0, W, raw);
        solid.setAttribute("width", f1(w));
        edge.setAttribute("x", f1(left - pad + w));
        const tip = clamp(w - pad, 0, line.w);
        B.pen.at(lay.rtl ? left + line.w - tip : left + tip, y - s * 0.3 + Math.sin(raw * n * 1.9) * s * 0.16, color, "write");
      },
      ease.lin
    );
  } finally {
    row.removeAttribute("mask");
    mask.remove();
  }
}

/** The yellow marker over the words to remember. */
async function markBand(B: Board, ctx: Ctx, band: { x0: number; x1: number; y: number }, s: number): Promise<void> {
  const y = band.y - s * 0.27;
  const d = B.paths.rLine(band.x0 - 5, y + B.rng.jit(1.5), band.x1 + 6, y + B.rng.jit(1.5), 0.4);
  const p = el("path", { d, class: classes(B, "hl", "hl-mk"), "stroke-width": f1(s * 0.72) }, B.layers.hl);
  await stroke(B, ctx, p, { speed: 1100, min: 0.22, max: 0.7, pen: "hl", ez: ease.io });
}

/** A text on one line, for the labels the figures place themselves: shrunk only when `maxW` is given. */
export function oneLine(B: Board, src: string, size: number, maxW?: number, bold = false): TextLay {
  const lay = layText(B.type, src, size, Infinity, { bold });
  return maxW && lay.w > maxW ? layText(B.type, src, (size * maxW * 0.98) / lay.w, Infinity, { bold }) : lay;
}
