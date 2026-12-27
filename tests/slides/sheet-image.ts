import sharp from "sharp";
import { ASSET_COUNT, GRID_LINE, LINE_ART, SLIDE_BG } from "@/lib/slides/constants";

/** A 4 × 3 sheet as the image model gives it, drawn here: its grid, its colours and its subjects can be put wrong. */

export const W = 1184;
export const H = 888;
export const COLORS = ["#C2685B", "#D9A066", "#B94A48", "#E8D3B8", "#8E5A6B", "#D88C7A", "#A7B8C9", "#C9CED6", "#7FB6C9", "#E6B8A2", "#D7DEE6"];

export interface SheetOptions {
  w?: number;
  h?: number;
  /** Inner separators, as shares of the width and of the height. */
  xs?: number[];
  ys?: number[];
  line?: number;
  lineColor?: string;
  bg?: string;
  /** Subject of each cell, drawn in a 100×100 box laid over 84% of the cell. */
  subject?: (index: number) => string;
  extra?: string;
}

export const disc = (color: string) => `<circle cx="50" cy="50" r="50" fill="${color}"/>`;
export const defaultSubject = (index: number) => (index === 12 ? `<circle cx="50" cy="50" r="48" fill="none" stroke="${LINE_ART}" stroke-width="2.4"/>` : disc(COLORS[index - 1]));

export function sheetSvg({ w = W, h = H, xs = [0.25, 0.5, 0.75], ys = [1 / 3, 2 / 3], line = 2, lineColor = GRID_LINE, bg = SLIDE_BG, subject = defaultSubject, extra = "" }: SheetOptions = {}): Buffer {
  const cols = [0, ...xs.map((x) => Math.round(x * w)), w];
  const rows = [0, ...ys.map((y) => Math.round(y * h)), h];
  const cells = Array.from({ length: ASSET_COUNT }, (_, i) => {
    const [x0, x1] = [cols[i % 4], cols[(i % 4) + 1]];
    const [y0, y1] = [rows[Math.floor(i / 4)], rows[Math.floor(i / 4) + 1]];
    const size = Math.min(x1 - x0, y1 - y0) * 0.84;
    return `<svg x="${(x0 + x1 - size) / 2}" y="${(y0 + y1 - size) / 2}" width="${size}" height="${size}" viewBox="0 0 100 100">${subject(i + 1)}</svg>`;
  });
  const lines = line
    ? [...cols.slice(1, -1).map((x) => `<rect x="${x - line / 2}" y="0" width="${line}" height="${h}"/>`), ...rows.slice(1, -1).map((y) => `<rect x="0" y="${y - line / 2}" width="${w}" height="${line}"/>`)]
    : [];
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${bg}"/>${cells.join("")}<g fill="${lineColor}">${lines.join("")}</g>${extra}</svg>`);
}
export const png = (options?: SheetOptions) => sharp(sheetSvg(options)).png().toBuffer();
