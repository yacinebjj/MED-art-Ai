import assert from "node:assert/strict";
import { test } from "node:test";
import { ACCENT_PALETTES, ASSET_COUNT, DISCIPLINES, FILIERES, MIN_DISTINCT_RATIO } from "@/lib/slides/constants";
import { courseFigures, keepCourseFigures, unsupportedFigures } from "@/lib/slides/figures";
import { cleanVisualPrompt, clip, isWrittenIn, landmarkSlide, normalizeOutline, normalizeSlide, renderOf, settleDeck, type WriteContext } from "@/lib/slides/normalize";
import { outlinePrompt, sheetPrompt, slidesSystemPrompt, writerPrompt } from "@/lib/slides/prompts";
import { TEMPLATES, TEMPLATE_IDS, type SlideTemplateId } from "@/lib/slides/registry";
import { AssetItemSchema, AssetSheetSchema, SLIDE_SCHEMAS, SlidesDeckSchema, slidesProblems, visualsOf, type Slide } from "@/lib/slides/schema";
import { parseReadings, placePictures, type CellReading } from "@/lib/slides/sheet-check";
import { distinctRatio, planProblems, repairPlan, type SlidePlan } from "@/lib/slides/skeleton";
import { ALL_TEMPLATES, COURSE, PLAN, answerFor, assetsOf, contentFor, outlineAnswer } from "./fixtures";

const ctx = (over: Partial<WriteContext> = {}): WriteContext => ({ assets: assetsOf(), figures: courseFigures(COURSE), removed: { count: 0 }, ...over });
const deckOf = (slides: Slide[], over: Record<string, unknown> = {}) => ({
  version: 1,
  deck_id: "dmjk2l9aa-0123456789ab",
  created_at: "2026-12-26T10:00:00.000Z",
  language: "fr",
  direction: "ltr",
  title: "Cardiomyopathie dilatée",
  subtitle: "Du remodelage au traitement",
  filiere: "medecine",
  stage: "clinique",
  module: "cardiologie",
  accent_palette: DISCIPLINES.cardiologie.palette,
  asset_sheet: { grid: "4x3", items: assetsOf() },
  slides,
  ...over,
});
const written = () => settleDeck(PLAN.map((plan, i) => normalizeSlide(plan, answerFor(plan, i + 1), ctx())!));

// ─── the registry ──────────────────────────────────────────────────────────

test("at least 24 templates, each with its own schema and a content that passes it", () => {
  assert.ok(TEMPLATE_IDS.length >= 24, `${TEMPLATE_IDS.length} templates`);
  for (const template of TEMPLATE_IDS) {
    assert.ok(SLIDE_SCHEMAS[template], template);
    const assets = Array.from({ length: TEMPLATES[template].visuals }, (_, i) => i + 1);
    const slide = normalizeSlide({ template, assets, title: "Titre", focus: "Sujet" }, { title: "Titre", notes: "Explication.", content: contentFor(template, assets) }, ctx());
    assert.ok(slide, `${template} refused`);
    assert.equal(visualsOf(slide).length, TEMPLATES[template].visuals, template);
    for (const kin of TEMPLATES[template].kin) assert.equal(TEMPLATES[kin].visuals, TEMPLATES[template].visuals, `${template} → ${kin}`);
  }
});

test("a schema refuses unknown keys and missing texts", () => {
  const slide = normalizeSlide(PLAN[4], answerFor(PLAN[4], 5), ctx())!;
  const schema = SLIDE_SCHEMAS[slide.template];
  assert.ok(schema.safeParse(slide).success);
  assert.ok(!schema.safeParse({ ...slide, content: { ...slide.content, extra: 1 } }).success);
  assert.ok(!schema.safeParse({ ...slide, title: " " }).success);
});

// ─── the sheet ─────────────────────────────────────────────────────────────

test("the sheet: exactly 12 numbered items, 2 to 5 landmarks each, one line drawing in cell 12", () => {
  const items = assetsOf();
  assert.ok(AssetSheetSchema.safeParse({ grid: "4x3", items }).success);
  const refused = (change: (copy: ReturnType<typeof assetsOf>) => unknown, why: string) => {
    const copy = assetsOf();
    assert.ok(!AssetSheetSchema.safeParse({ grid: "4x3", items: change(copy) ?? copy }).success, why);
  };
  refused((c) => c.slice(0, 11), "11 items");
  refused((c) => [...c, { ...c[0], asset_index: 13 }], "13 items");
  refused((c) => void (c[4].asset_index = 6), "wrong number");
  refused((c) => void (c[2].visible_landmarks = ["un"]), "1 landmark");
  refused((c) => void (c[2].visible_landmarks = ["a", "b", "c", "d", "e", "f"]), "6 landmarks");
  refused((c) => void (c[2].render = "lineart"), "line art outside cell 12");
  refused((c) => void (c[11].render = "painted"), "no line art in cell 12");
  refused((c) => void (c[1].title_anchor = c[0].title_anchor), "same concept twice");
  assert.ok(!AssetItemSchema.safeParse({ ...items[0], visible_landmarks: undefined }).success, "visible_landmarks is required");
  for (let i = 1; i <= ASSET_COUNT; i += 1) assert.equal(renderOf(i, "lineart") === "lineart", i === 12);
});

test("the image order carries every rule of the sheet, once per cell", () => {
  const prompt = sheetPrompt(assetsOf());
  for (const rule of ["4 columns × 3 rows", "#3A4D5E", "#162838", "80% to 88%", "#7FE3F4", "zero letters", "Row 3, Col 4", "five fingers"]) assert.ok(prompt.includes(rule), rule);
  assert.equal((prompt.match(/^Row \d, Col \d \(/gm) ?? []).length, ASSET_COUNT);
  assert.equal((prompt.match(/line drawing, one constant thin/g) ?? []).length, 1);
  assert.equal(cleanVisualPrompt('Heart cut open, labels "VG" and "VD" on it, blue veins, on a white background'), "Heart cut open, blue veins");
  assert.ok(cleanVisualPrompt("Amber glass vial standing upright, blank label, no text").includes("blank label"));
});

// ─── the plan ──────────────────────────────────────────────────────────────

test("any plan becomes a lawful one: cover first, no repetition, 65% distinct, twelve illustrations", () => {
  let seed = 11;
  const random = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
  for (let round = 0; round < 4_000; round += 1) {
    const pool = random() < 0.3 ? TEMPLATE_IDS.slice(0, 1 + Math.floor(random() * 7)) : TEMPLATE_IDS;
    const raw: SlidePlan[] = Array.from({ length: Math.floor(random() * 30) }, () => ({
      template: pool[Math.floor(random() * pool.length)],
      title: "t",
      focus: "f",
      assets: Array.from({ length: Math.floor(random() * 5) }, () => Math.floor(random() * 15)),
    }));
    const filiere = FILIERES[round % 3];
    const plan = repairPlan(raw, filiere);
    assert.deepEqual(planProblems(plan), []);
    assert.ok(plan.every(({ template }) => !TEMPLATES[template].only || TEMPLATES[template].only === filiere));
  }
});

test("a lawful plan is left as the model wrote it", () => {
  assert.deepEqual(repairPlan(PLAN, "medecine"), PLAN);
});

// ─── the deck ──────────────────────────────────────────────────────────────

test("a complete deck passes, and holds every rule between slides", () => {
  const parsed = SlidesDeckSchema.safeParse(deckOf(written()));
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues.slice(0, 3)));
  const { slides } = parsed.data;
  assert.equal(new Set(slides.flatMap((s) => visualsOf(s).map((v) => v.asset_index))).size, ASSET_COUNT);
  assert.ok(distinctRatio(slides) >= MIN_DISTINCT_RATIO);
  slides.forEach((slide, i) => assert.ok(i === 0 || slides[i - 1].template !== slide.template));
});

test("text and picture are bound: a callout only explains a landmark that is drawn", () => {
  const slides = written();
  const at = slides.findIndex((s) => s.template === "annotated_spotlight");
  const change = (callouts: { landmark: number; text: string }[]) => {
    const copy = structuredClone(slides);
    visualsOf(copy[at])[0].callouts = callouts;
    return slidesProblems(copy, assetsOf());
  };
  assert.deepEqual(change([{ landmark: 1, text: "a" }, { landmark: 3, text: "b" }]), []);
  assert.match(change([{ landmark: 1, text: "a" }, { landmark: 4, text: "b" }]).join(), /not drawn/);
  assert.match(change([{ landmark: 2, text: "a" }, { landmark: 2, text: "b" }]).join(), /twice/);
  assert.ok(!SLIDE_SCHEMAS.annotated_spotlight.safeParse({ ...slides[at], content: { visuals: [{ ...visualsOf(slides[at])[0], callouts: [] }] } }).success, "a big visual always explains its landmarks");
});

test("refused: a repeated template, an unused illustration, a wrong index, too few slides, a foreign accent", () => {
  const slides = written();
  const bad = (list: Slide[], over: Record<string, unknown> = {}) => assert.ok(!SlidesDeckSchema.safeParse(deckOf(list, over)).success);
  const twice = structuredClone(slides);
  [twice[2], twice[4]] = [twice[4], twice[2]];
  twice[5] = { ...structuredClone(twice[4]), id: twice[5].id };
  bad(twice);
  const unused = structuredClone(slides);
  visualsOf(unused[3])[0].asset_index = 4;
  assert.match(slidesProblems(unused, assetsOf()).join(), /illustration 3 is never shown/);
  bad(unused);
  const outside = structuredClone(slides);
  visualsOf(outside[3])[0].asset_index = 13;
  bad(outside);
  bad(slides.slice(0, 10));
  bad(slides, { accent_palette: Object.keys(ACCENT_PALETTES).find((id) => id !== DISCIPLINES.cardiologie.palette) });
  bad(slides, { direction: "rtl" });
  bad(slides, { language: "ar" });
});

test("a model's loose answer is brought back to the contract", () => {
  const plan: SlidePlan = { template: "split_big_visual", assets: [3], title: "Titre du plan", focus: "f" };
  const slide = normalizeSlide(plan, { title: "**Cœur** dilaté", content: { visual: { caption: "Le cœur est dilaté", callouts: [{ landmark: "paroi amincie deux", texte: "Elle s'amincit" }, { landmark: 9, text: "inventé" }] } } }, ctx())!;
  assert.equal(slide.title, "Cœur dilaté");
  assert.equal(visualsOf(slide)[0].asset_index, 3);
  assert.deepEqual(visualsOf(slide)[0].callouts, [{ landmark: 2, text: "Elle s'amincit" }, { landmark: 1, text: "" }]);
  const qcm = normalizeSlide(PLAN[13], answerFor(PLAN[13], 14), ctx())!;
  assert.deepEqual((qcm.content as { correct: number[] }).correct, [1, 3]);
  assert.equal((qcm.content as { options: string[] }).options[0], "amincit la paroi");
  assert.equal(normalizeSlide(PLAN[4], { title: "x", content: { steps: [] } }, ctx()), null, "an empty slide is refused");
});

test("an illustrated slide always survives: its illustration, its concept, its landmarks", () => {
  for (const template of ALL_TEMPLATES.filter((id) => TEMPLATES[id].visuals > 0)) {
    const assets = Array.from({ length: TEMPLATES[template].visuals }, (_, i) => i + 1);
    const slide = landmarkSlide({ template, assets, title: "", focus: "Le ventricule se dilate" }, "Sous-titre", ctx());
    assert.ok(slide, template);
    assert.deepEqual(visualsOf(slide).map((v) => v.asset_index), assets);
  }
  assert.equal(landmarkSlide({ template: "timeline_flow", assets: [], title: "", focus: "" }, "", ctx()), null);
});

test("an outline is read, and its plan made lawful", () => {
  const outline = normalizeOutline(outlineAnswer());
  assert.equal(outline.module, "cardiologie");
  assert.deepEqual(outline.plans, PLAN);
  assert.throws(() => normalizeOutline({ ...outlineAnswer(), assets: assetsOf().slice(0, 9) }));
  assert.throws(() => normalizeOutline({ ...outlineAnswer(), slides: [] }));
  assert.equal(normalizeOutline({ ...outlineAnswer(), module: "constructor" }).module, "autre");
});

// ─── figures ───────────────────────────────────────────────────────────────

test("a dose, a threshold or a percentage the course does not contain is removed", () => {
  const figures = courseFigures(COURSE);
  for (const fine of ["Ramipril 2,5 mg puis 10 mg", "FEVG < 40 %", "FEVG ≤ 35%", "1.25 mg de bisoprolol", "1500 mg", "1 500 mg", "٤٠ %", "3 mois", "HbA1c et CD4", "3 signes, stade 2", "NT-proBNP > 450 pg/mL"]) assert.deepEqual(unsupportedFigures(fine, figures), [], fine);
  for (const [invented, value] of [["Ramipril 5 mg", "5"], ["FEVG < 45 %", "45"], ["pendant 6 semaines", "6"], ["mortalité de 12,5 %", "12.5"], ["250 patients", "250"]] as const) assert.deepEqual(unsupportedFigures(invented, figures), [value], invented);
  assert.deepEqual(keepCourseFigures("Débuter à 2,5 mg par jour. Doubler à 7,5 mg après 2 semaines. Surveiller la kaliémie.", figures), { text: "Débuter à 2,5 mg par jour. Surveiller la kaliémie.", removed: 1 });
  const table = normalizeSlide(PLAN[10], { title: "Doses", content: { columns: ["Molécule", "Départ", "Cible"], rows: [["Ramipril", "2,5 mg", "10 mg"], ["Énalapril", "5 mg", "20 mg"], ["Bisoprolol", "1,25 mg", "10 mg"]], caution: "Surveiller." } }, ctx())!;
  assert.deepEqual((table.content as { rows: string[][] }).rows.map((row) => row[0]), ["Ramipril", "Bisoprolol"], "the whole invented row leaves");
});

test("a text is cut at a sentence, never in a word", () => {
  assert.equal(clip("Une phrase assez longue. Une autre phrase.", 30), "Une phrase assez longue.");
  assert.match(clip("mot ".repeat(40).trim(), 50), /^(mot )+mot…$/);
});

// ─── instructions ──────────────────────────────────────────────────────────

test("each language and each template reach the models", () => {
  assert.match(slidesSystemPrompt("ar", "T", "C"), /Modern Standard ARABIC/);
  assert.match(slidesSystemPrompt("en", "T", "C"), /in ENGLISH/);
  const outline = outlinePrompt(16);
  for (const id of TEMPLATE_IDS) assert.ok(outline.includes(`- ${id} [`), id);
  const writer = writerPrompt(PLAN, [3, 4, 5, 6], assetsOf());
  assert.ok(writer.includes("illustration 3 = Cœur dilaté C. Really drawn: 1. paroi amincie un"));
  assert.ok(!writer.includes("illustration 5 ="), "a batch only knows its own illustrations");
});

// ─── the second look at the sheet ──────────────────────────────────────────

const readings = (subjects: number[], writing: number[] = []): CellReading[] => subjects.map((subject, i) => ({ subject, writing: writing.includes(i + 1) }));
const ORDER = Array.from({ length: ASSET_COUNT }, (_, i) => i + 1);

test("swapped cells are put back, a foreign or written cell is dropped", () => {
  assert.deepEqual(placePictures(null), ORDER);
  assert.deepEqual(placePictures(readings(ORDER)), ORDER);
  assert.deepEqual(placePictures(readings([2, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])), [2, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(placePictures(readings([1, 2, 0, 4, 5, 6, 7, 8, 9, 10, 11, 12], [5])), [1, 2, 0, 4, 0, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(placePictures(readings([1, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])), ORDER, "two look-alikes stay in place");
  assert.deepEqual(placePictures(readings(ORDER.map(() => 0))), ORDER, "a reader that recognises nothing is not believed");
  assert.equal(parseReadings({ cells: [{ cell: 1, subject: 1 }] }), null);
  assert.equal(parseReadings({ cells: ORDER.map((cell) => ({ cell, subject: cell, writing: false })) })?.length, ASSET_COUNT);
});

const usedOnce: SlideTemplateId[] = ["hero_cover"];
test("the cover is unique", () => {
  for (const id of usedOnce) assert.equal(written().filter((slide) => slide.template === id).length, 1);
});

test("deck arabe : les termes français entre parenthèses ne le font pas refuser, un texte français oui", () => {
  const arabic = { title: "قصور القلب (Insuffisance cardiaque congestive)", visible_landmarks: ["البطين الأيسر (ventricule gauche dilaté)", "جدار رقيق (paroi amincie)"], visual_prompt: "Anterior view of a dilated human heart, thinned left ventricular wall" };
  assert.ok(isWrittenIn("ar", arabic));
  assert.ok(isWrittenIn("ar", outlineAnswer("ar")));
  assert.ok(PLAN.every((plan, i) => isWrittenIn("ar", answerFor(plan, i + 1, "ar"))));
  assert.ok(!isWrittenIn("ar", outlineAnswer("fr")));
  assert.ok(!isWrittenIn("ar", answerFor(PLAN[0], 1, "fr")));
  assert.ok(isWrittenIn("fr", answerFor(PLAN[0], 1, "fr")) && isWrittenIn("en", answerFor(PLAN[0], 1, "en")));
});
