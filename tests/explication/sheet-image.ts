import sharp from "sharp";

/** A 4 × 5 sheet as the image model gives it, drawn here: its grid, its lines, its numbers and its subjects can be put wrong. */

export const COLS = 4;
export const ROWS = 5;
export const COUNT = COLS * ROWS;

type Rgb = [number, number, number];

/** One colour per cell, all of them far from one another: a picture tells which cell it was cut from. */
export const colorOf = (n: number): Rgb => {
  const [hue, light] = [((n - 1) % 10) * 36, n <= 10 ? 0.42 : 0.68];
  const channel = (k: number) => {
    const t = (k + hue / 30) % 12;
    return Math.round(255 * (light - 0.75 * Math.min(light, 1 - light) * Math.max(-1, Math.min(t - 3, 9 - t, 1))));
  };
  return [channel(0), channel(8), channel(4)];
};

/** The cell whose colour is the closest. */
export const cellOf = ([r, g, b]: Rgb): number => {
  const gap = (n: number) => colorOf(n).reduce((sum, value, i) => sum + Math.abs(value - [r, g, b][i]), 0);
  return Array.from({ length: COUNT }, (_, i) => i + 1).reduce((best, n) => (gap(n) < gap(best) ? n : best), 1);
};

export interface SheetOptions {
  w?: number;
  h?: number;
  cols?: number;
  rows?: number;
  /** Inner separators, as shares of the width and of the height. */
  xs?: number[];
  ys?: number[];
  /** Thickness of the dividing lines, 0 for none. */
  line?: number;
  lineColor?: string;
  paper?: string;
  /** Share of the cell that its drawing fills. */
  fill?: number;
  /** The tiny number asked for in the corner of each cell. */
  numbers?: boolean;
  /** Which order each cell draws (null: nothing). */
  subject?: (cell: number) => number | null;
}

/** Digits made of seven bars, so that no font is needed. */
const BARS = ["abcdef", "bc", "abged", "abgcd", "fgbc", "afgcd", "afgedc", "abc", "abcdefg", "abcdfg"];
function digit(value: number, x: number, y: number, size: number): string {
  const [w, h, t] = [size * 0.55, size, Math.max(1, size * 0.14)];
  const bar: Record<string, [number, number, number, number]> = { a: [0, 0, w, t], b: [w - t, 0, t, h / 2], c: [w - t, h / 2, t, h / 2], d: [0, h - t, w, t], e: [0, h / 2, t, h / 2], f: [0, 0, t, h / 2], g: [0, h / 2 - t / 2, w, t] };
  return Array.from(BARS[value], (name) => `<rect x="${x + bar[name][0]}" y="${y + bar[name][1]}" width="${bar[name][2]}" height="${bar[name][3]}"/>`).join("");
}

export function sheetSvg({ w = 1024, h = 1280, cols = COLS, rows = ROWS, xs, ys, line = 2, lineColor = "#d1d5db", paper = "#ffffff", fill = 0.86, numbers = true, subject = (cell) => cell }: SheetOptions = {}): Buffer {
  const even = (parts: number) => Array.from({ length: parts - 1 }, (_, i) => (i + 1) / parts);
  const x = [0, ...(xs ?? even(cols)).map((share) => Math.round(share * w)), w];
  const y = [0, ...(ys ?? even(rows)).map((share) => Math.round(share * h)), h];
  const cells = Array.from({ length: cols * rows }, (_, i) => {
    const [x0, x1, y0, y1] = [x[i % cols], x[(i % cols) + 1], y[Math.floor(i / cols)], y[Math.floor(i / cols) + 1]];
    const drawn = subject(i + 1);
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
    const [rx, ry] = [((x1 - x0) * fill) / 2, ((y1 - y0) * fill) / 2];
    // An organ-like shape: it leaves the corners to the paper.
    const shape = drawn === null ? "" : `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="rgb(${colorOf(((drawn - 1) % COUNT) + 1).join(",")})"/>`;
    const size = Math.round((y1 - y0) * 0.06);
    const label = numbers ? `<g fill="#9ca3af">${Array.from(String(i + 1), (char, k) => digit(Number(char), x0 + Math.round((x1 - x0) * 0.045) + k * size * 0.75, y0 + Math.round((y1 - y0) * 0.045), size)).join("")}</g>` : "";
    return shape + label;
  });
  const lines = line ? [...x.slice(1, -1).map((at) => `<rect x="${at - line / 2}" y="0" width="${line}" height="${h}"/>`), ...y.slice(1, -1).map((at) => `<rect x="0" y="${at - line / 2}" width="${w}" height="${line}"/>`)] : [];
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${paper}"/>${cells.join("")}<g fill="${lineColor}">${lines.join("")}</g></svg>`);
}

export const png = (options?: SheetOptions) => sharp(sheetSvg(options)).png().toBuffer();

export interface Pixels {
  w: number;
  h: number;
  at: (x: number, y: number) => Rgb;
}

export async function pixelsOf(image: Buffer): Promise<Pixels> {
  const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { w: info.width, h: info.height, at: (x, y) => Array.from(data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)) as Rgb };
}

/** The cell a finished picture was cut from. */
export async function sourceOf(webp: Buffer): Promise<number> {
  const { w, h, at } = await pixelsOf(webp);
  return cellOf(at(w >> 1, h >> 1));
}
