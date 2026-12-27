import { calls, down, files, orders, resetCalls, tables } from "./fake-cloud";
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanUpAfterDeletion } from "@/lib/account-deletion";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { SLIDES_CACHE_VERSION, courseContent, deckIdOf, deckKey, editionOf } from "@/lib/slides/cache-key";
import { ASSET_COUNT, DISCIPLINES } from "@/lib/slides/constants";
import { createDeck } from "@/lib/slides/create";
import { draw } from "@/lib/slides/draw";
import { courseFigures } from "@/lib/slides/figures";
import { normalizeOutline, normalizeSlide, settleDeck } from "@/lib/slides/normalize";
import { SLIDES_BUCKET, claimSheet, failSheet, findDeck, readAssets, readSlides, removeCourseDecks, saveSheet } from "@/lib/slides/store";
import { COURSE, PLAN, answerFor, outlineAnswer } from "./fixtures";

/** One deck per course, whoever brings it: what is asked of the models, what is stored, what each student can reach. */

interface Student {
  id: string;
  course: number;
  /** Studio generations counted and not given back. */
  units: number;
}

let count = 0;
const student = (): Student => {
  count += 1;
  return { id: `00000000-0000-4000-8000-${String(count).padStart(12, "0")}`, course: 7_000 + count, units: 0 };
};

/** As app/api/studio/slides/images: the first one who asks has the sheet drawn, the others are told it is taken. */
async function drawFor({ id, course }: Student, deckId: string): Promise<"ready" | "claimed" | "failed" | "not found"> {
  const place = await findDeck(id, course, deckId);
  const assets = place && (await readAssets(place));
  if (!place || !assets) return "not found";
  const sheet = await claimSheet(place);
  if (sheet === null) return "claimed";
  try {
    const { pictures, telemetry } = await draw(assets);
    await saveSheet(place, sheet, pictures, telemetry);
    return "ready";
  } catch {
    await failSheet(place, sheet, "test");
    return "failed";
  }
}

/** As app/api/studio/slides and the page that calls it: the sheet is asked for as soon as it is known. */
async function create(who: Student, text: string): Promise<string> {
  const creation = await createDeck({
    userId: who.id,
    courseId: who.course,
    content: courseContent(text),
    billing: {
      reserve: async () => {
        who.units += 1;
        return { allowed: true } as Awaited<ReturnType<Parameters<typeof createDeck>[0]["billing"]["reserve"]>>;
      },
      refund: async () => void (who.units -= 1),
      capacity: async () => ({ allowed: true }),
    },
    onFailure: () => undefined,
  });
  if (creation.state !== "making") return creation.state;
  let sheet: Promise<unknown> = Promise.resolve();
  const made = await creation.finish(({ deckId }) => (sheet = drawFor(who, deckId)));
  await sheet;
  return made ? "made" : "failed";
}

const seen = async (who: Student) => (await readSlides(who.id, who.course)).current;
const inBucket = (prefix: string) => Array.from(files.keys()).filter((name) => name.startsWith(`${SLIDES_BUCKET}/${prefix}`));

/** The deck and its twelve pictures, really served by their links. */
async function assertComplete(who: Student): Promise<string> {
  const view = await seen(who);
  assert.ok(view, "the deck is there");
  assert.equal(view.deck.language, "fr");
  assert.equal(view.sheet, "ready");
  assert.equal(view.images.filter(Boolean).length, ASSET_COUNT);
  await Promise.all(
    view.images.map(async (image) => {
      const answer = await fetch(image!.src);
      assert.equal(answer.headers.get("content-type"), "image/webp");
      assert.match(answer.headers.get("cache-control") ?? "", /max-age=31536000/);
      assert.equal(Buffer.from(await answer.arrayBuffer()).toString("latin1", 8, 12), "WEBP");
    })
  );
  return view.deck.deck_id;
}

// ─── the key ───────────────────────────────────────────────────────────────

test("one course, one key: what nobody sees does not count, one sign that is read does", () => {
  const key = (text: string) => deckKey(courseContent(text));
  const same = [
    COURSE.replaceAll("\n", "\r\n"),
    `\n\n${COURSE}  \n`,
    COURSE.replaceAll(" ", "\u00a0").normalize("NFD"),
    COURSE.replaceAll("'", "\u2019").replaceAll("-", "\u2011"),
    COURSE.replace("ventricule", "ventri\u00adcule\u200b").replace("fraction", "\ufefffraction"),
    COURSE.replaceAll("\n", "   \n\n\n"),
  ];
  for (const text of same) assert.equal(key(text), key(COURSE));
  const others = [
    COURSE.replace("2,5 mg", "25 mg"),
    COURSE.replace("2,5 mg", "2.5 mg"),
    COURSE.replace("inférieure à 40", "supérieure à 40"),
    COURSE.replace("ventricule gauche", "ventricule droit"),
    COURSE.replace("kaliémie", "natrémie"),
    COURSE.replace("NT-proBNP", "nt-proBNP"),
    COURSE.replace("à 35 %", "a 35 %"),
    `${COURSE} Fin.`,
    COURSE.slice(1),
    "FEVG < 40 %",
    "FEVG > 40 %",
    "FEVG ≤ 40 %",
    "10² cellules",
    "102 cellules",
  ];
  assert.equal(new Set([COURSE, ...others].map(key)).size, others.length + 1);
});

test("the version of the cache is in the key: one more, and every course is made again", () => {
  assert.equal(editionOf(), `v${SLIDES_CACHE_VERSION}`);
  const content = courseContent(COURSE);
  assert.equal(new Set([`v${SLIDES_CACHE_VERSION}`, `v${SLIDES_CACHE_VERSION + 1}`, editionOf(2)].map((edition) => deckKey(content, edition))).size, 3);
});

// ─── the students ──────────────────────────────────────────────────────────

test("A creates (one text, one image), B has the same course (nothing), A leaves for good, B keeps everything", async () => {
  const [a, b] = [student(), student()];
  resetCalls();
  assert.equal(await create(a, COURSE), "made");
  assert.deepEqual([calls.outline, calls.images], [1, 1]);
  assert.equal(calls.batches, 4, "14 slides, four by four");
  const deckId = await assertComplete(a);
  assert.deepEqual([orders.at(-1)!.model, orders.at(-1)!.aspect_ratio, "resolution" in orders.at(-1)!], ["meta/muse-image", "4:3", false]);

  // The same course, saved by another program.
  resetCalls();
  assert.equal(await create(b, `\ufeff${COURSE.replaceAll("\n", "\r\n").replaceAll("'", "\u2019")}\r\n`), "ready");
  assert.deepEqual(calls, { outline: 0, batches: 0, images: 0, checks: 0 });
  assert.equal(await assertComplete(b), deckId);
  assert.equal(await drawFor(b, deckId), "claimed");
  assert.deepEqual([a.units, b.units], [1, 1], "each student counts their own generation");
  assert.equal(calls.images, 0);

  // Nothing shared says who made it.
  const shared = [...inBucket("shared/").map((name) => `${name} ${files.get(name)!.type === "image/webp" ? "" : files.get(name)!.body}`), ...(tables.get("ai_generation_ledger") ?? []).map((row) => JSON.stringify(row))].join("\n");
  for (const { id, course } of [a, b]) assert.ok(!shared.includes(id) && !shared.includes(String(course)));

  assert.ok(inBucket(`${a.id}/`).length > 0);
  assert.equal(await cleanUpAfterDeletion(getSupabaseAdmin(), a.id, new Map()), true);
  assert.deepEqual(inBucket(`${a.id}/`), []);
  assert.equal(await seen(a), null);
  assert.equal(await assertComplete(b), deckId);
  assert.deepEqual(calls, { outline: 0, batches: 0, images: 0, checks: 0 });
});

test("a course that has its slides keeps them; deleted, they come back the same", async () => {
  const c = student();
  resetCalls();
  assert.equal(await create(c, COURSE), "ready");
  const deckId = await assertComplete(c);
  assert.equal(await create(c, COURSE), "exists");
  assert.equal(await create(c, `${COURSE} Un autre texte.`), "exists");
  assert.equal(c.units, 1, "a refused creation counts nothing");
  await removeCourseDecks(c.id, c.course);
  assert.equal(await seen(c), null);
  assert.equal(await create(c, COURSE), "ready");
  assert.equal(await assertComplete(c), deckId);
  assert.deepEqual(calls, { outline: 0, batches: 0, images: 0, checks: 0 });
});

test("nobody reaches a deck whose course they do not have", async () => {
  const stranger = student();
  const deckId = deckIdOf(deckKey(courseContent(COURSE)));
  assert.equal(await findDeck(stranger.id, stranger.course, deckId), null);
  assert.equal(await drawFor(stranger, deckId), "not found");
  assert.equal(await seen(stranger), null);
});

test("six students at the same instant: one generation, one image, six complete decks", async () => {
  const course = `${COURSE} Cours demandé par toute la promotion.`;
  const six = Array.from({ length: 6 }, student);
  resetCalls();
  assert.deepEqual(new Set(await Promise.all(six.map((who) => create(who, course)))), new Set(["made"]));
  assert.deepEqual([calls.outline, calls.batches, calls.images], [1, 4, 1]);
  assert.equal(new Set(await Promise.all(six.map(assertComplete))).size, 1);
  assert.deepEqual(six.map(({ units }) => units), [1, 1, 1, 1, 1, 1]);
});

test("the same student twice at the same instant: the second is told that it is running", async () => {
  const who = student();
  resetCalls();
  assert.deepEqual((await Promise.all([create(who, `${COURSE} Double appui.`), create(who, `${COURSE} Double appui.`)])).sort(), ["made", "running"]);
  assert.deepEqual([calls.outline, calls.images, who.units], [1, 1, 1]);
});

test("a deck that fails gives everything back, and what was paid for is used by the next creation", async () => {
  const course = `${COURSE} Panne des fournisseurs.`;
  const [a, b] = [student(), student()];
  resetCalls();
  down.batches = 400;
  assert.equal(await create(a, course), "failed");
  delete down.batches;
  assert.equal(a.units, 0);
  assert.equal(await seen(a), null);
  assert.deepEqual(inBucket(`${a.id}/`), [], "no link, no lock");
  assert.deepEqual([calls.outline, calls.images], [1, 1]);
  assert.equal(await create(b, course), "made");
  assert.deepEqual([calls.outline, calls.images], [1, 1], "neither the plan nor the sheet is paid twice");
  await assertComplete(b);
});

test("a sheet that fails is never asked again by itself: only a new creation may order another", async () => {
  const course = `${COURSE} Planche refusée.`;
  const [a, b] = [student(), student()];
  resetCalls();
  down.images = 500;
  assert.equal(await create(a, course), "made");
  delete down.images;
  assert.equal(calls.images, 1, "one request, no retry");
  const view = await seen(a);
  assert.deepEqual([view!.sheet, view!.images.filter(Boolean).length], ["failed", 0]);
  assert.equal(await drawFor(a, view!.deck.deck_id), "claimed");
  assert.equal(calls.images, 1);

  assert.equal(await create(b, course), "ready");
  assert.equal((await seen(b))!.sheet, "pending");
  assert.deepEqual((await Promise.all([drawFor(b, view!.deck.deck_id), drawFor(a, view!.deck.deck_id)])).sort(), ["claimed", "ready"]);
  assert.deepEqual([calls.outline, calls.images], [1, 2]);
  await Promise.all([a, b].map(assertComplete));
});

test("a deck from before, in Arabic, is still shown to its student, and never written over", async () => {
  const who = student();
  const own = `${SLIDES_BUCKET}/${who.id}/${who.course}/dmjk2l9aa-0123456789ab`;
  const put = (name: string, value: unknown) => files.set(`${own}/${name}`, { body: Buffer.from(JSON.stringify(value)), type: "application/json", cache: "", at: new Date().toISOString() });
  const outline = normalizeOutline(outlineAnswer("ar", PLAN));
  const slides = settleDeck(PLAN.map((plan, i) => normalizeSlide(plan, answerFor(plan, i + 1, "ar"), { assets: outline.sheet.items, figures: courseFigures(COURSE), removed: { count: 0 } })!));
  const { title, subtitle, filiere, stage, module, sheet } = outline;
  put("assets.json", sheet);
  put("deck.json", { version: 1, deck_id: "dmjk2l9aa-0123456789ab", created_at: "2026-12-26T10:00:00.000Z", language: "ar", direction: "rtl", title, subtitle, filiere, stage, module, accent_palette: DISCIPLINES[module].palette, asset_sheet: sheet, slides });
  const until = Math.floor(Date.now() / 1000) + 5 * 24 * 3600;
  put(`sheet-${until}.json`, { assets: Array.from({ length: ASSET_COUNT }, () => ({ w: 1_120, h: 1_000, bg: "#162838", fade: false })), links: Array.from({ length: ASSET_COUNT }, (_, i) => `https://db.test/${i}`), telemetry: {} });
  const view = await seen(who);
  assert.deepEqual([view!.deck.language, view!.deck.direction, view!.sheet, view!.images.filter(Boolean).length], ["ar", "rtl", "ready", ASSET_COUNT]);
  resetCalls();
  assert.equal(await create(who, COURSE), "exists");
  assert.deepEqual([who.units, calls.outline, calls.images], [0, 0, 0]);
});

test("without the ledger table, the files alone still give one deck to everybody", async () => {
  down.table = true;
  const course = `${COURSE} Table absente.`;
  const [a, b] = [student(), student()];
  resetCalls();
  assert.equal(await create(a, course), "made");
  assert.deepEqual([calls.outline, calls.images], [1, 1]);
  assert.equal(await create(b, course), "ready");
  assert.deepEqual([calls.outline, calls.batches, calls.images], [1, 4, 1]);
  assert.equal(await assertComplete(b), await assertComplete(a));
});
