import { calls, down, files, orders, resetCalls, stubborn, tables } from "./fake-cloud";
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanUpAfterDeletion } from "@/lib/account-deletion";
import { STUDIO_MODEL } from "@/lib/ai/openrouter";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { SLIDES_CACHE_VERSION, courseContent, deckIdOf, deckKey, editionOf } from "@/lib/slides/cache-key";
import { ASSET_COUNT, DECK_LANGUAGES, DISCIPLINES, directionOf, type DeckLanguage, type SlidesLanguage } from "@/lib/slides/constants";
import { createDeck } from "@/lib/slides/create";
import { draw } from "@/lib/slides/draw";
import { courseFigures } from "@/lib/slides/figures";
import { normalizeOutline, normalizeSlide, settleDeck } from "@/lib/slides/normalize";
import { SLIDES_BUCKET, claimSheet, failSheet, findDeck, listDecks, readAssets, readSlides, removeDecks, saveSheet } from "@/lib/slides/store";
import { staysInFrench } from "@/lib/slides/write";
import { COURSE, PLAN, answerFor, outlineAnswer } from "./fixtures";

/** One deck per course, whoever brings it: what is asked of the models, what is stored, what each student can reach. */

interface Student {
  id: string;
  course: number;
  /** Studio generations counted and not given back. */
  units: number;
}

const NOTHING = { outline: 0, batches: 0, images: 0, checks: 0, translations: 0 };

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
async function create(who: Student, text: string, language: DeckLanguage = "fr"): Promise<string> {
  const creation = await createDeck({
    userId: who.id,
    courseId: who.course,
    language,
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

const seen = async (who: Student, language: DeckLanguage = "fr") => (await readSlides(who.id, who.course, language)).current;
/** What the tile and the list of results know: the languages of the finished decks. */
const listed = async (who: Student) => (await listDecks(who.id, who.course)).decks.map(({ language }) => language);
const inBucket = (prefix: string) => Array.from(files.keys()).filter((name) => name.startsWith(`${SLIDES_BUCKET}/${prefix}`));

/** The deck and its twelve pictures, really served by their links. */
async function assertComplete(who: Student, language: DeckLanguage = "fr"): Promise<string> {
  const view = await seen(who, language);
  assert.ok(view, "the deck is there");
  assert.equal(view.deck.language, language);
  assert.equal(staysInFrench(view.deck), language === "fr");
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
  const key = (text: string) => deckKey(courseContent(text), "fr");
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
  assert.equal(new Set([`v${SLIDES_CACHE_VERSION}`, `v${SLIDES_CACHE_VERSION + 1}`, editionOf(2)].map((edition) => deckKey(content, "fr", edition))).size, 3);
});

test("the French decks made before English came back keep their key, and English has its own", () => {
  const content = courseContent(COURSE);
  // If this one moves, every French deck already made is written and paid for again.
  assert.equal(deckKey(content, "fr", "v1"), "4a62da3c060aadcb7c1e82e1ecfeef0e6e4cca5e06e41296a9caddf6ae9905ad");
  assert.notEqual(deckKey(content, "en"), deckKey(content, "fr"));
  assert.deepEqual(DECK_LANGUAGES, ["fr", "en"], "nothing is written in Arabic");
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
  assert.deepEqual(calls, NOTHING);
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
  assert.deepEqual(calls, NOTHING);
});

test("a course that has its slides keeps them; deleted, they come back the same", async () => {
  const c = student();
  resetCalls();
  assert.equal(await create(c, COURSE), "ready");
  const deckId = await assertComplete(c);
  assert.equal(await create(c, COURSE), "exists");
  assert.equal(await create(c, `${COURSE} Un autre texte.`), "exists");
  assert.equal(c.units, 1, "a refused creation counts nothing");
  assert.equal(await removeDecks(c.id, c.course, "fr"), true);
  assert.equal(await seen(c), null);
  assert.equal(await create(c, COURSE), "ready");
  assert.equal(await assertComplete(c), deckId);
  assert.deepEqual(calls, NOTHING);
});

test("French and English are two decks of one course: each is written once for everybody, and neither ever touches the other", async () => {
  const course = `${COURSE} Deux langues.`;
  const [a, b] = [student(), student()];
  resetCalls();
  assert.equal(await create(a, course, "fr"), "made");
  const french = await assertComplete(a, "fr");
  assert.equal(await seen(a, "en"), null);

  // The first English one is written and drawn; the French one is not looked at.
  resetCalls();
  assert.equal(await create(a, course, "en"), "made");
  assert.deepEqual(calls, { outline: 1, batches: 4, images: 1, checks: 1, translations: 0 });
  assert.deepEqual([orders.at(-1)!.model, orders.at(-1)!.aspect_ratio, "resolution" in orders.at(-1)!], ["meta/muse-image", "4:3", false]);
  const english = await assertComplete(a, "en");
  assert.notEqual(english, french);
  assert.equal(await assertComplete(a, "fr"), french);
  assert.deepEqual([await create(a, course, "en"), await create(a, course, "fr"), a.units], ["exists", "exists", 2]);

  // The second student, in both languages: not one call.
  resetCalls();
  assert.deepEqual([await create(b, course, "en"), await create(b, course, "fr")], ["ready", "ready"]);
  assert.deepEqual([await assertComplete(b, "en"), await assertComplete(b, "fr")], [english, french]);
  assert.deepEqual(calls, NOTHING);

  // One is deleted: the other stays, for this student as for the others.
  assert.equal(await removeDecks(b.id, b.course, "en"), true);
  assert.deepEqual([await seen(b, "en"), await findDeck(b.id, b.course, english)], [null, null]);
  assert.equal(await assertComplete(b, "fr"), french);
  assert.equal(await create(b, course, "en"), "ready");
  assert.equal(await removeDecks(b.id, b.course, "fr"), true);
  assert.equal(await seen(b, "fr"), null);
  assert.deepEqual([await assertComplete(b, "en"), await assertComplete(a, "en"), await assertComplete(a, "fr")], [english, english, french]);
  assert.deepEqual(calls, NOTHING);
});

test("both languages asked at the same instant are both made", async () => {
  const who = student();
  assert.deepEqual(await Promise.all(DECK_LANGUAGES.map((language) => create(who, `${COURSE} Deux à la fois.`, language))), ["made", "made"]);
  await Promise.all(DECK_LANGUAGES.map((language) => assertComplete(who, language)));
  assert.deepEqual(await listed(who), ["fr", "en"]);
});

test("the list of a course's decks: empty before, each one once it is finished, gone as soon as it is deleted", async () => {
  const who = student();
  const list = () => listDecks(who.id, who.course);
  assert.deepEqual(await list(), { decks: [], making: false });
  const creation = create(who, `${COURSE} Liste.`, "en");
  while (!(await list()).making);
  assert.deepEqual(await list(), { decks: [], making: true });
  assert.equal(await creation, "made");
  const { decks, making } = await list();
  assert.deepEqual([making, decks.map(({ deckId, language }) => [deckId, language])], [false, [[(await seen(who, "en"))!.deck.deck_id, "en"]]]);
  assert.ok(Math.abs(Date.now() - Date.parse(decks[0].at)) < 60_000);
  assert.equal(await create(who, `${COURSE} Liste.`, "fr"), "made");
  assert.deepEqual(await listed(who), ["fr", "en"]);
  await removeDecks(who.id, who.course, "fr");
  assert.deepEqual(await listed(who), ["en"]);
  await removeDecks(who.id, who.course, "en");
  assert.deepEqual(await list(), { decks: [], making: false });
});

test("asked for English, a model that answers in French is refused; when all of them do, everything is given back", async () => {
  const [a, b] = [student(), student()];
  resetCalls();
  stubborn.model = STUDIO_MODEL;
  assert.equal(await create(a, `${COURSE} Modèle têtu.`, "en"), "made");
  assert.deepEqual([calls.outline, calls.batches, calls.images], [2, 8, 1]);
  await assertComplete(a, "en");
  stubborn.model = "all";
  assert.equal(await create(b, `${COURSE} Modèles têtus.`, "en"), "failed");
  delete stubborn.model;
  assert.deepEqual([b.units, calls.images, await listed(b)], [0, 1, []]);
});

test("a French sentence left in an English deck is translated; a French deck never is", async () => {
  const who = student();
  resetCalls();
  stubborn.leak = "Le ramipril à faible dose protège le rein des patients";
  assert.equal(await create(who, `${COURSE} Phrase oubliée.`, "en"), "made");
  assert.equal(calls.translations, 4, "one per batch");
  assert.ok((await seen(who, "en"))!.deck.slides.every(({ takeaway }) => takeaway === "Low-dose ramipril protects the kidney"));
  assert.equal(await create(who, `${COURSE} Phrase oubliée.`, "fr"), "made");
  assert.equal(calls.translations, 4);
  assert.ok((await seen(who, "fr"))!.deck.slides.every(({ takeaway }) => takeaway === stubborn.leak));
  delete stubborn.leak;
});

test("nobody reaches a deck whose course they do not have", async () => {
  const stranger = student();
  const deckId = deckIdOf(deckKey(courseContent(COURSE), "fr"));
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
  assert.equal(new Set(await Promise.all(six.map((who) => assertComplete(who)))).size, 1);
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
  await Promise.all([a, b].map((who) => assertComplete(who)));
});

/** A deck as the first version left it: in the student's own folder. */
function giveOwnDeck(who: Student, language: SlidesLanguage): string {
  const deckId = "dmjk2l9aa-0123456789ab";
  const own = `${SLIDES_BUCKET}/${who.id}/${who.course}/${deckId}`;
  const put = (name: string, value: unknown) => files.set(`${own}/${name}`, { body: Buffer.from(JSON.stringify(value)), type: "application/json", cache: "", at: new Date().toISOString() });
  const outline = normalizeOutline(outlineAnswer(language, PLAN));
  const slides = settleDeck(PLAN.map((plan, i) => normalizeSlide(plan, answerFor(plan, i + 1, language), { assets: outline.sheet.items, figures: courseFigures(COURSE), removed: { count: 0 } })!));
  const { title, subtitle, filiere, stage, module, sheet } = outline;
  put("assets.json", sheet);
  put("deck.json", { version: 1, deck_id: deckId, created_at: "2026-12-26T10:00:00.000Z", language, direction: directionOf(language), title, subtitle, filiere, stage, module, accent_palette: DISCIPLINES[module].palette, asset_sheet: sheet, slides });
  const until = Math.floor(Date.now() / 1000) + 5 * 24 * 3600;
  put(`sheet-${until}.json`, { assets: Array.from({ length: ASSET_COUNT }, () => ({ w: 1_120, h: 1_000, bg: "#162838", fade: false })), links: Array.from({ length: ASSET_COUNT }, (_, i) => `https://db.test/${i}`), telemetry: {} });
  return deckId;
}

test("a deck from before, in Arabic, is still shown to its student in the French place, and never written over", async () => {
  const who = student();
  const deckId = giveOwnDeck(who, "ar");
  const view = await seen(who);
  assert.deepEqual([view!.deck.language, view!.deck.direction, view!.sheet, view!.images.filter(Boolean).length], ["ar", "rtl", "ready", ASSET_COUNT]);
  assert.deepEqual(await listDecks(who.id, who.course), { decks: [{ deckId, language: "ar", at: "2026-12-26T10:00:00.000Z" }], making: false });
  resetCalls();
  assert.equal(await create(who, COURSE), "exists");
  assert.deepEqual([who.units, calls.outline, calls.images], [0, 0, 0]);

  // English beside it: made, then deleted, and the Arabic one is still there.
  assert.equal(await seen(who, "en"), null);
  assert.equal(await create(who, COURSE, "en"), "made");
  assert.deepEqual(await listed(who), ["ar", "en"]);
  assert.equal(await removeDecks(who.id, who.course, "en"), true);
  assert.equal((await seen(who))!.deck.deck_id, deckId);
  assert.equal(await removeDecks(who.id, who.course, "fr"), true);
  assert.deepEqual([await seen(who), await listed(who)], [null, []]);
});

test("an English deck from before is found under English, and French can be made beside it", async () => {
  const who = student();
  const deckId = giveOwnDeck(who, "en");
  assert.deepEqual([(await seen(who, "en"))!.deck.deck_id, await seen(who, "fr")], [deckId, null]);
  assert.equal(await create(who, COURSE, "en"), "exists");
  assert.equal(await create(who, COURSE, "fr"), "ready");
  assert.deepEqual([await listed(who), (await seen(who, "en"))!.deck.deck_id], [["fr", "en"], deckId]);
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
  assert.equal(await create(b, course, "en"), "made");
  assert.deepEqual([await listed(a), await listed(b)], [["fr"], ["fr", "en"]]);
});
