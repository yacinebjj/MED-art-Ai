import assert from "node:assert/strict";
import { test } from "node:test";
import { contactSheet, cutSheet, type CutPicture } from "@/lib/explication-pictures/sheet";
import { SheetError } from "@/lib/slides/sheet";
import { COUNT, pixelsOf, png, sourceOf, type SheetOptions } from "./sheet-image";

/** One 4×5 sheet in, twenty separate pictures out: cell N is picture N, without its lines nor its number. */

const ONE_TO_TWENTY = Array.from({ length: COUNT }, (_, i) => i + 1);
const drawn = (cells: (CutPicture | null)[]) => cells.filter((cell): cell is CutPicture => cell !== null);

/** Nothing of the dividing lines on the four sides, nothing of the number in the corner: white paper, or the black of a radiograph. */
async function assertClean(picture: CutPicture, isBlack = false): Promise<void> {
  const { w, h, at } = await pixelsOf(picture.webp);
  const stray = (points: [number, number][]) => Math.max(...points.map(([x, y]) => (isBlack ? Math.max(...at(x, y)) - 16 : 255 - Math.min(...at(x, y)))));
  const sides: [number, number][] = [];
  // The drawing may reach the middle of a side: looked at near the corners, where only a line would pass.
  for (const share of [0.03, 0.08, 0.92, 0.97]) sides.push([Math.floor(share * w), 0], [Math.floor(share * w), h - 1], [0, Math.floor(share * h)], [w - 1, Math.floor(share * h)]);
  assert.ok(stray(sides) <= 9, `image ${picture.n} : un trait reste sur un bord`);
  const corner: [number, number][] = [];
  for (let x = 0; x < w * 0.16; x += 2) for (let y = 0; y < h * 0.12; y += 2) corner.push([x, y]);
  // On black, the soft rim of a wiped digit may remain: a tenth of the way to white, that no eye sees.
  assert.ok(stray(corner) <= (isBlack ? 26 : 15), `image ${picture.n} : son numéro reste visible`);
}

async function assertOneToOne(options: SheetOptions, separators: number): Promise<CutPicture[]> {
  const sheet = await cutSheet(await png(options));
  assert.equal(sheet.separators, separators);
  assert.equal(sheet.cells.length, COUNT);
  const cells = drawn(sheet.cells);
  assert.deepEqual(cells.map(({ n }) => n), ONE_TO_TWENTY);
  assert.deepEqual(await Promise.all(cells.map(({ webp }) => sourceOf(webp))), ONE_TO_TWENTY);
  await Promise.all(cells.map((cell) => assertClean(cell, options.full?.(cell.n))));
  return cells;
}

const every = () => true;
/** Eight cells of the twenty, side by side or not. */
const some = (cell: number) => [1, 4, 7, 10, 12, 15, 17, 18].includes(cell);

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
  await Promise.all(drawn(cells).map((cell) => assertClean(cell)));
});

test("radios et coupes qui remplissent leur case : la découpe suit ce qui les sépare", async () => {
  const [xs, ys] = [[0.264, 0.5, 0.737], [0.212, 0.404, 0.596, 0.789]];
  await Promise.all([
    assertOneToOne({ full: every }, 7),
    assertOneToOne({ full: every, w: 1536, h: 1920, line: 3, xs, ys }, 7),
    assertOneToOne({ full: every, lean: 4 }, 7),
    assertOneToOne({ full: every, lineColor: "#ffffff", line: 10, xs, ys }, 7),
  ]);
});

test("radios mêlées à des dessins sur papier blanc", async () => {
  await Promise.all([assertOneToOne({ full: some }, 7), assertOneToOne({ full: some, line: 8 }, 7), assertOneToOne({ full: (cell) => !some(cell), lean: 4 }, 7)]);
});

test("planche-contact : marge blanche tout autour, espaces blancs entre les photographies", async () => {
  const { cells } = await cutSheet(await png({ full: every, margin: 0.03, line: 12, lineColor: "#ffffff" }));
  assert.deepEqual(await Promise.all(drawn(cells).map(({ webp }) => sourceOf(webp))), ONE_TO_TWENTY);
});

test("case vide : elle seule n'a pas d'image, les autres gardent leur place", async () => {
  const { cells } = await cutSheet(await png({ subject: (cell) => (cell === 7 ? null : cell) }));
  assert.equal(cells[6], null);
  assert.deepEqual(await Promise.all(drawn(cells).map(({ webp }) => sourceOf(webp))), ONE_TO_TWENTY.filter((n) => n !== 7));
});

test("une autre grille que 4 × 5 est refusée en entier", async () => {
  const looks: SheetOptions[] = [{}, { line: 0 }, { line: 0, fill: 0.5 }, { full: every }, { full: some }, { full: every, lineColor: "#ffffff", line: 10 }];
  for (const grid of [{ cols: 5, rows: 4 }, { cols: 4, rows: 4 }, { cols: 3, rows: 5 }, { cols: 4, rows: 6 }, { cols: 5, rows: 5 }]) {
    await Promise.all(looks.map(async (look) => assert.rejects(cutSheet(await png({ ...grid, ...look })), SheetError, `${grid.cols}×${grid.rows} ${JSON.stringify(look)}`)));
  }
  // Photographs stuck together: nothing proves the grid.
  await assert.rejects(cutSheet(await png({ full: every, line: 0 })), SheetError);
  await assert.rejects(cutSheet(Buffer.from("<html>quota</html>")), SheetError);
});

test("la planche de contrôle montre les images découpées, à leur place", async () => {
  const { cells } = await cutSheet(await png());
  const url = await contactSheet(cells);
  assert.match(url, /^data:image\/jpeg;base64,/);
  const again = await cutSheet(Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
  assert.deepEqual(await Promise.all(drawn(again.cells).map(({ webp }) => sourceOf(webp))), ONE_TO_TWENTY);
});
