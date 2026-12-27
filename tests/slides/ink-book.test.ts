import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setPresentAccount } from "@/lib/account-memory";
import type { Stroke } from "@/lib/slides/ink";
import { InkBook } from "@/lib/slides/ink-book";
import { forgetDeckInk, inkKey } from "@/lib/slides/ink-storage";

/** The pen's book: what it keeps, for whom, and when it is erased. */

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const DECK = "dabcdefgh-0123456789ab";
const OTHER = "dabcdefgi-0123456789ab";

let room = Infinity;
const kept = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    get length() {
      return kept.size;
    },
    key: (i: number) => Array.from(kept.keys())[i] ?? null,
    getItem: (key: string) => kept.get(key) ?? null,
    // Like lib/storage-shim.ts: a full storage says nothing.
    setItem: (key: string, value: string) => void (value.length <= room && kept.set(key, value)),
    removeItem: (key: string) => void kept.delete(key),
  },
});

const line = (x: number): Stroke => ({ tool: 0, color: 1, size: 1, points: [x, 100, x + 50, 140, x + 90, 90] });
const inkKeys = () => Array.from(kept.keys()).filter((key) => key.includes("ink"));

beforeEach(() => {
  setPresentAccount(null);
  kept.clear();
  room = Infinity;
  setPresentAccount(A);
});

test("strokes are found again by the same account, slide by slide", () => {
  const book = new InkBook(A, DECK);
  book.change(0, [line(10)]);
  book.change(3, [line(20), line(40)]);
  assert.deepEqual([...book.marked()].sort(), [0, 3]);
  book.flush();
  const again = new InkBook(A, DECK);
  assert.deepEqual([...again.marked()].sort(), [0, 3]);
  assert.equal(again.strokes(0).length, 1);
  assert.equal(again.strokes(3).length, 2);
  assert.equal(again.strokes(1).length, 0);
  assert.equal(new InkBook(A, OTHER).marked().size, 0);
});

test("undo goes back one gesture at a time, clearing included, then through what was saved", () => {
  const book = new InkBook(A, DECK);
  const [one, two] = [line(10), line(20)];
  book.change(0, [one]);
  book.change(0, [one, two]);
  book.clear(0);
  assert.equal(book.strokes(0).length, 0);
  assert.equal(book.marked().has(0), false);
  book.undo(0);
  assert.deepEqual(book.strokes(0), [one, two]);
  book.undo(0);
  assert.deepEqual(book.strokes(0), [one]);
  book.flush();

  const again = new InkBook(A, DECK);
  assert.equal(again.canUndo(0), true);
  again.undo(0);
  assert.equal(again.strokes(0).length, 0);
  assert.equal(again.canUndo(0), false);
  again.undo(0);
  again.flush();
  assert.deepEqual(inkKeys(), []);
});

test("a gesture that changes nothing is not one", () => {
  const book = new InkBook(A, DECK);
  let told = 0;
  book.subscribe(() => (told += 1));
  book.change(0, book.strokes(0));
  book.clear(0);
  assert.equal(told, 0);
  assert.equal(book.canUndo(0), false);
  book.change(0, [line(10)]);
  assert.equal(told, 1);
  // The same array as long as nothing changes: the slide is not drawn again.
  assert.equal(book.strokes(0), book.strokes(0));
});

test("each account has its own strokes, and the next one erases them", () => {
  const book = new InkBook(A, DECK);
  book.change(0, [line(10)]);
  book.flush();
  assert.deepEqual(inkKeys(), [inkKey(A, DECK, 0)]);
  setPresentAccount(B);
  assert.deepEqual(inkKeys(), []);
  assert.equal(new InkBook(B, DECK).strokes(0).length, 0);
});

test("signing out erases everything, and nothing is written afterwards", () => {
  const book = new InkBook(A, DECK);
  book.change(0, [line(10)]);
  book.flush();
  book.change(1, [line(30)]);
  setPresentAccount(null);
  assert.deepEqual(inkKeys(), []);
  book.flush();
  assert.deepEqual(inkKeys(), []);
});

test("signing in again keeps the strokes of a reloaded page", () => {
  const book = new InkBook(A, DECK);
  book.change(0, [line(10)]);
  book.flush();
  setPresentAccount(A);
  assert.equal(new InkBook(A, DECK).strokes(0).length, 1);
});

test("a deleted deck takes its strokes with it, not the others'", () => {
  for (const deck of [DECK, OTHER]) {
    const book = new InkBook(A, deck);
    book.change(2, [line(10)]);
    book.flush();
  }
  forgetDeckInk(A, DECK);
  assert.deepEqual(inkKeys(), [inkKey(A, OTHER, 2)]);
});

test("a full storage is said, and said no more once there is room", () => {
  const book = new InkBook(A, DECK);
  room = 5;
  book.change(0, [line(10)]);
  book.flush();
  assert.equal(book.full(), true);
  assert.equal(book.strokes(0).length, 1);
  room = Infinity;
  book.change(0, [line(10), line(20)]);
  book.flush();
  assert.equal(book.full(), false);
  assert.equal(new InkBook(A, DECK).strokes(0).length, 2);
});
