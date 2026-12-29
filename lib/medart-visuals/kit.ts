/**
 * The drawing kit shared by MedArt's realistic visuals (lib/medart-visuals):
 * numbers, seeded randomness, paths, text and the frame of a saved picture.
 * Pure (no DOM), like lib/medart-schema.ts, whose font, text wrapping and
 * label cleaning it reuses.
 */

import { SCHEMA_FONT, clean, looseJson, type Measure, type SchemaTheme } from "@/lib/medart-schema";
import { wrap } from "@/lib/medart-schema-drawing";

export { SCHEMA_FONT, clean, looseJson, wrap };
export type { Measure, SchemaTheme };

export type Lang = "fr" | "en";

export interface Point {
  x: number;
  y: number;
}

export interface Drawing {
  svg: string;
  width: number;
  height: number;
}

export interface DrawOptions {
  width: number;
  theme: SchemaTheme;
  measure: Measure;
  framed?: boolean;
}

export function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** A coordinate as written in the SVG: two decimals at most. */
export function n(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(rounded === 0 ? 0 : rounded);
}

export function clamp(value: number, low: number, high: number): number {
  return value < low ? low : value > high ? high : value;
}

/** 0 before `edge0`, 1 after `edge1`, a smooth S between. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** A text's 32-bit FNV-1a hash: the seed of a drawing, the same for the same content. */
export function hashText(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** A seeded generator of numbers in [0, 1) (mulberry32): a drawing never changes between two renders. */
export function randomFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A standard normal number (Box–Muller) from a seeded generator. */
export function normal(random: () => number): number {
  const u = Math.max(1e-9, random());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

export function pathOf(points: Point[]): string {
  let d = "";
  for (let i = 0; i < points.length; i += 1) d += `${i ? "L" : "M"}${n(points[i].x)} ${n(points[i].y)}`;
  return d;
}

/** A smooth path through `points` (Catmull–Rom as cubic Béziers): for curves drawn from few points. */
export function smoothPathOf(points: Point[]): string {
  if (points.length < 3) return pathOf(points);
  let d = `M${n(points[0].x)} ${n(points[0].y)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    d += `C${n(p1.x + (p2.x - p0.x) / 6)} ${n(p1.y + (p2.y - p0.y) / 6)} ${n(p2.x - (p3.x - p1.x) / 6)} ${n(p2.y - (p3.y - p1.y) / 6)} ${n(p2.x)} ${n(p2.y)}`;
  }
  return d;
}

/** `points` with every point closer than `tolerance` to the line through its neighbours dropped (Ramer–Douglas–Peucker). */
export function simplify(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  const limit = tolerance * tolerance;
  while (stack.length) {
    const range = stack.pop();
    if (!range) break;
    const [first, last] = range;
    const a = points[first];
    const b = points[last];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    let worst = -1;
    let index = -1;
    for (let i = first + 1; i < last; i += 1) {
      const p = points[i];
      let distance: number;
      if (length === 0) distance = (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
      else {
        const cross = (p.x - a.x) * dy - (p.y - a.y) * dx;
        distance = (cross * cross) / length;
      }
      if (distance > worst) {
        worst = distance;
        index = i;
      }
    }
    if (index > 0 && worst > limit) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  const out: Point[] = [];
  for (let i = 0; i < points.length; i += 1) if (keep[i]) out.push(points[i]);
  return out;
}

/** A text label with a halo of the background behind it: legible over a grid, a curve or a cell. */
export function haloText(x: number, y: number, text: string, options: { size: number; weight?: number; fill: string; halo: string; anchor?: "start" | "middle" | "end"; haloWidth?: number; italic?: boolean }): string {
  const weight = options.weight ?? 600;
  const anchor = options.anchor && options.anchor !== "start" ? ` text-anchor="${options.anchor}"` : "";
  const italic = options.italic ? ' font-style="italic"' : "";
  return `<text x="${n(x)}" y="${n(y)}"${anchor} dominant-baseline="central" font-size="${options.size}" font-weight="${weight}"${italic} fill="${options.fill}" stroke="${options.halo}" stroke-width="${options.haloWidth ?? 3.2}" stroke-linejoin="round" paint-order="stroke">${esc(text)}</text>`;
}

export interface FrameColors {
  bg: string;
  ink: string;
  muted: string;
  faint: string;
}

/**
 * A visual made a picture to keep on its own: its title (and subtitle) above,
 * its note below, MedArt's signature, round corners — the drawing itself
 * nested as it is shown in the reply.
 */
export function frame(inner: Drawing, text: { title: string; subtitle?: string; note?: string }, colors: FrameColors, measure: Measure): Drawing {
  const W = inner.width;
  const margin = 28;
  const titleLines = wrap(text.title, 20, 700, W - margin * 2, measure, 2);
  const subLines = text.subtitle ? wrap(text.subtitle, 13.5, 400, W - margin * 2, measure, 2) : [];
  let head = `<text font-size="20" font-weight="700" fill="${colors.ink}" dominant-baseline="central">${titleLines.map((line, i) => `<tspan x="${margin}" y="${n(margin + i * 26 + 13)}">${esc(line)}</tspan>`).join("")}</text>`;
  let y = margin + titleLines.length * 26;
  if (subLines.length) {
    head += `<text font-size="13.5" fill="${colors.muted}" dominant-baseline="central">${subLines.map((line, i) => `<tspan x="${margin}" y="${n(y + 4 + i * 18 + 9)}">${esc(line)}</tspan>`).join("")}</text>`;
    y += 4 + subLines.length * 18;
  }
  const top = y + 10;
  let y2 = top + inner.height + 12;
  let foot = "";
  const noteLines = text.note ? wrap(text.note, 13, 400, W - margin * 2, measure, 3) : [];
  if (noteLines.length) {
    foot += `<text font-size="13" fill="${colors.muted}" dominant-baseline="central">${noteLines.map((line, i) => `<tspan x="${margin}" y="${n(y2 + i * 18 + 9)}">${esc(line)}</tspan>`).join("")}</text>`;
    y2 += noteLines.length * 18 + 8;
  }
  foot += `<text x="${W - margin}" y="${n(y2 + 8)}" text-anchor="end" dominant-baseline="central" font-size="11.5" font-weight="700" letter-spacing="0.3" fill="${colors.faint}">MedArt AI</text>`;
  const H = Math.ceil(y2 + 16 + margin - 8);
  const nested = inner.svg.replace("<svg ", `<svg x="0" y="${n(top)}" `);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family='${SCHEMA_FONT}' role="img"><title>${esc(text.title)}</title>` +
    `<rect width="${W}" height="${H}" rx="22" fill="${colors.bg}"/>${head}${nested}${foot}</svg>`;
  return { svg, width: W, height: H };
}
