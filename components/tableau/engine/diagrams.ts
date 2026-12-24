import type { Rect } from "./page";
import { layText, widestWord, type TextLay, type Type } from "./rich";
import type { TableauColor, TableauTreeBranch } from "@/lib/ai/tableau/types";

/**
 * The diagrams the board draws itself: a classification, a chain of events, a
 * loop. Boxes as large as their text (it wraps, it never shrinks), the links
 * between them. Page units.
 */

export interface DiagramNode {
  rect: Rect;
  lay: TextLay;
  /** Middle of its text, and its first baseline. */
  cx: number;
  y: number;
  color: TableauColor;
  tone: "root" | "node" | "leaf" | "center";
  /** Its lines start from one edge (a leaf beside a trunk) instead of being centred. */
  start?: boolean;
  src: string;
}

export type DiagramItem =
  | { t: "node"; node: DiagramNode }
  | { t: "link"; d: string; color: TableauColor; tip: boolean; end: [number, number]; from: [number, number]; dashed?: boolean };

export interface Diagram {
  items: DiagramItem[];
  /** Height it takes under its top. */
  h: number;
}

const f1 = (n: number): string => (Math.round(n * 10) / 10).toString();

const link = (pts: [number, number][], color: TableauColor, tip: boolean): DiagramItem => ({
  t: "link",
  d: `M${pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join("L")}`,
  color,
  tip,
  end: pts[pts.length - 1],
  from: pts[pts.length - 2] ?? pts[0],
});

interface NodeStyle {
  size: number;
  maxW: number;
  color: TableauColor;
  tone: DiagramNode["tone"];
  padX: number;
  padY: number;
}

/** A box around its text, centred on `cx`, its top at `top`. */
function node(type: Type, src: string, cx: number, top: number, o: NodeStyle): DiagramNode {
  const lay = layText(type, src, o.size, o.maxW, { bold: o.tone === "root" || o.tone === "center", line: 1.12 });
  const w = lay.w + 2 * o.padX;
  return { rect: { x: cx - w / 2, y: top, w, h: lay.h + 2 * o.padY }, lay, cx, y: top + o.padY + lay.asc, color: o.color, tone: o.tone, src };
}

const moved = (n: DiagramNode, dx: number, dy: number): DiagramNode => ({ ...n, rect: { ...n.rect, x: n.rect.x + dx, y: n.rect.y + dy }, cx: n.cx + dx, y: n.y + dy });
/** The same box, its text still in its middle, in another frame. */
const framed = (n: DiagramNode, rect: Rect): DiagramNode => ({ ...n, rect, cx: rect.x + rect.w / 2, y: n.y + rect.y - n.rect.y + (rect.h - n.rect.h) / 2 });

/** A chain: one step under the other, an arrow between each; `loop`: the last one feeds the first again. */
export function cascade(type: Type, x: number, y: number, w: number, steps: string[], color: TableauColor, size: number, loop = false): Diagram {
  const padX = 22;
  const room = loop ? 74 : 0;
  const arrow = 40;
  const maxW = Math.min(w - room, 620) - 2 * padX;
  const raw = steps.map((step, i) => node(type, step, 0, 0, { size, maxW, color, tone: i === 0 ? "root" : "node", padX, padY: 13 }));
  const boxW = Math.min(w - room, Math.max(220, ...raw.map((n) => n.rect.w)));
  const cx = x + (w - room) / 2;
  const items: DiagramItem[] = [];
  let top = y;
  const rects: Rect[] = [];
  raw.forEach((n, i) => {
    if (i > 0) {
      items.push(link([[cx, top + 5], [cx, top + arrow - 7]], color, true));
      top += arrow;
    }
    const rect = { x: cx - boxW / 2, y: top, w: boxW, h: n.rect.h };
    items.push({ t: "node", node: framed(n, rect) });
    rects.push(rect);
    top += rect.h;
  });
  if (loop && rects.length > 1) {
    const [first] = rects;
    const last = rects[rects.length - 1];
    const right = cx + boxW / 2;
    const out = right + 56;
    const y0 = last.y + last.h / 2;
    const y1 = first.y + first.h / 2;
    items.push({
      t: "link",
      d: `M${f1(right + 6)} ${f1(y0)}C${f1(out)} ${f1(y0)} ${f1(out + 4)} ${f1(y0 - 24)} ${f1(out)} ${f1((y0 + y1) / 2)}C${f1(out + 4)} ${f1(y1 + 24)} ${f1(out)} ${f1(y1)} ${f1(right + 9)} ${f1(y1)}`,
      color: "red",
      tip: true,
      end: [right + 8, y1],
      from: [right + 40, y1],
    });
  }
  return { items, h: top - y };
}

/** A classification. Room enough: the root on top, a column per branch. A phone: a trunk on the left, the branches one under the other. */
export function tree(type: Type, x: number, y: number, w: number, root: string, branches: TableauTreeBranch[], color: TableauColor, size: number, rtl = false): Diagram {
  if (w / Math.max(1, branches.length) >= 205) return columns(type, x, y, w, root, rtl ? [...branches].reverse() : branches, color, size);
  return trunk(type, x, y, w, root, branches, color, size, rtl);
}

function columns(type: Type, x: number, y: number, w: number, root: string, branches: TableauTreeBranch[], color: TableauColor, size: number): Diagram {
  const n = Math.max(1, branches.length);
  const gap = 22;
  const colW = Math.min(360, (w - (n - 1) * gap) / n);
  const total = n * colW + (n - 1) * gap;
  const x0 = x + (w - total) / 2;
  const cx = x + w / 2;
  const items: DiagramItem[] = [];
  const top = node(type, root, cx, y, { size: size * 1.12, maxW: Math.min(w * 0.8, 620), color, tone: "root", padX: 26, padY: 12 });
  items.push({ t: "node", node: top });
  const rowTop = y + top.rect.h + 52;
  const heads = branches.map((b, i) => node(type, b.text, x0 + i * (colW + gap) + colW / 2, rowTop, { size, maxW: colW - 32, color, tone: "node", padX: 16, padY: 10 }));
  const headH = Math.max(0, ...heads.map((h) => h.rect.h));
  let bottom = rowTop + headH;
  heads.forEach((head, i) => {
    const even = framed(head, { ...head.rect, h: headH });
    const x1 = even.cx;
    const y0 = y + top.rect.h + 3;
    const y1 = rowTop - 3;
    const my = (y0 + y1) / 2;
    items.push({ t: "link", d: `M${f1(cx)} ${f1(y0)}C${f1(cx)} ${f1(my)} ${f1(x1)} ${f1(my)} ${f1(x1)} ${f1(y1)}`, color, tip: false, end: [x1, y1], from: [x1, my] });
    items.push({ t: "node", node: even });
    let below = rowTop + headH;
    for (const leaf of branches[i].leaves) {
      const at = below + 20;
      const hung = node(type, leaf, x1, at, { size: size * 0.94, maxW: colW - 12, color: "slate", tone: "leaf", padX: 4, padY: 2 });
      items.push(link([[x1, below + 3], [x1, at]], "slate", false));
      items.push({ t: "node", node: hung });
      below = hung.rect.y + hung.rect.h;
    }
    bottom = Math.max(bottom, below);
  });
  return { items, h: bottom - y };
}

function trunk(type: Type, x: number, y: number, w: number, root: string, branches: TableauTreeBranch[], color: TableauColor, size: number, rtl: boolean): Diagram {
  // In Arabic the trunk runs down the right-hand side.
  const X = (v: number): number => (rtl ? 2 * x + w - v : v);
  const items: DiagramItem[] = [];
  const put = (n: DiagramNode, left: number) => {
    items.push({ t: "node", node: moved(n, X(left + n.rect.w / 2), 0) });
  };
  const wire = (pts: [number, number][], ink: TableauColor, tip: boolean) => items.push(link(pts.map(([px, py]): [number, number] => [X(px), py]), ink, tip));
  const top = node(type, root, 0, y, { size: size * 1.08, maxW: w - 60, color, tone: "root", padX: 24, padY: 11 });
  put(top, x);
  const line = x + 24;
  const indent = x + 62;
  let from = y + top.rect.h + 3;
  let below = y + top.rect.h;
  for (const branch of branches) {
    const at = below + 26;
    const head = node(type, branch.text, 0, at, { size, maxW: w - 62 - 40, color, tone: "node", padX: 18, padY: 9 });
    const mid = at + head.rect.h / 2;
    wire([[line, from], [line, mid]], color, false);
    wire([[line, mid], [indent - 4, mid]], color, true);
    from = mid;
    put(head, indent);
    below = at + head.rect.h;
    for (const leaf of branch.leaves) {
      const under = below + 8;
      const hung = node(type, leaf, 0, under, { size: size * 0.96, maxW: w - 62 - 46, color: "slate", tone: "leaf", padX: 4, padY: 2 });
      const my = under + 2 + hung.lay.asc - hung.lay.size * 0.28;
      wire([[indent + 14, my], [indent + 32, my]], "slate", false);
      put({ ...hung, start: true }, indent + 40);
      below = under + hung.rect.h;
    }
  }
  return { items, h: below - y };
}

/**
 * A loop of 3–6 stages, clockwise: the first one on top, the next ones down the right-hand side, the last ones back up
 * the left-hand side. No box ever touches another, on a phone neither, and the centre keeps a place of its own.
 */
export function cycle(type: Type, x: number, y: number, w: number, stages: string[], center: string, color: TableauColor, size: number): Diagram {
  const n = stages.length;
  if (n < 3) return cascade(type, x, y, w, stages, color, size, n > 1);
  const cx = x + w / 2;
  const pad = 14;
  const wordy = Math.max(...stages.map((src) => widestWord(type, src, size))) + 4;
  const maxW = Math.max(Math.min(230, w * 0.31), Math.min(wordy, w * 0.38 - 2 * pad));
  const raw = stages.map((src) => node(type, src, 0, 0, { size, maxW, color, tone: "node", padX: pad, padY: 9 }));
  const bw = Math.max(...raw.map((s) => s.rect.w));
  const gapX = w - 2 * bw;
  const mid = center.trim() ? node(type, center, cx, 0, { size: size * 1.04, maxW: Math.max(84, Math.min(gapX - 20, 300) - 2 * pad), color, tone: "center", padX: pad, padY: 11 }) : null;
  // The rows from top to bottom: the first stage, the pairs [left, right], and the stage at the foot of an even loop.
  const pairs = Math.ceil((n - 2) / 2);
  const even = n % 2 === 0;
  const foot = even ? n / 2 : -1;
  const right = (k: number): number => 1 + k;
  const left = (k: number): number => n - 1 - k;
  const lift = 48;
  const lx = x + bw / 2;
  const rx = x + w - bw / 2;
  const boxes: DiagramNode[] = [];
  const set = (i: number, px: number, top: number, h: number) => {
    boxes[i] = moved(raw[i], px, top + (h - raw[i].rect.h) / 2);
  };
  const height = (...ids: number[]): number => Math.max(...ids.map((i) => raw[i].rect.h));
  // The centre stands between the two columns when it fits there, and clear of the arrow that closes an odd loop.
  const beside = mid !== null && mid.rect.w <= gapX - 18;
  let sides = 0;
  for (let k = 0; k < pairs; k++) sides += height(left(k), right(k)) + (k ? lift : 0);
  const free = sides + (even ? 0 : -height(left(pairs - 1), right(pairs - 1)) / 2 - 14);
  const extra = mid ? (beside ? Math.max(0, mid.rect.h - free - lift + 22) : mid.rect.h + 22) : 0;
  let top = y;
  set(0, cx, top, raw[0].rect.h);
  top += raw[0].rect.h + lift + extra;
  const from = top;
  for (let k = 0; k < pairs; k++) {
    const h = height(left(k), right(k));
    set(right(k), rx, top, h);
    set(left(k), lx, top, h);
    top += h + lift;
  }
  let bottom = top - lift;
  if (even) {
    set(foot, cx, top, raw[foot].rect.h);
    bottom = top + raw[foot].rect.h;
  }
  const items: DiagramItem[] = [];
  const midY = (b: Rect): number => b.y + b.h / 2;
  const curve = (a: [number, number], c: [number, number], b: [number, number]): DiagramItem => ({ t: "link", d: `M${f1(a[0])} ${f1(a[1])}Q${f1(c[0])} ${f1(c[1])} ${f1(b[0])} ${f1(b[1])}`, color, tip: true, end: b, from: c });
  const wire = (i: number): DiagramItem => {
    const a = boxes[i].rect;
    const b = boxes[(i + 1) % n].rect;
    const ax = a.x + a.w / 2;
    const bx = b.x + b.w / 2;
    // Off the first stage to the right, back to it from the left; the same around the foot of an even loop.
    if (i === 0) return curve([a.x + a.w + 6, midY(a)], [bx, midY(a)], [bx, b.y - 9]);
    if (i === n - 1) return curve([ax, a.y - 6], [ax, midY(b)], [b.x - 9, midY(b)]);
    if (i + 1 === foot) return curve([ax, a.y + a.h + 6], [ax, midY(b)], [b.x + b.w + 9, midY(b)]);
    if (i === foot) return curve([a.x - 6, midY(a)], [bx, midY(a)], [bx, b.y + b.h + 9]);
    if (i === pairs && !even) return link([[a.x - 6, midY(a)], [b.x + b.w + 9, midY(b)]], color, true);
    return i < pairs ? link([[ax, a.y + a.h + 6], [bx, b.y - 9]], color, true) : link([[ax, a.y - 6], [bx, b.y + b.h + 9]], color, true);
  };
  if (mid) {
    const zone = beside ? [y + raw[0].rect.h + 12, from + free] : [y + raw[0].rect.h + 12, from - 12];
    items.push({ t: "node", node: moved(mid, 0, (zone[0] + zone[1]) / 2 - mid.rect.h / 2) });
  }
  boxes.forEach((box, i) => {
    items.push({ t: "node", node: box }, wire(i));
  });
  return { items, h: bottom - y };
}
