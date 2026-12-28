import assert from "node:assert/strict";
import { test } from "node:test";
import { contactSheet, cutSheet, type CutPicture } from "@/lib/explication-pictures/sheet";
import { SheetError } from "@/lib/slides/sheet";
import { COUNT, pixelsOf, png, sourceOf, type SheetOptions } from "./sheet-image";

/** One 4×5 sheet in, twenty separate pictures out: cell N is picture N, without its lines nor its number. */

const ONE_TO_TWENTY = Array.from({ length: COUNT }, (_, i) => i + 1);
const drawn = (cells: (CutPicture | null)[]) => cells.filter((cell): cell is CutPicture => cell !== null);

/** Nothing of the dividing lines on the four sides, nothing of the number in the corner. */
async function assertClean(picture: CutPicture): Promise<void> {
  const { w, h, at } = await pixelsOf(picture.webp);
  const darkest = (points: [number, number][]) => Math.min(...points.map(([x, y]) => Math.min(...at(x, y))));
  const sides: [number, number][] = [];
  // The drawing may reach the middle of a side: looked at near the corners, where only a line would pass.
  for (const share of [0.03, 0.08, 0.92, 0.97]) sides.push([Math.floor(share * w), 0], [Math.floor(share * w), h - 1], [0, Math.floor(share * h)], [w - 1, Math.floor(share * h)]);
  assert.ok(darkest(sides) >= 246, `image ${picture.n} : un trait reste sur un bord`);
  const corner: [number, number][] = [];
  for (let x = 0; x < w * 0.16; x += 2) for (let y = 0; y < h * 0.12; y += 2) corner.push([x, y]);
  assert.ok(darkest(corner) >= 240, `image ${picture.n} : son numéro reste visible`);
}

async function assertOneToOne(options: SheetOptions, separators: number): Promise<CutPicture[]> {
  const sheet = await cutSheet(await png(options));
  assert.equal(sheet.separators, separators);
  assert.equal(sheet.cells.length, COUNT);
  const cells = drawn(sheet.cells);
  assert.deepEqual(cells.map(({ n }) => n), ONE_TO_TWENTY);
  assert.deepEqual(await Promise.all(cells.map(({ webp }) => sourceOf(webp))), ONE_TO_TWENTY);
  await Promise.all(cells.map(assertClean));
  return cells;
}

test("case N → image N, quelles que soient la taille et la forme de la planche", async () => {
  await Promise.all([assertOneToOne({ w: 896, h: 1120, line: 1 }, 7), assertOneToOne({ w: 1602, h: 2003, line: 3 }, 7), assertOneToOne({ w: 928, h: 1236 }, 7)]);
});

test("traits décalés de quelques pour cent : la découpe les suit", async () => {
  await assertOneToOne({ xs: [0.27, 0.52, 0.73], ys: [0.18, 0.42, 0.61, 0.79] }, 7);
});

test("sans trait : coordonnées arithmétiques exactes, 2,5 % retirés de chaque côté", async () => {
  // 1000 × 1250 : cases de 250 × 250, 7 px retirés de chaque côté → 236 px, agrandis trois fois.
  for (const { w, h } of await assertOneToOne({ w: 1000, h: 1250, line: 0 }, 0)) assert.deepEqual([w, h], [708, 708]);
});

test("papier légèrement gris ou crème : blanc pur à l'arrivée", async () => {
  const { cells } = await cutSheet(await png({ paper: "#f3f1ea", lineColor: "#c4c4c4" }));
  assert.equal(drawn(cells).length, COUNT);
  await Promise.all(drawn(cells).map(assertClean));
});

test("case vide : elle seule n'a pas d'image, les autres gardent leur place", async () => {
  const { cells } = await cutSheet(await png({ subject: (cell) => (cell === 7 ? null : cell) }));
  assert.equal(cells[6], null);
  assert.deepEqual(await Promise.all(drawn(cells).map(({ webp }) => sourceOf(webp))), ONE_TO_TWENTY.filter((n) => n !== 7));
});

test("une autre grille que 4 × 5 est refusée en entier", async () => {
  for (const grid of [{ cols: 5, rows: 4 }, { cols: 4, rows: 4 }, { cols: 3, rows: 5 }, { cols: 4, rows: 6 }]) {
    await assert.rejects(cutSheet(await png(grid)), SheetError, `${grid.cols}×${grid.rows}`);
  }
  await assert.rejects(cutSheet(Buffer.from("<html>quota</html>")), SheetError);
});

test("la planche de contrôle montre les images découpées, à leur place", async () => {
  const { cells } = await cutSheet(await png());
  const url = await contactSheet(cells);
  assert.match(url, /^data:image\/jpeg;base64,/);
  const again = await cutSheet(Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
  assert.deepEqual(await Promise.all(drawn(again.cells).map(({ webp }) => sourceOf(webp))), ONE_TO_TWENTY);
});
