import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { addPoint, decodeInk, encodeInk, erase, stagePoint, strokePath, strokeWidth, thin, type Stroke } from "@/lib/slides/ink";
import { forgetDeckInk, inkKey, inkedSlides } from "@/lib/slides/ink-storage";
import { onAccountLeft, presentAccount, setPresentAccount } from "@/lib/account-memory";

const line = (x0: number, y0: number, x1: number, y1: number, extra: Partial<Stroke> = {}): Stroke => ({ tool: 0, color: 1, size: 1, points: [x0, y0, x1, y1], ...extra });

/** The screen position of a point of the slide, for a slide shown in `rect`. */
const onScreen = (x: number, y: number, rect: { left: number; top: number; width: number; height: number }, turned: boolean): [number, number] =>
  turned ? [rect.left + (1 - y / 720) * rect.width, rect.top + (x / 1280) * rect.height] : [rect.left + (x / 1280) * rect.width, rect.top + (y / 720) * rect.height];

test("a word keeps its strokes in a window, in full screen and on a turned phone", () => {
  const views: [string, { left: number; top: number; width: number; height: number }, boolean][] = [
    ["fenêtre", { left: 212.5, top: 64, width: 960, height: 540 }, false],
    ["plein écran", { left: 0, top: 0, width: 1920, height: 1080 }, false],
    ["téléphone debout", { left: 0, top: 120.25, width: 390, height: 219.375 }, false],
    ["téléphone, slide couchée", { left: 21, top: 90, width: 348, height: 618.6 }, true],
  ];
  for (const [x, y] of [[0, 0], [1280, 720], [640, 360], [313.5, 88.25], [1201, 655]]) {
    for (const [name, rect, turned] of views) {
      const [sx, sy] = onScreen(x, y, rect, turned);
      const [bx, by] = stagePoint(sx, sy, rect, turned);
      assert.ok(Math.abs(bx - x) < 1e-6 && Math.abs(by - y) < 1e-6, `${name} : ${x},${y} → ${bx},${by}`);
    }
  }
});

test("a point out of the slide stays on its edge", () => {
  assert.deepEqual(stagePoint(-50, 900, { left: 0, top: 0, width: 640, height: 360 }), [0, 720]);
});

test("strokes are drawn: a dot, a line, a curve", () => {
  assert.equal(strokePath([]), "");
  assert.equal(strokePath([10, 20]), "M10 20l.01 0");
  assert.equal(strokePath([0, 0, 10, 0]), "M0 0L10 0");
  assert.equal(strokePath([0, 0, 10, 0, 20, 10]), "M0 0Q10 0 15 5L20 10");
  const points = [5, 5];
  assert.equal(addPoint(points, 5.5, 5.5), false);
  assert.equal(addPoint(points, 9, 5), true);
  assert.deepEqual(points, [5, 5, 9, 5]);
});

test("thinning keeps the drawing: straight parts lighten, corners stay", () => {
  const straight = Array.from({ length: 100 }, (_, i) => [i * 2, 50]).flat();
  const light = thin(straight);
  assert.ok(light.length < straight.length / 3);
  for (let i = 2; i < light.length; i += 2) assert.ok(light[i] - light[i - 2] <= 12);
  const corner = [...Array.from({ length: 30 }, (_, i) => [i * 2, 0]).flat(), ...Array.from({ length: 30 }, (_, i) => [58, (i + 1) * 2]).flat()];
  const kept = thin(corner);
  assert.ok(kept.some((_, i) => i % 2 === 0 && kept[i] === 58 && kept[i + 1] === 0), "the corner itself is kept");
});

test("the eraser cuts a line where it passes and leaves the others alone", () => {
  const cut = line(100, 100, 500, 100);
  const other = line(100, 400, 500, 400);
  const strokes = [cut, other];
  assert.equal(erase(strokes, 300, 250, 320, 250, 12), strokes, "nothing touched, nothing changed");
  const after = erase(strokes, 300, 80, 300, 120, 12);
  assert.equal(after.length, 3);
  const gap = 12 + strokeWidth(cut) / 2;
  assert.ok(after[0].points.every((v, i) => i % 2 === 1 || v <= 300 - gap + 0.01));
  assert.ok(after[1].points.every((v, i) => i % 2 === 1 || v >= 300 + gap - 0.01));
  assert.equal(after[2], other);
  // A dot disappears whole.
  assert.deepEqual(erase([{ ...cut, points: [50, 50] }], 50, 50, 50, 50, 12), []);
});

test("what is kept is what was drawn, to half a unit", () => {
  const strokes: Stroke[] = [
    { tool: 0, color: 2, size: 0, points: [12.3, 700.8, 40.1, 690.2, 1279.9, 0.2] },
    { tool: 1, color: 3, size: 2, points: [640, 360] },
  ];
  const back = decodeInk(encodeInk(strokes));
  assert.equal(back.length, 2);
  back.forEach((stroke, i) => {
    assert.deepEqual([stroke.tool, stroke.color, stroke.size, stroke.points.length], [strokes[i].tool, strokes[i].color, strokes[i].size, strokes[i].points.length]);
    stroke.points.forEach((v, k) => assert.ok(Math.abs(v - strokes[i].points[k]) <= 0.25 + 1e-9));
  });
  for (const damaged of [null, "", "{", "{}", "[1]", "[[0,0]]", "[[7,0,0,1,1]]", '[["0",0,0,1,1]]', "[[0,0,0,1]]"]) assert.deepEqual(decodeInk(damaged), []);
});

// ─── accounts ──────────────────────────────────────────────────────────────

const shelf = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  get length() {
    return shelf.size;
  },
  key: (i: number) => [...shelf.keys()][i] ?? null,
  getItem: (key: string) => shelf.get(key) ?? null,
  setItem: (key: string, value: string) => void shelf.set(key, value),
  removeItem: (key: string) => void shelf.delete(key),
};

beforeEach(() => {
  setPresentAccount(null);
  shelf.clear();
  shelf.set("theme", "dark");
  for (const user of ["amine", "lina"]) for (const slide of [0, 3]) shelf.set(inkKey(user, "deck-1", slide), "[[0,0,0,1,1]]");
});

test("signing out erases every stroke of this browser, and nothing else", () => {
  setPresentAccount("amine");
  assert.deepEqual(inkedSlides("amine", "deck-1"), [0, 3]);
  assert.deepEqual(inkedSlides("lina", "deck-1"), [], "another account's strokes leave when this one arrives");
  setPresentAccount(null);
  assert.deepEqual([...shelf.keys()], ["theme"]);
  assert.equal(presentAccount(), null);
});

test("a page opened without a session yet erases nothing, another account erases the first one's strokes", () => {
  setPresentAccount(null);
  assert.equal(shelf.size, 5);
  setPresentAccount("amine");
  let forgotten = 0;
  onAccountLeft(() => (forgotten += 1));
  setPresentAccount("lina");
  assert.equal(forgotten, 1);
  assert.deepEqual(inkedSlides("amine", "deck-1"), []);
});

test("a deleted or replaced deck takes its strokes with it", () => {
  shelf.set(inkKey("amine", "deck-2", 1), "[[0,0,0,1,1]]");
  forgetDeckInk("amine", "deck-1");
  assert.deepEqual(inkedSlides("amine", "deck-1"), []);
  assert.deepEqual(inkedSlides("amine", "deck-2"), [1]);
});
