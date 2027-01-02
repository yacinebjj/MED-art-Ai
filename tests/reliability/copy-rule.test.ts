import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, test } from "node:test";
import { FREE_COPY_CHARS, KEPT_NOTICE, onOwnTextRoute, watchCopies } from "@/lib/copy-rule";
import { LEGAL_PAGES } from "@/lib/legal";

/**
 * What a student copies by hand: a short passage leaves as it is, a longer
 * one of a lesson stays in the app, and what the student writes is never
 * touched.
 */

/** Something of the page: `inside` lists what the selectors of the rule find around it. */
class Element {
  inside: string[];
  constructor(...inside: string[]) {
    this.inside = inside;
  }
  closest(selectors: string): Element | null {
    return selectors.split(", ").some((selector) => this.inside.includes(selector)) ? this : null;
  }
}

const LESSON = new Element();
const page = { pathname: "/dashboard/module/41", selected: "", typed: "" };
const kept = new Map<string, string>();
const page_ = Object.assign(new EventTarget(), {
  execCommand: (command: string, _ui: boolean, text: string) => command === "insertText" && ((page.typed += text), true),
});
Object.assign(globalThis, {
  Element,
  document: page_,
  window: { location: page, getSelection: () => page.selected },
  sessionStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) },
});

/** Does it, and says what the clipboard then holds: null when the browser does its own copy or paste. */
function act(type: "copy" | "cut" | "paste", target: Element, clipboard = "", handled = false): string | null {
  const event = Object.assign(new Event(type, { cancelable: true }), {
    clipboardData: { getData: () => clipboard, setData: (_format: string, text: string) => (clipboard = text) },
  });
  Object.defineProperty(event, "target", { value: target });
  if (handled) event.preventDefault();
  page_.dispatchEvent(event);
  return event.defaultPrevented ? clipboard : null;
}

const SHORT = "La dyspnée est une gêne respiratoire ressentie par le patient.";
const LONG = "La dyspnée paroxystique nocturne réveille le patient. ".repeat(20);
const FIELD = new Element("textarea");

let told: number;
let stop: () => void;
const watch = (language: "fr" | "en") => watchCopies(language, () => void told++);
beforeEach(() => {
  Object.assign(page, { pathname: "/dashboard/module/41", selected: "", typed: "" });
  kept.clear();
  told = 0;
  stop = watch("fr");
});
afterEach(() => stop());

test("a short passage leaves the app as it is", () => {
  page.selected = SHORT;
  assert.equal(act("copy", LESSON), SHORT);
  page.selected = "x".repeat(FREE_COPY_CHARS);
  assert.equal(act("copy", LESSON), page.selected);
  assert.equal(told, 0);
});

test("a long passage stays in the app: the student is told at once, and any field gives it back", () => {
  page.selected = LONG;
  const clipboard = act("copy", LESSON)!;
  assert.match(clipboard, /^Ce passage est trop long .* \(500 caractères au plus\)\. Dans l'application, il se colle en entier\.$/);
  assert.equal(told, 1);
  act("paste", FIELD, clipboard);
  assert.equal(page.typed, LONG);

  page.selected = "x".repeat(FREE_COPY_CHARS + 1);
  assert.equal(act("cut", LESSON), clipboard);

  stop();
  stop = watch("en");
  page.selected = LONG;
  assert.match(act("copy", LESSON)!, /^This passage is too long/);
  assert.ok(KEPT_NOTICE.fr.description.includes("500") && KEPT_NOTICE.en.description.includes("500"));
});

test("what the student writes is copied and cut by the browser itself, whatever its length", () => {
  page.selected = LONG;
  for (const own of [FIELD, new Element("input"), new Element("[contenteditable='true']"), new Element("[data-own-text]")]) assert.equal(act("cut", own), null);
  for (const pathname of ["/dashboard/billing", "/dashboard/billing/pool/ABC", "/dashboard/notes", ...LEGAL_PAGES.map(({ href }) => href)]) {
    page.pathname = pathname;
    assert.deepEqual([onOwnTextRoute(), act("copy", LESSON)], [true, null], pathname);
  }
  // Its highlights quote the lessons; an address that only looks like one of these pages is none.
  for (const pathname of ["/dashboard/notes/highlights", "/dashboard/notes-old", "/dashboard", "/"]) {
    page.pathname = pathname;
    assert.ok(act("copy", LESSON), pathname);
  }
  assert.equal(kept.size, 1);
});

test("any other text is pasted by the browser, and a field with a rule of its own keeps it", () => {
  page.selected = LONG;
  const clipboard = act("copy", LESSON)!;
  assert.equal(act("paste", FIELD, "0555 12 34 56"), null);
  act("paste", FIELD, clipboard, true);
  kept.clear();
  assert.equal(act("paste", FIELD, clipboard), null);
  assert.equal(page.typed, "");
});

test("nothing selected, nothing copied", () => {
  assert.equal(act("copy", LESSON), null);
  assert.equal(told, 0);
});

test("the lessons read without network follow the same rule, in the same words", () => {
  const offline = readFileSync(new URL("../../public/offline.html", import.meta.url), "utf8");
  page.selected = LONG;
  const french = act("copy", LESSON);
  stop();
  stop = watch("en");
  const english = act("copy", LESSON);
  assert.deepEqual(Array.from(offline.matchAll(/tooLong: "([^"]+)"/g), ([, sentence]) => sentence), [english, french]);
  assert.ok(offline.includes(`var isShort = text.trim().length <= ${FREE_COPY_CHARS};`));
  assert.ok(offline.includes(`sessionStorage.setItem("${Array.from(kept.keys())[0]}", text)`));
});
