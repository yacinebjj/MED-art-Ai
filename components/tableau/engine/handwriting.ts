import { ABORT, clamp, ease, el, f1, lerp, tween, type Ctx } from "./clock";
import { classes, type Board, type ItemBox } from "./board";
import type { Rect } from "./camera";
import { draw, pathEl } from "./strokes";
import type { TableauColor } from "@/lib/ai/tableau/types";

/**
 * Handwriting (prototype lines 424–536): Caveat text revealed letter by
 * letter behind masks, symbols drawn as strokes, `_{sub}` / `^{sup}` markup.
 */

type TokName = "arrow" | "larrow" | "up" | "down" | "le" | "ge" | "ne" | "check" | "eq" | "warn" | "approx";

const TOK: Record<string, TokName> = { "→": "arrow", "↑": "up", "↓": "down", "≤": "le", "≥": "ge", "≠": "ne", "✓": "check", "⇌": "eq", "⚠": "warn", "←": "larrow", "≈": "approx" };
const TOKW: Record<TokName, number> = { arrow: 1.05, larrow: 1.05, up: 0.52, down: 0.52, le: 0.66, ge: 0.66, ne: 0.66, check: 0.72, eq: 1.08, warn: 0.95, approx: 0.64 };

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

type SegKind = "n" | "sub" | "sup";
interface Seg {
  k: SegKind;
  t: string;
}
type Item = { type: "text"; segs: Seg[] } | { type: "tok"; name: TokName };

/** Markup: "H_{2}O", "Na^{+}"; symbols from TOK become drawn tokens. */
function parse(src: string): Item[] {
  const items: Item[] = [];
  let run: { type: "text"; segs: Seg[] } | null = null;
  const seg = (k: SegKind, t: string) => {
    if (!run) {
      run = { type: "text", segs: [] };
      items.push(run);
    }
    const last = run.segs[run.segs.length - 1];
    if (last && last.k === k) last.t += t;
    else run.segs.push({ k, t });
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if ((c === "_" || c === "^") && src[i + 1] === "{") {
      const j = src.indexOf("}", i + 2);
      // An unclosed group is plain text (the prototype would loop forever on it).
      if (j > i + 2) {
        seg(c === "_" ? "sub" : "sup", src.slice(i + 2, j));
        i = j;
        continue;
      }
    }
    const tok = TOK[c];
    if (tok) {
      run = null;
      items.push({ type: "tok", name: tok });
      continue;
    }
    seg("n", c);
  }
  return items;
}

export interface Part {
  it: Item;
  x: number;
  w: number;
  t?: SVGTextElement;
}

export interface TextBox extends ItemBox {
  s: number;
  g: SVGGElement;
  parts: Part[];
  /** The box of `word` (case-insensitive) inside this text, else the whole box. */
  find(word: string): Rect;
}

export interface WriteOpts {
  size?: number;
  color?: TableauColor;
  anchor?: "start" | "middle" | "end";
  maxW?: number;
  follow?: boolean;
  pace?: number;
  /** Heavier ink (titles). */
  bold?: boolean;
}

const XML_NS = "http://www.w3.org/XML/1998/namespace";

function layoutParts(B: Board, g: SVGGElement, items: Item[], color: TableauColor, y: number, s: number, bold = false): { parts: Part[]; W: number; s: number } {
  g.textContent = "";
  let cx = 0;
  const parts: Part[] = [];
  for (const it of items) {
    if (it.type === "tok") {
      const w = TOKW[it.name] * s;
      parts.push({ it, x: cx, w });
      cx += w + s * 0.08;
      continue;
    }
    const t = el("text", { class: bold ? classes(B, "tx", "txb", `t-${color}`) : classes(B, "tx", `t-${color}`), "font-size": f1(s), x: 0, y }, g);
    t.setAttributeNS(XML_NS, "xml:space", "preserve");
    let shift = 0;
    for (const sg of it.segs) {
      const target = sg.k === "sub" ? 0.24 * s : sg.k === "sup" ? -0.42 * s : 0;
      const ts = el("tspan", { dy: f1(target - shift) }, t);
      if (sg.k !== "n") ts.setAttribute("font-size", f1(s * (sg.k === "sup" ? 0.74 : 0.68)));
      ts.textContent = sg.t;
      shift = target;
    }
    const w = t.getComputedTextLength();
    parts.push({ it, t, x: cx, w });
    cx += w + s * 0.04;
  }
  return { parts, W: Math.max(0, cx - s * 0.04), s };
}

/**
 * Width and final size of `src` written at `size` (shrunk to `maxW` like write()), without drawing it,
 * and how far its glyphs reach above and below the baseline (superscripts and subscripts included).
 */
export function measure(B: Board, src: string, size: number, maxW?: number): { w: number; s: number; asc?: number; desc?: number } {
  const g = el("g", { visibility: "hidden" }, B.layers.ink);
  try {
    const items = parse(src);
    let lay = layoutParts(B, g, items, "slate", 0, size);
    if (maxW && lay.W > maxW) lay = layoutParts(B, g, items, "slate", 0, size * (maxW / lay.W) * 0.98);
    // The text sits on baseline 0 (symbols drawn as strokes stay within the letters' height).
    const box = g.getBBox();
    return box.height > 0 ? { w: lay.W, s: lay.s, asc: -box.y, desc: box.y + box.height } : { w: lay.W, s: lay.s };
  } finally {
    g.remove();
  }
}

export async function write(B: Board, ctx: Ctx, layer: Element, x: number, y: number, src: string, o: WriteOpts = {}): Promise<TextBox> {
  if (ctx.aborted) throw ABORT;
  const color = o.color || "slate";
  const g = el("g", null, layer);
  const items = parse(src);
  let lay = layoutParts(B, g, items, color, y, o.size || 32, o.bold);
  if (o.maxW && lay.W > o.maxW) lay = layoutParts(B, g, items, color, y, (o.size || 32) * (o.maxW / lay.W) * 0.98, o.bold);
  const s = lay.s;
  const x0 = o.anchor === "middle" ? x - lay.W / 2 : o.anchor === "end" ? x - lay.W : x;
  for (const p of lay.parts) {
    p.x += x0;
    if (p.t) p.t.setAttribute("x", f1(p.x));
  }
  const box: TextBox = {
    x: x0,
    y: y - s * 0.8,
    w: lay.W,
    h: s * 1.0,
    s,
    g,
    parts: lay.parts,
    find(word: string): Rect {
      const needle = word.trim().toLocaleLowerCase();
      if (!needle) return box;
      for (const p of lay.parts) {
        if (!p.t || p.it.type !== "text") continue;
        const str = p.it.segs.map((q) => q.t).join("");
        const i = str.toLocaleLowerCase().indexOf(needle);
        if (i < 0) continue;
        try {
          const a = p.t.getExtentOfChar(i);
          const b = p.t.getExtentOfChar(i + needle.length - 1);
          return { x: a.x, y: y - s * 0.72, w: b.x + b.width - a.x, h: s * 0.86 };
        } catch {
          return box;
        }
      }
      return box;
    },
  };
  const tokWidth = Math.max(2.2, s * 0.075);
  if (ctx.ff) {
    // Instant: symbols drawn as finished strokes.
    for (const p of lay.parts) if (p.it.type === "tok") for (const d of tokPaths(B, p.it.name, p.x, y, s)) pathEl(B, g, d, color, tokWidth);
    return box;
  }
  if (o.follow !== false) B.cam.follow(box);
  // Hide everything first, then reveal part by part.
  const reveal: { p: Part; m: SVGMaskElement; r1: SVGRectElement; r2: SVGRectElement }[] = [];
  for (const p of lay.parts) {
    if (!p.t) continue;
    const id = `${B.ids.prefix}mk${++B.uid}`;
    const top = y - s * 1.25;
    const hh = s * 2.1;
    const m = el("mask", { id, maskUnits: "userSpaceOnUse", x: f1(p.x - 12), y: f1(top), width: f1(p.w + 60), height: f1(hh) }, B.masks);
    const r1 = el("rect", { x: f1(p.x - 12), y: f1(top), width: 0, height: f1(hh), fill: "#fff" }, m);
    const r2 = el("rect", { x: f1(p.x - 12), y: f1(top), width: f1(s * 0.45), height: f1(hh), fill: `url(#${B.ids.edge})` }, m);
    p.t.setAttribute("mask", `url(#${id})`);
    reveal.push({ p, m, r1, r2 });
  }
  const pace = o.pace || 1;
  for (const p of lay.parts) {
    if (ctx.aborted) throw ABORT;
    if (p.it.type === "tok") {
      // Drawn symbol.
      for (const d of tokPaths(B, p.it.name, p.x, y, s)) await draw(B, ctx, g, d, color, tokWidth, { speed: 520, min: 0.1, max: 0.4, mode: "write" });
      continue;
    }
    const t = p.t;
    const R = reveal.find((q) => q.p === p);
    if (!t || !R) continue;
    const n = t.getNumberOfChars();
    const text = t.textContent || "";
    const steps: { x0: number; x1: number; t0: number; d: number }[] = [];
    let total = 0;
    for (let i = 0; i < n; i++) {
      let ex: DOMRect | SVGRect;
      try {
        ex = t.getExtentOfChar(i);
      } catch {
        continue;
      }
      const ch = text[i];
      const d = ((ch === " " ? 0.05 : /[,.:;!?…]/.test(ch) ? 0.09 : 0.052) * (0.78 + B.rng.rnd() * 0.5)) / pace;
      steps.push({ x0: ex.x, x1: ex.x + ex.width, t0: total, d });
      total += d;
    }
    if (steps.length) {
      let k = 0;
      await tween(
        ctx,
        total,
        (_e, raw) => {
          const tt = raw * total;
          while (k < steps.length - 1 && tt > steps[k].t0 + steps[k].d) k++;
          const st = steps[k];
          const lp = clamp((tt - st.t0) / st.d, 0, 1);
          const rx = lerp(st.x0, st.x1, lp);
          const w = Math.max(0, rx - (p.x - 12));
          R.r1.setAttribute("width", f1(w));
          R.r2.setAttribute("x", f1(p.x - 12 + w));
          B.pen.at(rx, y - s * 0.3 + Math.sin(lp * Math.PI * 3) * s * 0.17, color, "write");
        },
        ease.lin
      );
    }
    t.removeAttribute("mask");
    R.m.remove();
  }
  return box;
}
