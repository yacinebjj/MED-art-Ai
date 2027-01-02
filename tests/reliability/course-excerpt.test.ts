import assert from "node:assert/strict";
import { test } from "node:test";
import { courseExcerpt, WHOLE_COURSE_CHARS } from "@/lib/course-excerpt";
import { MAX_SOURCE_CHARS } from "@/lib/course-generation-shared";

const CHAPTERS = ["I. DÉFINITION", "II. ÉPIDÉMIOLOGIE", "III. PHYSIOPATHOLOGIE", "IV. CLINIQUE", "V. PARACLINIQUE", "VI. CONTRE-INDICATIONS", "VII. TRAITEMENT", "VIII. PRONOSTIC"];

function course(length: number): string {
  let text = "";
  let line = 0;
  const perChapter = Math.ceil(length / CHAPTERS.length);
  CHAPTERS.forEach((chapter, index) => {
    text += `${chapter}\n`;
    while (text.length < perChapter * (index + 1)) text += `- Ligne ${++line} : donnée médicale précise du chapitre ${index + 1}.\n`;
  });
  return text;
}

test("a course that fits is given to the character", () => {
  const text = `  ${course(20_000)}\n\n`;
  assert.equal(courseExcerpt(text, 60_000), text);
  assert.equal(courseExcerpt(text, text.length), text);
});

test("the limit shown to students is the one the generators use", () => {
  assert.equal(WHOLE_COURSE_CHARS, MAX_SOURCE_CHARS);
});

for (const [length, budget] of [[61_000, 60_000], [143_000, 60_000], [900_000, 60_000], [70_000, 28_000], [70_000, 16_000], [70_000, 8_000], [70_000, 6_000]]) {
  test(`a course of ${length} characters read in ${budget}: within the budget, from the first line to the last, no line cut`, () => {
    const text = course(length);
    const excerpt = courseExcerpt(text, budget);
    assert.ok(excerpt.length <= budget, `${excerpt.length} > ${budget}`);
    assert.ok(excerpt.length > budget * 0.7, `only ${excerpt.length} of ${budget}`);
    const lines = new Set(text.split("\n"));
    const read = excerpt.split("\n").filter((line) => line !== "" && line !== "[…]");
    for (const line of read) assert.ok(lines.has(line.replace(/ \[…\]$/, "")), `cut line: ${line}`);
    const last = text.trimEnd().split("\n").at(-1)!;
    assert.ok(excerpt.startsWith("I. DÉFINITION"));
    assert.ok(excerpt.includes(last), "the end of the course is read");
    // Never the same line twice, and always in the order of the course.
    const numbers = read.flatMap((line) => line.match(/^- Ligne (\d+) /)?.[1] ?? []).map(Number);
    assert.deepEqual(numbers, [...new Set(numbers)].sort((a, b) => a - b));
  });
}

test("a passage that starts inside a chapter says which one", () => {
  const excerpt = courseExcerpt(course(143_000), 60_000);
  const openings = excerpt.split("\n\n[…]\n").slice(1).map((passage) => passage.split("\n")[0]);
  assert.ok(openings.length >= 4);
  for (const line of openings) assert.match(line, /^[IVX]+\. /);
  // « - Ligne … du chapitre 6 » can only be read under the heading of chapter 6.
  let chapter = "";
  for (const line of excerpt.split("\n")) {
    const heading = CHAPTERS.findIndex((title) => line.startsWith(title));
    if (heading !== -1) chapter = String(heading + 1);
    const of = line.match(/du chapitre (\d)/)?.[1];
    if (of) assert.equal(of, chapter, line);
  }
});

test("text without any line break is cut between sentences", () => {
  const text = Array.from({ length: 3_000 }, (_, index) => `Phrase numéro ${index} sur la maladie.`).join(" ");
  const excerpt = courseExcerpt(text, 20_000);
  assert.ok(excerpt.length <= 20_000);
  for (const passage of excerpt.split("\n\n[…]\n")) {
    assert.match(passage, /^Phrase numéro/);
    assert.match(passage, /maladie\.\s*$/);
  }
});

test("a very small budget keeps the opening of the course, as before", () => {
  const text = course(30_000);
  assert.equal(courseExcerpt(text, 1_500), text.slice(0, 1_500));
});
