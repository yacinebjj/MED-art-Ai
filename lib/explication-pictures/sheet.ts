import sharp from "sharp";
import { PICTURE_COLS, PICTURE_COUNT, PICTURE_ROWS } from "@/lib/explication-pictures/markers";
import { SheetError, sheetFormat, type SheetFormat } from "@/lib/slides/sheet";

/**
 * The twenty illustrations of an Explication — the scissors: one 4×5 sheet
 * in, twenty separate pictures out, cell N being picture N. For each cell:
 *
 *  1. its edges are the light-gray lines found around width/4 and height/5
 *     (the arithmetic place where the model drew none) or, between
 *     radiographs and slides that fill their cells, the thin light band that
 *     separates them, then 2.5% is cut inside, so that no dividing line is
 *     left;
 *  2. the white of the paper is made pure white, and the tiny cell number in
 *     the corner is wiped when it stands clear of the drawing;
 *  3. Lanczos3 enlargement, light optical sharpening, WebP.
 *
 * Another grid than 4×5 is refused as a whole (SheetError): its cells would
 * not be the ones that were ordered. An empty cell is null: its place in the
 * lesson shows nothing.
 */

/** Inside each cell, on each side. */
const CELL_MARGIN = 0.025;
/** Side of a finished picture: its size on a phone's screen. Beyond three times the cell, nothing is gained. */
const PICTURE_SIDE = 720;
const MAX_ENLARGEMENT = 3;
const WEBP = { quality: 80, effort: 4, smartSubsample: true };
/** A dividing line is one along this share of the sheet, drawings aside. */
const LINE_SHARE = 0.6;
/** Lines are looked for this far from their arithmetic place. */
const LINE_WINDOW = 0.05;
/** Where no line is found on white paper, something light must pass along this share of the sheet. */
const BAND_SHARE = 0.8;
/** Up to this wide, a light band is what separates photographs that fill their cells; beyond, it is the paper that drawings lie on. */
const MAX_DIVIDER = 0.015;
/** How far from its place that light may stand, here and there: a divider is not always perfectly straight. */
const LEAN = 0.002;
/** A cell with less than this share of drawing in it is an empty one. */
const MIN_INK = 0.008;
/** A pixel this far from the paper's colour is drawn. */
const INK = 20;
const MIN_SHEET_WIDTH = 640;
const MAX_SHEET_PIXELS = 40_000_000;

export interface CutPicture {
  n: number;
  webp: Buffer;
  w: number;
  h: number;
}

export interface CutSheet {
  width: number;
  height: number;
  format: SheetFormat;
  /** Dividing lines really found, of the 7 inner ones. */
  separators: number;
  /** Cell N at N - 1. */
  cells: (CutPicture | null)[];
}

type Rgb = [number, number, number];

interface Raster {
  data: Buffer;
  width: number;
  height: number;
}

async function decode(bytes: Buffer): Promise<Raster & { format: SheetFormat }> {
  const format = sheetFormat(bytes);
  if (!format) throw new SheetError("La planche n'est ni un PNG, ni un JPEG, ni un WebP.");
  try {
    const { data, info } = await sharp(bytes, { limitInputPixels: MAX_SHEET_PIXELS, pages: 1 }).flatten({ background: "#ffffff" }).toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== 3 || info.width < MIN_SHEET_WIDTH || info.height < MIN_SHEET_WIDTH) throw new SheetError(`Planche inexploitable : ${info.width}×${info.height}.`);
    return { data, width: info.width, height: info.height, format };
  } catch (error) {
    if (error instanceof SheetError) throw error;
    throw new SheetError(`Planche illisible : ${error instanceof Error ? error.message : error}`);
  }
}

// ─── the grid ──────────────────────────────────────────────────────────────

interface Axis {
  /** For each column (or row): how much of it, among the pixels that lie on white paper, is a line. */
  lines: Float32Array;
  /** …and along how much of it something light passes, white paper or gray line. */
  light: Float32Array;
}

function readAxis({ data, width, height }: Raster, vertical: boolean): Axis {
  const across = vertical ? width : height;
  const along = vertical ? height : width;
  const step = vertical ? 3 : width * 3;
  const stride = vertical ? width * 3 : 3;
  const reach = Math.max(4, Math.round(across * 0.008));
  const lean = Math.max(1, Math.round(across * LEAN));
  const lines = new Float32Array(across);
  const light = new Float32Array(across);
  const offWhite = (at: number) => 765 - data[at] - data[at + 1] - data[at + 2];
  const isLight = (at: number) => {
    const darkest = Math.min(data[at], data[at + 1], data[at + 2]);
    return offWhite(at) <= 90 || (darkest >= 130 && Math.max(data[at], data[at + 1], data[at + 2]) - darkest <= 24);
  };
  const lastLight = new Int32Array(along).fill(-across);
  for (let x = 0; x < across; x += 1) {
    const before = Math.max(0, x - reach) * step;
    const after = Math.min(across - 1, x + reach) * step;
    const ahead = Math.min(across - 1, x + lean);
    let clear = 0;
    let onPaper = 0;
    let marked = 0;
    for (let y = 0; y < along; y += 1) {
      const row = y * stride;
      const here = offWhite(row + x * step);
      if (isLight(row + ahead * step)) lastLight[y] = ahead;
      if (lastLight[y] >= x - lean) clear += 1;
      const left = offWhite(row + before);
      const right = offWhite(row + after);
      // White paper on both sides: whatever stands between them is a line, or nothing.
      if (left > 90 || right > 90 || Math.abs(left - right) > 36) continue;
      onPaper += 1;
      if (here - Math.max(left, right) > 24) marked += 1;
    }
    light[x] = clear / along;
    lines[x] = onPaper > along * 0.25 ? marked / onPaper : 0;
  }
  return { lines, light };
}

/** The light band that passes nearest to `place`. */
function bandNear(light: Float32Array, place: number, reach: number): { from: number; to: number } | null {
  for (let away = 0; away <= reach; away += 1) {
    const at = [place - away, place + away].find((x) => light[x] >= BAND_SHARE);
    if (at === undefined) continue;
    let [from, to] = [at, at];
    while (light[from - 1] >= BAND_SHARE) from -= 1;
    while (light[to + 1] >= BAND_SHARE) to += 1;
    return { from, to };
  }
  return null;
}

/** Where each cell starts and ends along one axis, dividing lines excluded. */
function splitAxis({ lines, light }: Axis, parts: number): { cells: [number, number][]; found: number } {
  const size = lines.length;
  const reach = Math.round(size * LINE_WINDOW);
  const claimed = new Uint8Array(size);
  const edges: { from: number; to: number }[] = [];
  let found = 0;
  for (let k = 0; k <= parts; k += 1) {
    const inner = k > 0 && k < parts;
    let place = Math.round((k * size) / parts);
    let from = -1;
    let to = -1;
    for (let x = Math.max(0, place - reach); x <= Math.min(size - 1, place + reach); x += 1) {
      claimed[x] = 1;
      if (lines[x] < LINE_SHARE) continue;
      if (from < 0) from = x;
      to = x;
    }
    if (from >= 0) {
      // The line, or the two sides of a double one. At the edges of the sheet: its own frame.
      if (inner) found += 1;
      edges.push({ from, to });
      continue;
    }
    if (inner) {
      const band = bandNear(light, place, reach);
      if (band && band.to - band.from <= size * MAX_DIVIDER) {
        found += 1;
        edges.push(band);
        continue;
      }
      // Paper without a line: it has to pass where it was ordered, or right beside.
      const near = Math.max(1, Math.round(size * 0.01));
      if (!band || band.from > place + near || band.to < place - near) throw new SheetError(`Grille inattendue : aucune séparation à ${k}/${parts}.`);
      if (place < band.from || place > band.to) place = Math.round((band.from + band.to) / 2);
    }
    edges.push({ from: place, to: place - 1 });
  }
  for (let x = 0; x < size; x += 1) if (!claimed[x] && lines[x] >= LINE_SHARE) throw new SheetError(`Grille inattendue : une ligne à ${Math.round((100 * x) / size)} % de la planche.`);
  return { cells: Array.from({ length: parts }, (_, k): [number, number] => [edges[k].to + 1, edges[k + 1].from]), found };
}

// ─── one cell ──────────────────────────────────────────────────────────────

function crop(source: Buffer, sourceWidth: number, x: number, y: number, w: number, h: number): Buffer {
  const out = Buffer.allocUnsafe(w * h * 3);
  for (let row = 0; row < h; row += 1) {
    const from = ((y + row) * sourceWidth + x) * 3;
    source.copy(out, row * w * 3, from, from + w * 3);
  }
  return out;
}

const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? 255;

/** The paper: the second lightest of the four corners, so that a drawing or a number in some of them does not count. */
function paperOf(pixels: Buffer, w: number, h: number): Rgb {
  const pw = Math.max(3, Math.round(w * 0.05));
  const ph = Math.max(3, Math.round(h * 0.05));
  const corners = [[0, 0], [w - pw, 0], [0, h - ph], [w - pw, h - ph]].map(([ox, oy]) => {
    const channels: [number[], number[], number[]] = [[], [], []];
    for (let y = oy; y < oy + ph; y += 1) for (let x = ox; x < ox + pw; x += 1) for (let c = 0; c < 3; c += 1) channels[c].push(pixels[(y * w + x) * 3 + c]);
    return channels.map(middle) as Rgb;
  });
  return corners.sort((a, b) => b[0] + b[1] + b[2] - (a[0] + a[1] + a[2]))[1];
}

const gapTo = (pixels: Buffer, i: number, paper: Rgb) => Math.max(Math.abs(pixels[i * 3] - paper[0]), Math.abs(pixels[i * 3 + 1] - paper[1]), Math.abs(pixels[i * 3 + 2] - paper[2]));

/** How many outer rows and columns still show a dividing line (the grid was not perfectly straight). */
function leftovers(pixels: Buffer, w: number, h: number, paper: Rgb): { top: number; right: number; bottom: number; left: number } {
  const isLine = (count: number, at: (i: number) => number) => {
    let marked = 0;
    for (let i = 0; i < count; i += 1) {
      const gap = gapTo(pixels, at(i), paper);
      if (gap > 8 && gap < 90) marked += 1;
    }
    return marked > count * 0.7;
  };
  const depth = (limit: number, test: (d: number) => boolean) => {
    let cut = 0;
    for (let d = 0; d < limit; d += 1) if (test(d)) cut = d + 2;
    return cut;
  };
  const dy = Math.max(2, Math.round(h * 0.03));
  const dx = Math.max(2, Math.round(w * 0.03));
  return {
    top: depth(dy, (d) => isLine(w, (x) => d * w + x)),
    right: depth(dx, (d) => isLine(h, (y) => y * w + w - 1 - d)),
    bottom: depth(dy, (d) => isLine(w, (x) => (h - 1 - d) * w + x)),
    left: depth(dx, (d) => isLine(h, (y) => y * w + d)),
  };
}

interface Mark {
  pixels: number[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** It goes on into the picture. */
  isDrawing: boolean;
  /** How far from gray, on average. */
  tint: number;
}

/** The separate marks of the top-left corner, a part of the drawing that comes up to it included. */
function cornerMarks(pixels: Buffer, w: number, zoneW: number, zoneH: number, paper: Rgb): Mark[] {
  const seen = new Uint8Array(zoneH * w);
  const marks: Mark[] = [];
  for (let start = 0; start < zoneH * w; start += 1) {
    if (start % w >= zoneW || seen[start] || gapTo(pixels, start, paper) <= INK) continue;
    const mark: Mark = { pixels: [start], x0: w, y0: zoneH, x1: 0, y1: 0, isDrawing: false, tint: 0 };
    seen[start] = 1;
    for (let head = 0; head < mark.pixels.length; head += 1) {
      const i = mark.pixels[head];
      const x = i % w;
      const y = (i - x) / w;
      mark.x0 = Math.min(mark.x0, x);
      mark.x1 = Math.max(mark.x1, x);
      mark.y0 = Math.min(mark.y0, y);
      mark.y1 = Math.max(mark.y1, y);
      const [r, g, b] = [pixels[i * 3], pixels[i * 3 + 1], pixels[i * 3 + 2]];
      mark.tint += Math.max(r, g, b) - Math.min(r, g, b);
      for (let ny = Math.max(0, y - 1); ny <= y + 1; ny += 1) {
        for (let nx = Math.max(0, x - 1); nx <= x + 1; nx += 1) {
          if (gapTo(pixels, ny * w + nx, paper) <= INK) continue;
          if (nx >= zoneW || ny >= zoneH) mark.isDrawing = true;
          else if (!seen[ny * w + nx]) {
            seen[ny * w + nx] = 1;
            mark.pixels.push(ny * w + nx);
          }
        }
      }
    }
    mark.tint /= mark.pixels.length;
    marks.push(mark);
  }
  return marks;
}

/**
 * Wipes the tiny number of the cell. Only what cannot belong to the drawing:
 * a few small sober marks, close to the top-left corner, with white paper all
 * around. Anything else is left as it is.
 */
function wipeNumber(pixels: Buffer, w: number, h: number, paper: Rgb): void {
  const marks = cornerMarks(pixels, w, Math.round(w * 0.24), Math.round(h * 0.2), paper);
  const isPart = ({ isDrawing, tint, x0, y0, x1, y1 }: Mark) => !isDrawing && tint <= 90 && x0 <= w * 0.16 && y0 <= h * 0.12 && x1 - x0 <= w * 0.16 && y1 - y0 <= h * 0.13;
  const number = marks.filter(isPart);
  if (number.length === 0 || number.length > 4) return;
  const x0 = Math.min(...number.map((mark) => mark.x0));
  const y0 = Math.min(...number.map((mark) => mark.y0));
  const x1 = Math.max(...number.map((mark) => mark.x1));
  const y1 = Math.max(...number.map((mark) => mark.y1));
  // As a number is: near the corner, a few per cent high, one or two digits wide.
  if (x0 > w * 0.12 || x1 - x0 > w * 0.16 || y1 - y0 > h * 0.13 || y1 - y0 < h * 0.02) return;
  const box = { x0: Math.max(0, x0 - 2), y0: Math.max(0, y0 - 2), x1: Math.min(w - 1, x1 + 2), y1: Math.min(h - 1, y1 + 2) };
  const touches = marks.some((mark) => !isPart(mark) && mark.pixels.some((i) => i % w >= box.x0 && i % w <= box.x1 && i >= box.y0 * w && i < (box.y1 + 1) * w));
  if (touches) return;
  for (let y = box.y0; y <= box.y1; y += 1) for (let x = box.x0; x <= box.x1; x += 1) for (let c = 0; c < 3; c += 1) pixels[(y * w + x) * 3 + c] = paper[c];
}

async function cutCell(sheet: Raster, n: number, [x0, x1]: [number, number], [y0, y1]: [number, number]): Promise<CutPicture | null> {
  const mx = Math.ceil((x1 - x0) * CELL_MARGIN);
  const my = Math.ceil((y1 - y0) * CELL_MARGIN);
  let w = x1 - x0 - 2 * mx;
  let h = y1 - y0 - 2 * my;
  let pixels = crop(sheet.data, sheet.width, x0 + mx, y0 + my, w, h);
  const paper = paperOf(pixels, w, h);
  const left = leftovers(pixels, w, h, paper);
  if (left.top + left.right + left.bottom + left.left > 0) {
    const inside = { w: w - left.left - left.right, h: h - left.top - left.bottom };
    pixels = crop(pixels, w, left.left, left.top, inside.w, inside.h);
    ({ w, h } = inside);
  }

  wipeNumber(pixels, w, h, paper);
  let ink = 0;
  for (let i = 0; i < w * h; i += 1) if (gapTo(pixels, i, paper) > INK) ink += 1;
  if (ink < w * h * MIN_INK) return null;

  // Slightly gray or cream paper becomes white. A radiograph on black is left as it is.
  if (Math.min(...paper) >= 224 && Math.min(...paper) < 255) for (let i = 0; i < pixels.length; i += 1) pixels[i] = Math.min(255, Math.round((pixels[i] * 255) / paper[i % 3]));

  const side = Math.min(PICTURE_SIDE, Math.max(w, h) * MAX_ENLARGEMENT);
  const { data, info } = await sharp(pixels, { raw: { width: w, height: h, channels: 3 } })
    .resize({ width: side, height: side, fit: "inside", kernel: "lanczos3" })
    .sharpen({ sigma: 0.7, m1: 0.6, m2: 1.5 })
    .webp(WEBP)
    .toBuffer({ resolveWithObject: true });
  return { n, webp: data, w: info.width, h: info.height };
}

/** Cuts the sheet into its twenty pictures. Throws SheetError when it is not a 4×5 grid. */
export async function cutSheet(bytes: Buffer): Promise<CutSheet> {
  const sheet = await decode(bytes);
  const columns = splitAxis(readAxis(sheet, true), PICTURE_COLS);
  const rows = splitAxis(readAxis(sheet, false), PICTURE_ROWS);
  const cells = await Promise.all(
    Array.from({ length: PICTURE_COUNT }, (_, i) =>
      cutCell(sheet, i + 1, columns.cells[i % PICTURE_COLS], rows.cells[Math.floor(i / PICTURE_COLS)]).catch((error) => {
        console.warn(`[explication-images] case ${i + 1} illisible :`, error instanceof Error ? error.message : error);
        return null;
      })
    )
  );
  return { width: sheet.width, height: sheet.height, format: sheet.format, separators: columns.found + rows.found, cells };
}

/** The pictures as they will be shown, side by side, for the check alone (lib/explication-pictures/draw.ts): never sent to a student. */
export async function contactSheet(cells: readonly (CutPicture | null)[]): Promise<string> {
  const side = 272;
  const gap = 4;
  const overlays = await Promise.all(
    cells.flatMap((cell, i) =>
      cell
        ? [
            sharp(cell.webp)
              .resize({ width: side, height: side, fit: "contain", background: "#ffffff" })
              .png()
              .toBuffer()
              .then((input) => ({ input, left: gap + (i % PICTURE_COLS) * (side + gap), top: gap + Math.floor(i / PICTURE_COLS) * (side + gap) })),
          ]
        : []
    )
  );
  const sheet = sharp({ create: { width: gap + PICTURE_COLS * (side + gap), height: gap + PICTURE_ROWS * (side + gap), channels: 3, background: "#9ca3af" } });
  const jpeg = await sheet.composite(overlays).jpeg({ quality: 82 }).toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}
