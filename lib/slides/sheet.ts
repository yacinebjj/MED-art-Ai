import sharp from "sharp";
import { ASSET_COUNT, GRID_COLS, GRID_ROWS, SLIDE_BG } from "@/lib/slides/constants";

/**
 * Studio « Slides » — the scissors and the enlarger: one 4×3 sheet in,
 * twelve large illustrations out. For each cell:
 *
 *  1. the real separators are looked for around width/4 and height/3 (the
 *     arithmetic grid when the model drew none), then 2.5% is cut inside;
 *  2. the background is sampled in the corners, and what is connected to the
 *     border and of that colour becomes transparent. The edge keeps its own
 *     softness, so the illustration lies on the slide without any square;
 *  3. dead borders are trimmed, 4% of air is left around the subject;
 *  4. Lanczos3 enlargement to 960 px on the long side, light optical
 *     sharpening, WebP.
 *
 * A cell that cannot be read is null: its slide shows its HTML/SVG version.
 */

/** Inside each cell, on each side: removes what is left of a separator. */
const CELL_MARGIN = 0.025;
/** Air kept around the trimmed subject, on each side. */
const BREATHING = 0.04;
/**
 * Long side of a finished illustration. The largest one on the 1280×720 stage
 * is 614 px long, 921 px on a 1080p screen: beyond, a sheet this size has no
 * more detail to give, only weight. A subject already near it is not resized.
 */
export const TARGET_LONG_SIDE = 960;
const MIN_LONG_SIDE = 900;
const MAX_LONG_SIDE = 1_100;
/** Same edges on screen as quality 86, a quarter lighter with the size above. */
const WEBP = { quality: 80, effort: 4, alphaQuality: 85, smartSubsample: true };
/** Background tolerance per channel, widened with the picture's own noise. */
const TOLERANCE_MIN = 8;
const TOLERANCE_MAX = 14;
/** A line must be one along this share of the sheet, subjects aside. */
const LINE_SHARE = 0.6;
/** Separators are looked for this far from their arithmetic place. */
const LINE_WINDOW = 0.05;
/** A subject smaller than this (long side, in sheet pixels) cannot be enlarged into anything readable. */
const MIN_SUBJECT_SIDE = 72;
const MIN_SHEET_WIDTH = 480;
const MAX_SHEET_PIXELS = 40_000_000;

export type SheetFormat = "png" | "jpeg" | "webp";

export interface SlicedAsset {
  asset_index: number;
  webp: Buffer;
  /** Cell on the sheet, trimmed subject (with its air), finished file. */
  raw_w: number;
  raw_h: number;
  trimmed_w: number;
  trimmed_h: number;
  final_w: number;
  final_h: number;
  upscale_factor: number;
  sampled_bg_hex: string;
  /** The picture reaches its own edges (it had no flat background there): the slide fades them. */
  fade: boolean;
}

export type CellFailure = "empty" | "too_small" | "unreadable";

export interface SlicedSheet {
  width: number;
  height: number;
  format: SheetFormat;
  /** Separators really found, of the 5 inner ones. */
  separators: number;
  cells: (SlicedAsset | null)[];
  failures: { asset_index: number; reason: CellFailure }[];
}

/** The whole sheet is unusable: every slide falls back to HTML/SVG. */
export class SheetError extends Error {
  /** For « AI military chat » (errorCode, lib/military/report.ts). */
  code = "SHEET_REJECTED";
}

type Rgb = [number, number, number];

interface Raster {
  data: Buffer;
  width: number;
  height: number;
}

const hexOf = ([r, g, b]: Rgb) => `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const rgbOf = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** Only what an image model answers with, whatever its declared type. */
export function sheetFormat(bytes: Buffer): SheetFormat | null {
  if (bytes.length > 12 && bytes.readUInt32BE(0) === 0x89504e47) return "png";
  if (bytes.length > 12 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length > 12 && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

async function decode(bytes: Buffer): Promise<Raster & { format: SheetFormat }> {
  const format = sheetFormat(bytes);
  if (!format) throw new SheetError("La planche n'est ni un PNG, ni un JPEG, ni un WebP.");
  let raster;
  try {
    raster = await sharp(bytes, { limitInputPixels: MAX_SHEET_PIXELS, pages: 1 }).flatten({ background: SLIDE_BG }).toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  } catch (error) {
    throw new SheetError(`Planche illisible : ${error instanceof Error ? error.message : error}`);
  }
  const { data, info } = raster;
  if (info.channels !== 3 || info.width < MIN_SHEET_WIDTH || info.height < (MIN_SHEET_WIDTH * GRID_ROWS) / GRID_COLS / 1.5) throw new SheetError(`Planche inexploitable : ${info.width}×${info.height}.`);
  return { data, width: info.width, height: info.height, format };
}

// ─── the grid ──────────────────────────────────────────────────────────────

/**
 * For each column (or row): the share of its pixels that stand out from a
 * flat neighbourhood on both sides. Near 1 on a separator, near 0 elsewhere,
 * whatever the exact colour the model gave its lines; pixels where a subject
 * lies on the line do not count.
 */
function lineShares({ data, width, height }: Raster, vertical: boolean): Float32Array {
  const across = vertical ? width : height;
  const along = vertical ? height : width;
  const reach = Math.max(4, Math.round(across * 0.008));
  const step = vertical ? 3 : width * 3;
  const stride = vertical ? width * 3 : 3;
  const shares = new Float32Array(across);
  const sampled = along > 1_400 ? 2 : 1;
  const [r0, g0, b0] = rgbOf(SLIDE_BG);
  for (let x = 0; x < across; x += 1) {
    const before = Math.max(0, x - reach);
    const after = Math.min(across - 1, x + reach);
    let flat = 0;
    let lines = 0;
    for (let y = 0; y < along; y += sampled) {
      const at = y * stride + x * step;
      const a = y * stride + before * step;
      const b = y * stride + after * step;
      // The neighbourhood: the same dark colour on both sides.
      if (Math.abs(data[a] - data[b]) > 12 || Math.abs(data[a + 1] - data[b + 1]) > 12 || Math.abs(data[a + 2] - data[b + 2]) > 12) continue;
      if (Math.abs(data[a] - r0) + Math.abs(data[a + 1] - g0) + Math.abs(data[a + 2] - b0) > 90) continue;
      flat += 1;
      const gap = Math.abs(data[at] - data[a]) + Math.abs(data[at + 1] - data[a + 1]) + Math.abs(data[at + 2] - data[a + 2]);
      if (gap > 24) lines += 1;
    }
    shares[x] = flat * sampled > along * 0.25 ? lines / flat : 0;
  }
  return shares;
}

/** Where each cell starts and ends along one axis, separators excluded. */
function splitAxis(shares: Float32Array, parts: number): { cells: [number, number][]; found: number; foreign: number } {
  const size = shares.length;
  const reach = Math.round(size * LINE_WINDOW);
  const edges: { from: number; to: number }[] = [];
  const claimed = new Uint8Array(size);
  let found = 0;
  for (let k = 0; k <= parts; k += 1) {
    const place = Math.min(size - 1, Math.round((k * size) / parts));
    let from = -1;
    let to = -1;
    for (let x = Math.max(0, place - reach); x <= Math.min(size - 1, place + reach); x += 1) {
      claimed[x] = 1;
      if (shares[x] < LINE_SHARE) continue;
      if (from < 0) from = x;
      to = x;
    }
    if (from >= 0 && k > 0 && k < parts) found += 1;
    // Outside the sheet's own frame, when it drew one; at the arithmetic place when there is no line.
    edges.push(from >= 0 ? { from, to } : { from: k === parts ? size : place, to: k === 0 ? -1 : place });
  }
  let foreign = 0;
  for (let x = 1; x < size; x += 1) if (!claimed[x] && shares[x] >= LINE_SHARE && shares[x - 1] < LINE_SHARE) foreign += 1;
  return { cells: Array.from({ length: parts }, (_, k): [number, number] => [edges[k].to + 1, edges[k + 1].from]), found, foreign };
}

// ─── one cell ──────────────────────────────────────────────────────────────

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0;

/** The background: the median of the four corners' medians, and how much it varies there. */
function sampleBackground(pixels: Buffer, w: number, h: number): { bg: Rgb; tolerance: number } {
  const pw = Math.max(3, Math.round(w * 0.07));
  const ph = Math.max(3, Math.round(h * 0.07));
  const corners: Rgb[] = [];
  const spreads: number[] = [];
  for (const [ox, oy] of [[0, 0], [w - pw, 0], [0, h - ph], [w - pw, h - ph]]) {
    const channels: [number[], number[], number[]] = [[], [], []];
    for (let y = oy; y < oy + ph; y += 1) for (let x = ox; x < ox + pw; x += 1) for (let c = 0; c < 3; c += 1) channels[c].push(pixels[(y * w + x) * 3 + c]);
    const corner = channels.map((values) => median([...values])) as Rgb;
    corners.push(corner);
    spreads.push(median(channels[1].map((value) => Math.abs(value - corner[1]))));
  }
  // The middle of four values: one corner covered by the subject does not move it.
  const middle = (values: number[]) => {
    const sorted = values.sort((a, b) => a - b);
    return (sorted[1] + sorted[2]) / 2;
  };
  const bg = [0, 1, 2].map((c) => middle(corners.map((corner) => corner[c]))) as Rgb;
  const noise = middle(spreads);
  return { bg, tolerance: Math.min(TOLERANCE_MAX, Math.max(TOLERANCE_MIN, Math.round(TOLERANCE_MIN + noise * 2.5))) };
}

/**
 * The matte: 0 where the background reaches from the border, 1 on the
 * subject, and a ramp through the soft pixels that touch the background: the
 * more a pixel stands out, or the deeper it lies, the more it is the
 * subject's. A dark area inside the subject is never reached. `reach`: how
 * deep the ramp may go, in pixels.
 */
function matteOf(pixels: Buffer, w: number, h: number, bg: Rgb, tolerance: number, reach: number): Float32Array {
  const size = w * h;
  const gap = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) {
    const at = i * 3;
    gap[i] = Math.min(255, Math.max(Math.abs(pixels[at] - bg[0]), Math.abs(pixels[at + 1] - bg[1]), Math.abs(pixels[at + 2] - bg[2])));
  }
  const alpha = new Float32Array(size).fill(1);
  const depth = new Int16Array(size).fill(-1);
  const queue = new Int32Array(size);
  let tail = 0;
  const push = (i: number, d: number) => {
    depth[i] = d;
    queue[tail] = i;
    tail += 1;
  };
  /** Walks from what is queued to every neighbour `enter` accepts. */
  const walk = (head: number, enter: (i: number, from: number) => void) => {
    for (; head < tail; head += 1) {
      const i = queue[head];
      const x = i % w;
      if (x > 0 && depth[i - 1] < 0) enter(i - 1, i);
      if (x < w - 1 && depth[i + 1] < 0) enter(i + 1, i);
      if (i >= w && depth[i - w] < 0) enter(i - w, i);
      if (i < size - w && depth[i + w] < 0) enter(i + w, i);
    }
  };
  const seed = (i: number) => {
    if (depth[i] < 0 && gap[i] <= tolerance) push(i, 0);
  };
  for (let x = 0; x < w; x += 1) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y += 1) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  walk(0, (i) => {
    if (gap[i] <= tolerance) push(i, 0);
  });
  for (let i = 0; i < tail; i += 1) alpha[queue[i]] = 0;
  const soft = tolerance * 3;
  walk(0, (i, from) => {
    const d = depth[from] + 1;
    if (gap[i] >= soft || d > reach) return;
    push(i, d);
    const t = Math.max(0, (gap[i] - tolerance) / (soft - tolerance));
    const out = t * t * (3 - 2 * t);
    alpha[i] = 1 - (1 - out) * (1 - (d - 1) / reach);
  });
  return alpha;
}

/** The subject's box: rows and columns with more than a few specks of it. */
function subjectBox(alpha: Float32Array, w: number, h: number): { x: number; y: number; w: number; h: number } | null {
  const rows = new Uint32Array(h);
  const cols = new Uint32Array(w);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (alpha[y * w + x] < 0.25) continue;
      rows[y] += 1;
      cols[x] += 1;
    }
  }
  const range = (counts: Uint32Array, floor: number): [number, number] | null => {
    // Two lines in a row: a lone speck does not hold the box open.
    let first = 0;
    while (first < counts.length - 1 && !(counts[first] >= floor && counts[first + 1] >= floor)) first += 1;
    let last = counts.length - 1;
    while (last > first && !(counts[last] >= floor && counts[last - 1] >= floor)) last -= 1;
    return last > first ? [first, last] : null;
  };
  const vertical = range(rows, Math.max(2, Math.round(w * 0.006)));
  const horizontal = range(cols, Math.max(2, Math.round(h * 0.006)));
  if (!vertical || !horizontal) return null;
  return { x: horizontal[0], y: vertical[0], w: horizontal[1] - horizontal[0] + 1, h: vertical[1] - vertical[0] + 1 };
}

/** How many outer rows or columns of the cell are still a separator (the grid was not perfectly straight). */
function leftoverLines(pixels: Buffer, w: number, h: number, bg: Rgb): { top: number; bottom: number; left: number; right: number } {
  const isLine = (count: number, at: (i: number) => number) => {
    let marked = 0;
    for (let i = 0; i < count; i += 1) {
      const p = at(i) * 3;
      const gap = Math.max(Math.abs(pixels[p] - bg[0]), Math.abs(pixels[p + 1] - bg[1]), Math.abs(pixels[p + 2] - bg[2]));
      if (gap > 10 && gap < 90) marked += 1;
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
    bottom: depth(dy, (d) => isLine(w, (x) => (h - 1 - d) * w + x)),
    left: depth(dx, (d) => isLine(h, (y) => y * w + d)),
    right: depth(dx, (d) => isLine(h, (y) => y * w + w - 1 - d)),
  };
}

function crop(source: Buffer, sw: number, channels: number, x: number, y: number, w: number, h: number): Buffer {
  const out = Buffer.allocUnsafe(w * h * channels);
  for (let row = 0; row < h; row += 1) {
    const from = ((y + row) * sw + x) * channels;
    source.copy(out, row * w * channels, from, from + w * channels);
  }
  return out;
}

async function sliceCell(sheet: Raster, index: number, [x0, x1]: [number, number], [y0, y1]: [number, number], film: boolean): Promise<SlicedAsset | CellFailure> {
  const rawW = x1 - x0;
  const rawH = y1 - y0;
  const mx = Math.ceil(rawW * CELL_MARGIN);
  const my = Math.ceil(rawH * CELL_MARGIN);
  let w = rawW - 2 * mx;
  let h = rawH - 2 * my;
  if (w < 48 || h < 48) return "too_small";
  let pixels = crop(sheet.data, sheet.width, 3, x0 + mx, y0 + my, w, h);
  let { bg, tolerance } = sampleBackground(pixels, w, h);

  const left = leftoverLines(pixels, w, h, bg);
  if (left.top || left.bottom || left.left || left.right) {
    const nw = w - left.left - left.right;
    const nh = h - left.top - left.bottom;
    pixels = crop(pixels, w, 3, left.left, left.top, nw, nh);
    w = nw;
    h = nh;
    ({ bg, tolerance } = sampleBackground(pixels, w, h));
  }

  // A radiograph is grey on black up to its own straight edge: it is cut there, never softened inside.
  const alpha = matteOf(pixels, w, h, bg, tolerance, film ? 1 : Math.max(3, Math.round(Math.max(w, h) * 0.05)));
  const box = subjectBox(alpha, w, h);
  let inked = 0;
  for (let i = 0; i < alpha.length; i += 1) inked += alpha[i];
  if (!box || inked < alpha.length * 0.008) return "empty";
  if (Math.max(box.w, box.h) < MIN_SUBJECT_SIDE) return "too_small";

  // The subject, its colours freed from the background they were mixed with, in its own air.
  const air = Math.round(Math.max(box.w, box.h) * BREATHING);
  const tw = box.w + 2 * air;
  const th = box.h + 2 * air;
  const rgba = Buffer.alloc(tw * th * 4);
  let edge = 0;
  for (let y = 0; y < th; y += 1) {
    const sy = box.y - air + y;
    for (let x = 0; x < tw; x += 1) {
      const sx = box.x - air + x;
      const to = (y * tw + x) * 4;
      const inside = sx >= 0 && sy >= 0 && sx < w && sy < h;
      const a = inside ? alpha[sy * w + sx] : 0;
      const from = inside ? (sy * w + sx) * 3 : 0;
      for (let c = 0; c < 3; c += 1) rgba[to + c] = a > 0.02 ? Math.min(255, Math.max(0, Math.round((pixels[from + c] - (1 - a) * bg[c]) / a))) : Math.round(bg[c]);
      rgba[to + 3] = Math.round(a * 255);
      if (inside && a > 0.6 && (sx === 0 || sy === 0 || sx === w - 1 || sy === h - 1)) edge += 1;
    }
  }

  const long = Math.max(tw, th);
  let image = sharp(rgba, { raw: { width: tw, height: th, channels: 4 } });
  if (long < MIN_LONG_SIDE || long > MAX_LONG_SIDE)
    image = image.resize({ width: tw >= th ? TARGET_LONG_SIDE : undefined, height: th > tw ? TARGET_LONG_SIDE : undefined, fit: "inside", kernel: "lanczos3", withoutEnlargement: false });
  const { data, info } = await image.sharpen({ sigma: 0.7, m1: 0.6, m2: 1.5 }).webp(WEBP).toBuffer({ resolveWithObject: true });
  return {
    asset_index: index,
    webp: data,
    raw_w: rawW,
    raw_h: rawH,
    trimmed_w: tw,
    trimmed_h: th,
    final_w: info.width,
    final_h: info.height,
    upscale_factor: Math.round((Math.max(info.width, info.height) / long) * 100) / 100,
    sampled_bg_hex: hexOf(bg),
    fade: edge > (w + h) * 0.12,
  };
}

/**
 * Cuts, trims and enlarges the twelve illustrations of a sheet. `films`: the
 * cells that show diagnostic imaging. Throws SheetError when the sheet as a
 * whole cannot be used.
 */
export async function sliceSheet(bytes: Buffer, films: readonly number[] = []): Promise<SlicedSheet> {
  const sheet = await decode(bytes);
  const columns = splitAxis(lineShares(sheet, true), GRID_COLS);
  const rows = splitAxis(lineShares(sheet, false), GRID_ROWS);
  // Straight lines from edge to edge where a 4×3 grid has none: another grid, whose cells are not the ones that were ordered.
  if (columns.foreign > 0 || rows.foreign > 0) throw new SheetError(`Grille inattendue : ${columns.foreign} ligne(s) verticale(s) et ${rows.foreign} horizontale(s) hors de la grille 4×3.`);

  const failures: SlicedSheet["failures"] = [];
  const cells = await Promise.all(
    Array.from({ length: ASSET_COUNT }, async (_, i) => {
      const index = i + 1;
      const cell = await sliceCell(sheet, index, columns.cells[i % GRID_COLS], rows.cells[Math.floor(i / GRID_COLS)], films.includes(index)).catch((error): CellFailure => {
        console.warn(`[studio-slides] vignette ${index} illisible :`, error instanceof Error ? error.message : error);
        return "unreadable";
      });
      if (typeof cell !== "string") return cell;
      failures.push({ asset_index: index, reason: cell });
      return null;
    })
  );
  return { width: sheet.width, height: sheet.height, format: sheet.format, separators: columns.found + rows.found, cells, failures };
}

/** A light copy of the sheet for the vision check: readable subjects, few tokens. */
export async function sheetPreview(bytes: Buffer): Promise<string> {
  const jpeg = await sharp(bytes, { limitInputPixels: MAX_SHEET_PIXELS, pages: 1 }).flatten({ background: SLIDE_BG }).resize({ width: 1_200, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}
