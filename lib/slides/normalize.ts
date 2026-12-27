import { ASSET_COUNT, CURSUS_STAGES, DISCIPLINES, FILIERES, SURFACE_STYLES, type AssetRender, type DeckLanguage, type DisciplineId, type Filiere } from "@/lib/slides/constants";
import { keepCourseFigures } from "@/lib/slides/figures";
import { TEMPLATES, isTemplateId, type SlideTemplateId } from "@/lib/slides/registry";
import { AssetSheetSchema, SLIDE_SCHEMAS, type AssetItem, type AssetSheet, type Slide } from "@/lib/slides/schema";
import { MIN_DISTINCT_RATIO, MIN_SLIDES } from "@/lib/slides/constants";
import { SINGLE_VISUALS, distinctRatio, repairPlan, separate, type SlidePlan } from "@/lib/slides/skeleton";

/**
 * From a model's answer to the strict contract (lib/slides/schema.ts): key
 * names forgiven, texts cleaned and cut at a sentence, sentences with a
 * figure the course does not contain removed, lists bounded, landmarks
 * matched to the illustration. What still does not fit is refused, and the
 * slide falls back or leaves: nothing is ever made up here.
 */

type Json = Record<string, unknown>;

const asObject = (value: unknown): Json => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {});
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : value && typeof value === "object" ? [value] : []);

/** One clean line: no Markdown mark, no control character, no quote around the whole. */
export function tidy(value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  let text = "";
  for (const char of String(value)) {
    const code = char.codePointAt(0) ?? 32;
    text += code < 32 || code === 127 ? " " : char;
  }
  return text
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*(?:[-•*]\s+|#+\s*)/, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["“«]\s*([^"“”«»]*?)\s*["”»]$/, "$1");
}

/** At most `max` characters, cut after a sentence, else after a clause, else at a word. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  for (const [mark, floor, keep] of [[". ", 0.5, 1], ["; ", 0.55, 0], [", ", 0.65, 0]] as const) {
    const at = cut.lastIndexOf(mark);
    if (at > max * floor) return keep ? cut.slice(0, at + 1) : `${cut.slice(0, at)}…`;
  }
  const word = cut.lastIndexOf(" ");
  return `${(word > max * 0.5 ? cut.slice(0, word) : cut).replace(/[\s,;:]+$/, "")}…`;
}

// ─── step 1: the outline ───────────────────────────────────────────────────

export interface DeckOutline {
  title: string;
  subtitle: string;
  filiere: Filiere;
  stage: (typeof CURSUS_STAGES)[number];
  module: DisciplineId;
  sheet: AssetSheet;
  plans: SlidePlan[];
}

/** The mix of the sheet, held by the code: one line drawing, in cell 12; one studio product, in cell 11; one or two translucent 3D views; at most one imaging view. */
export function renderOf(index: number, asked: unknown): AssetRender {
  if (index === 12) return "lineart";
  if (index === 11) return "studio3d";
  if (index === 9) return "glass3d";
  if (index === 10) return asked === "glass3d" ? "glass3d" : "painted";
  if (index === 8) return asked === "imaging" ? "imaging" : "painted";
  return "painted";
}

const WRITING_RE = /\b(?:label(?:l?ed|l?ing|s)?|captions?|text|letters?|lettering|words?|annotat\w+|numbered|numbers?|digits?|legends?|scale bars?|rulers?|graduat\w+|watermarks?|logos?|titles?)\b/i;
const NO_WRITING_RE = /\b(?:blank|unlabell?ed|without|no|zero|free of)\b/i;
/** Signals and graphs: an image model can only invent them. They belong to the slide's own HTML/SVG. */
const SIGNAL_RE = /\b(?:ECG|EKG|EEG|EMG|electro(?:cardio|encephalo|myo)gra\w+|wave ?forms?|sine waves?|QRS|[PT] waves?|ST[- ](?:segments?|elevations?|depressions?)|rhythm strips?|tracings?|(?:signal|rhythm|pressure) traces?|graphs?|(?:flow ?)?charts?|plots?|monitor screens?)\b/i;
/** The same, as a landmark names them in French or in English: what is not drawn is not pointed at. */
const SIGNAL_LANDMARK_RE = /\b(?:ECG|EKG|EEG|EMG|QRS)\b|\bonde [PQT]\b|\b[PQT] waves?\b|\bsegment ST\b|\bST[- ]segments?\b|\btracé|\btracings?\b|lectro(?:cardio|encéphalo|encephalo|myo)gram/i;
/** The words that turn a plate into an icon or a toy. What they describe stays. */
const CHILDISH: readonly [RegExp, string][] = [
  [/\b(?:ECG|EKG|EEG|EMG)[- ](?=(?:electrodes?|leads?|patches)\b)/gi, "skin "],
  [/\b(?:(?:simplified|styli[sz]ed|schematic|cartoon(?:ish)?|flat|cute) )*(?:icons?|pictograms?|symbols?|stickers?|emojis?|clip[- ]?arts?|cartoons?|infographics?|diagrams?|schemas?|sketch(?:es)?|doodles?)\b/gi, "anatomical illustration"],
  [/\b(?:simplified|simplistic|styli[sz]ed|schematic(?:ally)?|cartoon(?:ish)?|cute|childish|playful|toy[- ]like|iconic|metaphorical|neon|glowing|vibrant|vivid)\b/gi, " "],
  [/\b(?:glossy|shiny)\b/gi, "satin"],
];

/**
 * An order the image model can follow: a plate of a textbook, nothing quoted
 * (it would be drawn as text), no request for writing, for a signal or for
 * another background. When nothing usable is left, the structure behind
 * `concept` is drawn; an order that was empty stays empty, and is refused.
 */
export function cleanVisualPrompt(value: unknown, concept: string): string {
  const asked = tidy(value);
  const text = CHILDISH.reduce((order, [word, instead]) => order.replace(word, instead), asked.replace(/["“”«»][^"“”«»]*["“”«»]/g, " "));
  const clauses = text.match(/[^,;.]+[,;.]?/g) ?? [];
  const kept = clauses.filter((clause) => (!WRITING_RE.test(clause) || NO_WRITING_RE.test(clause)) && !SIGNAL_RE.test(clause) && !/\bbackground\b/i.test(clause));
  const cleaned = clip(kept.join("").replace(/\s+/g, " ").replace(/\s+(?=[,;.])/g, "").replace(/^[\s,;.]+|[\s,;]+$/g, ""), 640);
  return cleaned.length >= 20 || asked.length < 20 ? cleaned : `Realistic anatomical plate of the structure concerned: ${concept}`;
}

function uniqueTexts(values: unknown[], max: number, size: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const text = clip(tidy(value).replace(/^\d+[.)]\s*/, "").replace(/[.;,]+$/, ""), size);
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push(text);
    if (out.length === max) break;
  }
  return out;
}

/** The outline as asked, its plan made lawful (lib/slides/skeleton.ts). Throws when the twelve illustrations are not there. */
export function normalizeOutline(raw: unknown, language: DeckLanguage = "fr"): DeckOutline {
  const data = asObject(raw);
  const byIndex = new Map<number, Json>();
  asArray(data.assets ?? asObject(data.asset_sheet).items).forEach((item, i) => {
    const value = asObject(item);
    const index = Number(value.asset_index ?? value.index ?? i + 1);
    if (Number.isInteger(index) && index >= 1 && index <= ASSET_COUNT && !byIndex.has(index)) byIndex.set(index, value);
  });
  const anchors = new Set<string>();
  const items = Array.from({ length: ASSET_COUNT }, (_, i): AssetItem => {
    const value = byIndex.get(i + 1) ?? {};
    let title = clip(tidy(value.title_anchor ?? value.title), 90);
    const named = uniqueTexts(asArray(value.visible_landmarks ?? value.landmarks), 8, 80);
    const drawn = named.filter((name) => !SIGNAL_LANDMARK_RE.test(name));
    const landmarks = (drawn.length >= 2 ? drawn : named).slice(0, 5);
    // Two cells about the same concept stay told apart by what they show.
    if (anchors.has(title.toLowerCase()) && landmarks[0]) title = clip(`${title}${language === "fr" ? " " : ""}: ${landmarks[0]}`, 90);
    anchors.add(title.toLowerCase());
    return { asset_index: i + 1, title_anchor: title, visual_prompt: cleanVisualPrompt(value.visual_prompt ?? value.prompt, title), visible_landmarks: landmarks, render: renderOf(i + 1, value.render) };
  });
  const sheet = AssetSheetSchema.parse({ grid: "4x3", items });

  const filiere = FILIERES.find((id) => id === data.filiere) ?? "medecine";
  const asked = typeof data.module === "string" ? data.module.trim().toLowerCase() : "";
  const plans = asArray(data.slides).flatMap((item): SlidePlan[] => {
    const value = asObject(item);
    const template = tidy(value.template).toLowerCase().replace(/[\s-]+/g, "_");
    if (!isTemplateId(template)) return [];
    const assets = asArray(value.assets ?? value.asset_indexes).map(Number).filter(Number.isInteger);
    return [{ template, title: clip(tidy(value.title), 120), focus: clip(tidy(value.focus), 260), assets }];
  });
  const title = clip(tidy(data.title), 120);
  if (!title || plans.length < 6) throw new Error(`Plan des slides incomplet : ${plans.length} slides reconnues.`);
  return {
    title,
    subtitle: clip(tidy(data.subtitle), 240) || title,
    filiere,
    stage: CURSUS_STAGES.find((id) => id === data.stage) ?? "clinique",
    module: Object.prototype.hasOwnProperty.call(DISCIPLINES, asked) ? (asked as DisciplineId) : "autre",
    sheet,
    plans: repairPlan(plans, filiere),
  };
}

/** An outline as it is stored: normalizeOutline reads it back unchanged. */
export const storedOutline = ({ sheet, plans, ...deck }: DeckOutline): Json => ({ ...deck, assets: sheet.items, slides: plans });

// ─── step 2: the slides ────────────────────────────────────────────────────

export interface WriteContext {
  assets: readonly AssetItem[];
  /** Every figure of the course (lib/slides/figures.ts). */
  figures: ReadonlySet<string>;
  /** Sentences removed because their figure is not in the course. */
  removed: { count: number };
}

const HEADING_KEYS = ["heading", "title", "titre", "name", "label", "step"] as const;
const TEXT_KEYS = ["text", "description", "detail", "details", "explanation", "texte"] as const;
const pick = (value: Json, keys: readonly string[]) => keys.map((key) => value[key]).find((found) => typeof found === "string" || typeof found === "number");

/** The content of one slide, shaped for its schema. */
function contentOf(plan: SlidePlan, raw: Json, ctx: WriteContext): Json {
  /** A text of the course: its invented figures out, then to size. */
  const t = (value: unknown, max: number): string => {
    const { text, removed } = keepCourseFigures(tidy(value), ctx.figures);
    ctx.removed.count += removed;
    return clip(text, max);
  };
  const texts = (value: unknown, max: number, size: number) =>
    asArray(value)
      .map((item) => t(typeof item === "object" ? pick(asObject(item), [...TEXT_KEYS, ...HEADING_KEYS]) : item, size))
      .filter(Boolean)
      .slice(0, max);
  const points = (value: unknown, max: number) =>
    asArray(value)
      .map((item) => {
        if (typeof item === "string") {
          const [, heading = "", text = ""] = /^([^:]{2,70}):\s*(.+)$/.exec(tidy(item)) ?? [];
          return { heading: t(heading, 80), text: t(text, 230) };
        }
        const record = asObject(item);
        return { heading: t(pick(record, HEADING_KEYS), 80), text: t(pick(record, TEXT_KEYS), 230) };
      })
      .filter((item) => item.heading && item.text)
      .slice(0, max);
  const table = () => {
    const columns = asArray(raw.columns ?? raw.headers).map((cell) => clip(tidy(cell), 48)).filter(Boolean).slice(0, 5);
    const rows = asArray(raw.rows)
      .map((row) => (Array.isArray(row) ? row : Object.values(asObject(row))))
      .map((row) => columns.map((_, i) => ({ asked: tidy(row[i]), kept: t(row[i], 150) })))
      // A row whose figure is not the course's leaves whole: half a dose line is worse than none.
      .filter((row) => row.length > 0 && row.every((cell) => cell.kept || !cell.asked) && row[0].kept && row.filter((cell) => cell.kept).length >= 2)
      .map((row) => row.map((cell) => cell.kept || "—"))
      .slice(0, 6);
    return { columns, rows };
  };

  const shown = asArray(raw.visuals ?? raw.visual).map(asObject);
  /** The plan says which illustrations; the model only writes about them. */
  const visuals = (min: number, max: number) =>
    plan.assets.map((index, position) => {
      const asset = ctx.assets[index - 1];
      const value = shown.find((item) => Number(item.asset_index) === index) ?? (shown[position] && !plan.assets.includes(Number(shown[position].asset_index)) ? shown[position] : {});
      const callouts: { landmark: number; text: string }[] = [];
      if (max > 0) {
        for (const item of asArray(value.callouts).map(asObject)) {
          const named = asset.visible_landmarks.findIndex((name) => name.toLowerCase() === tidy(item.landmark ?? item.label).toLowerCase()) + 1;
          const landmark = named || Number(item.landmark);
          if (!Number.isInteger(landmark) || landmark < 1 || landmark > asset.visible_landmarks.length || callouts.some((c) => c.landmark === landmark)) continue;
          callouts.push({ landmark, text: t(pick(item, TEXT_KEYS), 190) });
        }
        for (let landmark = 1; landmark <= asset.visible_landmarks.length && callouts.length < min; landmark += 1)
          if (!callouts.some((c) => c.landmark === landmark)) callouts.push({ landmark, text: "" });
      }
      return { asset_index: index, caption: t(value.caption, 240) || asset.title_anchor, callouts: callouts.slice(0, max) };
    });

  switch (plan.template) {
    case "hero_cover":
      return { subtitle: t(raw.subtitle, 240), chips: texts(raw.chips, 4, 48), visuals: visuals(0, 0) };
    case "split_cover":
      return { subtitle: t(raw.subtitle, 240), points: points(raw.points, 4), visuals: visuals(0, 0) };
    case "section_divider":
      return { number: tidy(raw.number).replace(/\D/g, "").slice(0, 2).padStart(2, "0"), subtitle: t(raw.subtitle, 240), items: texts(raw.items, 4, 110) };
    case "learning_objectives":
    case "key_takeaways_grid":
      return { items: points(raw.items ?? raw.points, 6) };
    case "split_big_visual":
    case "annotated_spotlight":
      return { visuals: visuals(2, 5) };
    case "visual_zoom_stack":
      return { visuals: visuals(2, 4) };
    case "atlas_gallery_4":
    case "trio_cards_visual":
      return { visuals: visuals(0, 0) };
    case "dual_compare_visual":
    case "normal_vs_pathologic":
      return { visuals: visuals(2, 3), verdict: t(raw.verdict, 260) };
    case "quad_matrix_2x2":
      return { axis_x: texts(raw.axis_x, 2, 48), axis_y: texts(raw.axis_y, 2, 48), cells: points(raw.cells, 4) };
    case "differential_table":
      return table();
    case "protocol_dosage_table":
      return { ...table(), caution: t(raw.caution, 260) };
    case "timeline_flow":
      return {
        steps: asArray(raw.steps)
          .map(asObject)
          .map((step, i) => ({ label: t(step.label ?? step.time, 40) || String(i + 1), heading: t(pick(step, ["heading", "title", "titre", "name"]), 80), text: t(pick(step, TEXT_KEYS), 200) }))
          .filter((step) => step.heading && step.text)
          .slice(0, 6),
      };
    case "decision_tree":
      return {
        root: t(raw.root ?? raw.question, 160),
        branches: asArray(raw.branches)
          .map(asObject)
          .map((branch) => ({ condition: t(branch.condition ?? branch.answer, 80), result: t(branch.result ?? branch.heading, 110), actions: texts(branch.actions ?? branch.action, 3, 150) }))
          .filter((branch) => branch.condition && branch.result && branch.actions.length > 0)
          .slice(0, 3),
      };
    case "cycle_diagram":
      return { center: t(raw.center, 70), steps: points(raw.steps, 6) };
    case "mechanism_cascade":
      return { steps: points(raw.steps, 6), outcome: t(raw.outcome, 200) };
    case "pyramid_tiers":
      return { tiers: points(raw.tiers, 5) };
    case "red_flag_alert":
      return { flags: points(raw.flags, 6), action: t(raw.action, 260) };
    case "scoring_criteria_grid":
      return {
        score_name: t(raw.score_name ?? raw.name, 80),
        criteria: asArray(raw.criteria)
          .map(asObject)
          .map((item) => ({ label: t(item.label ?? item.criterion, 140), points: t(item.points ?? item.score, 30) }))
          .filter((item) => item.label && item.points)
          .slice(0, 9),
        interpretation: asArray(raw.interpretation)
          .map(asObject)
          .map((item) => ({ range: t(item.range ?? item.score, 40), meaning: t(item.meaning ?? item.text, 150) }))
          .filter((item) => item.range && item.meaning)
          .slice(0, 5),
      };
    // The patient of a case, and the wrong answers of a question, are invented by nature: only the correction answers to the course.
    case "clinical_case_vignette":
      return {
        patient: clip(tidy(raw.patient), 620),
        clues: asArray(raw.clues).map((clue) => clip(tidy(clue), 120)).filter(Boolean).slice(0, 5),
        question: clip(tidy(raw.question), 240),
        answer: t(raw.answer, 520),
      };
    case "mini_qcm_check": {
      const options = asArray(raw.options).map((option) => clip(tidy(typeof option === "object" ? pick(asObject(option), [...TEXT_KEYS, ...HEADING_KEYS]) : option).replace(/^[A-Ea-e][.)]\s+/, ""), 200)).filter(Boolean).slice(0, 5);
      const correct = asArray(typeof raw.correct === "number" || typeof raw.correct === "string" ? [raw.correct] : raw.correct)
        .map((answer) => (typeof answer === "string" && /^[A-Ea-e]$/.test(answer.trim()) ? answer.trim().toUpperCase().charCodeAt(0) - 64 : Number(answer)))
        .filter((answer, i, list) => Number.isInteger(answer) && answer >= 1 && answer <= options.length && list.indexOf(answer) === i);
      return { question: clip(tidy(raw.question), 420), options, correct, explanation: t(raw.explanation, 520) };
    }
    case "drug_interaction_card":
      return {
        drug: t(raw.drug, 70),
        drug_class: t(raw.drug_class ?? raw.class, 100),
        interactions: asArray(raw.interactions)
          .map(asObject)
          .map((item) => ({ with: t(item.with ?? item.drug, 70), effect: t(item.effect, 170), action: t(item.action, 170) }))
          .filter((item) => item.with && item.effect && item.action)
          .slice(0, 5),
      };
    case "galenic_formulation_flow":
      return { form: t(raw.form, 80), steps: points(raw.steps, 6) };
    case "dental_arch_step_protocol":
      return { site: t(raw.site, 110), steps: points(raw.steps, 6) };
    case "mnemonic_anchor":
      return {
        word: tidy(raw.word).slice(0, 14),
        letters: asArray(raw.letters)
          .map(asObject)
          .map((item) => ({ letter: tidy(item.letter).slice(0, 3), meaning: t(item.meaning ?? item.text, 170) }))
          .filter((item) => item.letter && item.meaning)
          .slice(0, 8),
      };
  }
}

export type DraftSlide = Omit<Slide, "id" | "media_position" | "surface_style">;

/** One written slide, or null when it does not hold its template's contract. */
export function normalizeSlide(plan: SlidePlan, raw: unknown, ctx: WriteContext): Slide | null {
  const data = asObject(raw);
  const guard = (value: unknown, max: number) => {
    const { text, removed } = keepCourseFigures(tidy(value), ctx.figures);
    ctx.removed.count += removed;
    return clip(text, max);
  };
  const anchor = plan.assets.length > 0 ? plan.assets.map((index) => ctx.assets[index - 1].title_anchor).join(" / ") : "";
  const title = guard(data.title, 120) || guard(plan.title, 120) || clip(anchor, 120);
  const notes = guard(data.notes, 2400) || guard(plan.focus, 2400) || title;
  const parsed = SLIDE_SCHEMAS[plan.template].safeParse({
    id: "s00",
    template: plan.template,
    title,
    kicker: clip(tidy(data.kicker), 60),
    takeaway: guard(data.takeaway, 220),
    notes,
    media_position: TEMPLATES[plan.template].positions[0],
    surface_style: SURFACE_STYLES[0],
    content: contentOf(plan, asObject(data.content), ctx),
  });
  return parsed.success ? (parsed.data as Slide) : null;
}

/**
 * An illustrated slide the model could not write: its illustration, the
 * concept and the landmarks it shows, and the sentence of the plan. Nothing
 * else is known for sure, so nothing else is said. Null for a text slide.
 */
export function landmarkSlide(plan: SlidePlan, subtitle: string, ctx: WriteContext): Slide | null {
  if (plan.assets.length === 0) return null;
  const anchors = plan.assets.map((index) => ctx.assets[index - 1].title_anchor);
  if (plan.template === "hero_cover") {
    const chips = [...anchors, ...ctx.assets.map((asset) => asset.title_anchor)].filter((title, i, all) => title.length <= 48 && all.indexOf(title) === i);
    return normalizeSlide(plan, { content: { subtitle, chips: chips.slice(0, 3) } }, ctx);
  }
  if (plan.template === "split_cover") return normalizeSlide({ ...plan, template: "split_big_visual" }, {}, ctx);
  return normalizeSlide(plan, { content: { verdict: plan.focus || anchors.join(" / ") } }, ctx);
}

/**
 * Last look at the whole deck: slides may have left since the plan was made.
 * Neighbours are told apart again, the variety is measured again, then each
 * slide gets its number, its side and its card style. Throws when the deck
 * can no longer hold its rules.
 */
export function settleDeck(written: readonly Slide[]): Slide[] {
  const slides = [...written];
  const count = (template: SlideTemplateId) => slides.filter((slide) => slide.template === template).length;
  const single = (slide: Slide) => (SINGLE_VISUALS as readonly string[]).includes(slide.template);
  // The three single-illustration layouts share one content: a repeated one takes the layout the deck uses least.
  slides.forEach((slide, i) => {
    if (!single(slide) || count(slide.template) < 2) return;
    const callouts = (slide.content as { visuals: { callouts: unknown[] }[] }).visuals[0].callouts.length;
    const free = SINGLE_VISUALS.filter((id) => id !== "visual_zoom_stack" || callouts <= 4)
      .filter((id) => id !== slides[i - 1]?.template && id !== slides[i + 1]?.template)
      .sort((a, b) => count(a) - count(b))[0];
    if (free && count(free) + 1 < count(slide.template)) slides[i] = { ...slide, template: free } as Slide;
  });
  const dropText = () => {
    for (let i = slides.length - 1; i > 0; i -= 1) {
      if (TEMPLATES[slides[i].template].visuals === 0 && count(slides[i].template) > 1) {
        slides.splice(i, 1);
        return true;
      }
    }
    return false;
  };
  while (distinctRatio(slides) < MIN_DISTINCT_RATIO && slides.length > MIN_SLIDES) if (!dropText()) break;
  separate(slides);

  const sides = new Map<SlideTemplateId, number>();
  let previousSide = "";
  return slides.map((slide, i) => {
    const { positions } = TEMPLATES[slide.template];
    const seen = sides.get(slide.template) ?? 0;
    sides.set(slide.template, seen + 1);
    let position = positions[seen % positions.length];
    if (position === previousSide && positions.length > 1) position = positions.find((side) => side !== previousSide) ?? position;
    if (positions.length > 1) previousSide = position;
    return { ...slide, id: `s${String(i + 1).padStart(2, "0")}`, media_position: position, surface_style: SURFACE_STYLES[i % SURFACE_STYLES.length] } as Slide;
  });
}
