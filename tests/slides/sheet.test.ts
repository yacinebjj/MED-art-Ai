import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { ASSET_COUNT, GRID_LINE, LINE_ART, SLIDE_BG, channelGap } from "@/lib/slides/constants";
import { SheetError, TARGET_LONG_SIDE, sheetFormat, sliceSheet } from "@/lib/slides/sheet";

const W = 1184;
const H = 888;
const COLORS = ["#C2685B", "#D9A066", "#B94A48", "#E8D3B8", "#8E5A6B", "#D88C7A", "#A7B8C9", "#C9CED6", "#7FB6C9", "#E6B8A2", "#D7DEE6"];

interface Options {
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

const disc = (color: string) => `<circle cx="50" cy="50" r="50" fill="${color}"/>`;
const defaultSubject = (index: number) => (index === 12 ? `<circle cx="50" cy="50" r="48" fill="none" stroke="${LINE_ART}" stroke-width="2.4"/>` : disc(COLORS[index - 1]));

function sheetSvg({ w = W, h = H, xs = [0.25, 0.5, 0.75], ys = [1 / 3, 2 / 3], line = 2, lineColor = GRID_LINE, bg = SLIDE_BG, subject = defaultSubject, extra = "" }: Options = {}): Buffer {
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
const png = (options?: Options) => sharp(sheetSvg(options)).png().toBuffer();

async function pixelsOf(webp: Buffer) {
  const { data, info } = await sharp(webp).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { at: (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)), w: info.width, h: info.height };
}

test("a straight sheet gives twelve large, transparent WebP illustrations", async () => {
  const sheet = await sliceSheet(await png());
  assert.deepEqual([sheet.width, sheet.height, sheet.format, sheet.separators], [W, H, "png", 5]);
  assert.deepEqual(sheet.failures, []);
  assert.equal(sheet.cells.length, ASSET_COUNT);
  for (const [i, cell] of sheet.cells.entries()) {
    assert.ok(cell, `cell ${i + 1}`);
    assert.equal(cell.asset_index, i + 1);
    assert.equal(sheetFormat(cell.webp), "webp");
    const long = Math.max(cell.final_w, cell.final_h);
    assert.ok(long >= 1_080 && long <= 1_200, `cell ${i + 1}: ${long}px`);
    assert.ok(Math.abs(cell.final_w / cell.final_h - cell.trimmed_w / cell.trimmed_h) < 0.02, "no distortion");
    assert.equal(cell.upscale_factor, Math.round((long / Math.max(cell.trimmed_w, cell.trimmed_h)) * 100) / 100);
    assert.ok(channelGap(cell.sampled_bg_hex, SLIDE_BG) <= 2, cell.sampled_bg_hex);
    assert.equal(cell.fade, false);
    const { at, w, h } = await pixelsOf(cell.webp);
    for (const corner of [at(2, 2), at(w - 3, 2), at(2, h - 3), at(w - 3, h - 3)]) assert.equal(corner[3], 0, "no visible square");
  }
});

test("dead borders are trimmed: the subject fills its picture, 3 to 5% of air on each side", async () => {
  const small = await sliceSheet(await png({ subject: (i) => (i === 12 ? defaultSubject(12) : `<circle cx="50" cy="50" r="26" fill="${COLORS[i - 1]}"/>`) }));
  const cell = small.cells[0]!;
  const { at, w, h } = await pixelsOf(cell.webp);
  let left = 0;
  while (at(left, h >> 1)[3] < 128) left += 1;
  let right = 0;
  while (at(w - 1 - right, h >> 1)[3] < 128) right += 1;
  for (const air of [left / w, right / w]) assert.ok(air > 0.025 && air < 0.055, `air ${air}`);
  assert.ok(cell.trimmed_w < cell.raw_w * 0.6, "the empty border is gone");
});

test("shifted, thick or oddly coloured separators are found and never appear in a picture", async () => {
  for (const options of [
    { xs: [0.236, 0.517, 0.762], ys: [0.318, 0.681] },
    { xs: [0.262, 0.49, 0.741], ys: [0.35, 0.655], line: 6 },
    { line: 3, lineColor: "#9FB3C4" },
  ]) {
    const sheet = await sliceSheet(await png(options));
    assert.equal(sheet.separators, 5);
    assert.deepEqual(sheet.failures, []);
    for (const cell of sheet.cells) {
      const { at, w, h } = await pixelsOf(cell!.webp);
      for (let i = 0; i < w; i += 7) assert.ok(at(i, 1)[3] < 20 && at(i, h - 2)[3] < 20, "no line left at the top or bottom");
      for (let i = 0; i < h; i += 7) assert.ok(at(1, i)[3] < 20 && at(w - 2, i)[3] < 20, "no line left on a side");
    }
  }
});

test("without any separator the arithmetic grid is used", async () => {
  const sheet = await sliceSheet(await png({ line: 0 }));
  assert.equal(sheet.separators, 0);
  assert.equal(sheet.cells.filter(Boolean).length, ASSET_COUNT);
});

test("another grid (3×4) is refused as a whole", async () => {
  const lines = [1 / 3, 2 / 3].map((x) => `<rect x="${x * W}" y="0" width="2" height="${H}" fill="${GRID_LINE}"/>`).join("") + [0.25, 0.75].map((y) => `<rect x="0" y="${y * H}" width="${W}" height="2" fill="${GRID_LINE}"/>`).join("");
  await assert.rejects(sliceSheet(await png({ line: 0, subject: () => "", extra: lines })), SheetError);
});

test("an empty or tiny cell falls back alone", async () => {
  const sheet = await sliceSheet(await png({ subject: (i) => (i === 3 ? "" : i === 7 ? `<circle cx="50" cy="50" r="7" fill="#D88C7A"/>` : defaultSubject(i)) }));
  assert.deepEqual(
    [...sheet.failures].sort((a, b) => a.asset_index - b.asset_index).map((f) => f.asset_index),
    [3, 7]
  );
  assert.equal(sheet.cells[2], null);
  assert.equal(sheet.cells[6], null);
  assert.equal(sheet.cells.filter(Boolean).length, 10);
});

test("a background that drifted is sampled, and still disappears", async () => {
  const sheet = await sliceSheet(await sharp(await png({ bg: "#1D3044" })).jpeg({ quality: 82 }).toBuffer());
  assert.equal(sheet.format, "jpeg");
  for (const cell of sheet.cells) {
    assert.ok(channelGap(cell!.sampled_bg_hex, "#1D3044") <= 3, cell!.sampled_bg_hex);
    const { at, w, h } = await pixelsOf(cell!.webp);
    assert.ok([at(2, 2), at(w - 3, h - 3)].every((p) => p[3] === 0));
  }
});

test("a dark area inside the subject is kept, a cavity is not a hole", async () => {
  const sheet = await sliceSheet(await png({ subject: (i) => (i === 1 ? `${disc("#C2685B")}<circle cx="50" cy="50" r="20" fill="#1A2B3B"/>` : defaultSubject(i)) }));
  const { at, w, h } = await pixelsOf(sheet.cells[0]!.webp);
  const centre = at(w >> 1, h >> 1);
  assert.equal(centre[3], 255);
  assert.ok(centre[0] < 60 && centre[2] < 90, `still dark: ${centre}`);
});

test("Lanczos3 and the light sharpening leave no halo around a contour", async () => {
  const sheet = await sliceSheet(await png({ subject: (i) => (i === 12 ? defaultSubject(12) : disc("#B08070")) }));
  const { at, w, h } = await pixelsOf(sheet.cells[1]!.webp);
  const [r, g, b] = [0xb0, 0x80, 0x70];
  // Laid on the slide, a line through the disc goes from the background to the subject without passing either.
  const slide = [0x16, 0x28, 0x38];
  let overshoot = 0;
  for (let x = 0; x < w; x += 1) {
    const [pr, pg, pb, pa] = at(x, h >> 1);
    [pr, pg, pb].forEach((value, c) => {
      const seen = (value * pa + slide[c] * (255 - pa)) / 255;
      const [low, high] = [Math.min(slide[c], [r, g, b][c]), Math.max(slide[c], [r, g, b][c])];
      overshoot = Math.max(overshoot, low - seen, seen - high);
    });
  }
  assert.ok(overshoot <= 14, `overshoot ${overshoot.toFixed(1)}/255`);
});

test("a picture that is already large is not enlarged further", async () => {
  const sheet = await sliceSheet(await png({ w: 5_600, h: 4_200 }));
  for (const cell of sheet.cells) {
    assert.ok(Math.max(cell!.final_w, cell!.final_h) <= 1_200);
    assert.ok(cell!.upscale_factor <= 1, `${cell!.upscale_factor}`);
  }
  assert.equal(TARGET_LONG_SIDE, 1_120);
});

test("a radiograph keeps its greys up to its own straight edge", async () => {
  const film = `<rect x="6" y="0" width="88" height="100" fill="#101010"/>${[20, 40, 60, 80].map((y) => `<rect x="6" y="${y}" width="88" height="3" fill="#2B2D30"/>`).join("")}<rect x="42" y="0" width="16" height="100" fill="#C8C8C8"/>`;
  const sheet = await sliceSheet(await png({ subject: (i) => (i === 8 ? film : defaultSubject(i)) }), [8]);
  const { at, w, h } = await pixelsOf(sheet.cells[7]!.webp);
  let holes = 0;
  for (let y = Math.round(h * 0.1); y < h * 0.9; y += 5) for (let x = Math.round(w * 0.12); x < w * 0.88; x += 5) if (at(x, y)[3] < 250) holes += 1;
  assert.equal(holes, 0);
});

test("what is not an image is refused", async () => {
  await assert.rejects(sliceSheet(Buffer.from("<html>erreur</html>")), SheetError);
  await assert.rejects(sliceSheet(sheetSvg()), SheetError, "an SVG is never decoded");
  await assert.rejects(sliceSheet((await png()).subarray(0, 4_000)), SheetError);
  await assert.rejects(sliceSheet(await png({ w: 320, h: 240 })), SheetError);
});
