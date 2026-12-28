import { answers, texts, resetCloud } from "./cloud";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { PICTURE_COUNT, placeMarkers, withoutMarkers } from "@/lib/explication-pictures/markers";
import { MAX_DESCRIPTION_CHARS, lessonBlocks, planPictures, shareOut, sheetOrder, storedPlan } from "@/lib/explication-pictures/plan";
import { LESSON, LONG_LESSON, STORY_SECTION } from "./fixtures";
import { illustrate } from "./plan-model";

/** Which twenty illustrations, where, and the exact order given to Muse Image. */

const soon = () => Date.now() + 100_000;
beforeEach(resetCloud);

test("exactement 20 marqueurs, uniques, dans l'ordre, chacun après le bloc qu'il illustre", async () => {
  for (const lesson of [LESSON, LONG_LESSON]) {
    resetCloud();
    const orders = await planPictures(lesson, soon());
    assert.equal(texts.length, 1);
    assert.deepEqual(orders.map(({ n }) => n), Array.from({ length: 20 }, (_, i) => i + 1));
    const marked = placeMarkers(lesson, orders);
    assert.deepEqual(marked.match(/\[IMG_\d{2}\]/g), orders.map(({ marqueur }) => marqueur));
    assert.equal(orders[0].marqueur, "[IMG_01]");
    assert.equal(orders[19].marqueur, "[IMG_20]");
    assert.equal(withoutMarkers(marked), lesson);
    const ends = new Map(lessonBlocks(lesson).map((block) => [block.end, block.text]));
    for (const { at, legende, description } of orders) {
      // The fake model says which passage it illustrates: the marker stands right after that very block.
      assert.ok(ends.get(at)?.replace(/[*_`#>|]+/g, " ").replace(/\s+/g, " ").includes(legende), legende);
      assert.ok(description.length >= 60 && description.length <= MAX_DESCRIPTION_CHARS);
    }
  }
});

test("jamais dans l'histoire d'ouverture, le titre, le sommaire, le récapitulatif, la ligne arabe ni un schéma", async () => {
  const orders = await planPictures(LESSON, soon());
  const first = LESSON.indexOf("## 1. ");
  const last = LESSON.indexOf("## Récapitulatif");
  assert.ok(LESSON.indexOf(STORY_SECTION) < first);
  for (const { at } of orders) {
    assert.ok(at > first && at < last);
    const block = LESSON.slice(0, at).split("\n\n").at(-1)!;
    assert.doesNotMatch(block, /[\u0600-\u06FF]|^```|^#/);
  }
});

test("réponse incomplète : seules les manquantes sont redemandées, jamais une de trop", async () => {
  answers.plan = [(request) => illustrate(request).slice(0, 13), illustrate];
  const orders = await planPictures(LESSON, soon());
  assert.equal(orders.length, PICTURE_COUNT);
  assert.equal(new Set(orders.map(({ at }) => at)).size, PICTURE_COUNT);
  assert.equal(texts.length, 2);
  assert.match(texts[1].user, /Only 7 new ones are missing/);
  assert.match(texts[1].system, /Exactly 7 illustrations/);
});

test("un numéro de bloc faux est corrigé par la citation, une citation inventée est refusée", async () => {
  answers.plan = [
    (request) => illustrate(request).map((item, i) => (i === 0 ? { ...item, bloc: 999 } : i === 1 ? { ...item, extrait: "le pancréas digère une phrase qui n'existe nulle part ici" } : item)),
    illustrate,
  ];
  const orders = await planPictures(LESSON, soon());
  assert.equal(texts.length, 2);
  assert.match(texts[1].user, /Only 1 new ones are missing/);
  assert.equal(orders.length, PICTURE_COUNT);
});

test("un modèle qui n'en trouve pas 20 : pas de planche, et pas plus de trois demandes", async () => {
  answers.plan = [(request) => illustrate(request).slice(0, 9), () => [], () => [], () => []];
  await assert.rejects(planPictures(LESSON, soon()));
  assert.equal(texts.length, 3);
  resetCloud();
  answers.plan = ["Je ne peux pas répondre.", "{", illustrate];
  assert.equal((await planPictures(LESSON, soon())).length, PICTURE_COUNT);
});

test("leçon courte : plusieurs illustrations par bloc ; trop courte : aucune", async () => {
  const short = LESSON.slice(0, LESSON.indexOf("## 3. ")).trimEnd();
  const orders = await planPictures(short, soon());
  assert.equal(orders.length, PICTURE_COUNT);
  assert.equal(withoutMarkers(placeMarkers(short, orders)), short);
  resetCloud();
  await assert.rejects(planPictures("# Titre\n\nUne seule phrase qui dit tout ce que ce cours contient, et rien de plus.", soon()), /trop courte/);
  assert.equal(texts.length, 0);
});

test("la répartition suit la longueur des chapitres et n'en oublie aucun", () => {
  assert.deepEqual(shareOut([100, 100, 100, 100], 20), [5, 5, 5, 5]);
  assert.deepEqual(shareOut([1_000, 10, 10], 20), [18, 1, 1]);
  assert.equal(shareOut([500, 0, 300, 40, 900], 20).reduce((sum, share) => sum + share, 0), 20);
  const many = shareOut(Array.from({ length: 30 }, (_, i) => i + 1), 20);
  assert.equal(many.filter(Boolean).length, 20);
  assert.equal(many[0], 0);
});

test("un plan relu du stockage n'est accepté que s'il est celui de cette leçon", async () => {
  const orders = await planPictures(LESSON, soon());
  assert.deepEqual(storedPlan(JSON.parse(JSON.stringify({ illustrations: orders })), LESSON), orders);
  assert.equal(storedPlan({ illustrations: orders.slice(1) }, LESSON), null);
  assert.equal(storedPlan({ illustrations: orders }, LESSON.slice(0, 400)), null);
  assert.equal(storedPlan(null, LESSON), null);
});

test("le prompt envoyé à Muse Image est celui de la commande, mot pour mot", () => {
  const descriptions = Array.from({ length: 20 }, (_, i) => `[description_${i + 1}]`);
  const ordered =
    "Generate a single ultra-sharp, professional medical textbook illustration sheet arranged strictly in a symmetrical 4 columns by 5 rows grid (20 equal rectangular cells, edge-to-edge layout). STRICT VISUAL RULES: NO main title, NO header, NO footer, NO captions, NO text labels, NO arrows with words anywhere. Only a tiny subtle number (1 to 20) in the top-left corner of each cell. Uniform pure white background (#FFFFFF) inside all 20 cells, separated by thin, clean light-gray dividing lines. Style: ultra-realistic, publication-grade medical atlas illustration (Frank Netter / Sobotta / photorealistic 3D anatomical rendering quality). Rich realistic textures, accurate tissue shading, glossy wet membranes, authentic radiological/histological/microscopic realism (X-ray, MRI, ultrasound, blood tubes, cells), consistent studio lighting and cohesive medical color palette across all 20 panels. STRICT NEGATIVE RULES: NO flat vector art, NO minimalist icons, NO clip art, NO cartoon, NO doodle, NO children's book style, NO oversimplified diagrams. Pedagogical clarity: each drawing must depict the EXACT medical mechanism, sign, imaging finding, or procedure described—no vague icons, no decorative clutter—so a medical student instantly understands the concept just by looking at the image alongside the text. Scale: maximize every drawing so it cleanly fills 85–90% of its cell. Panels (strictly match the exact course content): 1. [description_1] | 2. [description_2] | ... | 20. [description_20].";
  assert.equal(sheetOrder(descriptions), ordered.replace("...", descriptions.slice(2, 19).map((description, i) => `${i + 3}. ${description}`).join(" | ")));
  assert.throws(() => sheetOrder(descriptions.slice(1)));
});
