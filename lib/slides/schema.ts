import { z } from "zod";
import {
  ACCENT_PALETTE_IDS,
  ASSET_COUNT,
  ASSET_RENDERS,
  CURSUS_STAGES,
  DISCIPLINES,
  DISCIPLINE_IDS,
  FILIERES,
  MAX_SLIDES,
  MIN_DISTINCT_RATIO,
  MIN_SLIDES,
  SLIDES_LANGUAGES,
  SURFACE_STYLES,
  directionOf,
  type MediaPosition,
} from "@/lib/slides/constants";
import { TEMPLATES, type SlideTemplateId } from "@/lib/slides/registry";

/**
 * Studio « Slides » — the strict contract of a deck. Nothing is stored nor
 * shown that this file did not accept: twelve illustrations, each with what
 * is really drawn in it (`visible_landmarks`), and slides whose texts are
 * bound to those landmarks by their number — a callout cannot exist without
 * the landmark it explains.
 */

const text = (max: number, min = 1) => z.string().trim().min(min).max(max);

// ─── the sheet ─────────────────────────────────────────────────────────────

const assetIndex = z.number().int().min(1).max(ASSET_COUNT);

export const AssetItemSchema = z
  .object({
    /** 1 to 12, in reading order on the sheet. */
    asset_index: assetIndex,
    /** The exact concept drawn, in the deck's language: always shown beside the illustration. */
    title_anchor: text(90),
    /** What the image model draws (English). */
    visual_prompt: text(900, 20),
    /** What is really visible in the cell, in the deck's language: the only things the slide may point at. */
    visible_landmarks: z.array(text(80)).min(2).max(5),
    render: z.enum(ASSET_RENDERS),
  })
  .strict();
export type AssetItem = z.infer<typeof AssetItemSchema>;

export const AssetSheetSchema = z
  .object({ grid: z.literal("4x3"), items: z.array(AssetItemSchema).length(ASSET_COUNT) })
  .strict()
  .superRefine(({ items }, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (items.some((item, i) => item.asset_index !== i + 1)) issue("asset_index must run from 1 to 12, in order");
    const count = (render: string) => items.filter((item) => item.render === render).length;
    if (items.some((item, i) => (item.render === "lineart") !== (i === ASSET_COUNT - 1))) issue("cell 12, and only cell 12, is a line drawing");
    if (count("glass3d") < 1 || count("glass3d") > 2) issue("1 or 2 translucent 3D cells");
    if (count("studio3d") !== 1) issue("exactly 1 studio product cell");
    if (count("imaging") > 1) issue("at most 1 imaging cell");
    const anchors = new Set(items.map((item) => item.title_anchor.toLowerCase()));
    if (anchors.size !== items.length) issue("twelve different concepts");
    if (items.some((item) => new Set(item.visible_landmarks.map((l) => l.toLowerCase())).size !== item.visible_landmarks.length)) issue("a cell lists the same landmark twice");
  });
export type AssetSheet = z.infer<typeof AssetSheetSchema>;

// ─── what a slide is made of ───────────────────────────────────────────────

const CalloutSchema = z
  .object({
    /** Position (from 1) in the illustration's own `visible_landmarks`. */
    landmark: z.number().int().min(1).max(5),
    /** Explains that landmark. Empty: the landmark's name stands alone. */
    text: text(190, 0),
  })
  .strict();

/** `min` callouts at least: the texts around one or two illustrations always explain what is drawn in them. */
const visual = (min: number, max: number) =>
  z.object({ asset_index: assetIndex, caption: text(240), callouts: z.array(CalloutSchema).min(min).max(max) }).strict();

const point = z.object({ heading: text(80), text: text(230) }).strict();
const points = (min: number, max: number) => z.array(point).min(min).max(max);

const table = (min: number, max: number) => ({
  columns: z.array(text(48)).min(3).max(5),
  rows: z.array(z.array(text(150)).min(3).max(5)).min(min).max(max),
});

const base = {
  id: z.string().regex(/^s\d{2}$/),
  title: text(120),
  /** Small line above the title. */
  kicker: text(60, 0),
  /** The sentence to remember, under the content. */
  takeaway: text(220, 0),
  /** The long explanation, under the slide. */
  notes: text(2400, 1),
  surface_style: z.enum(SURFACE_STYLES),
};

function slide<T extends SlideTemplateId, C extends z.ZodRawShape>(template: T, content: C) {
  const positions = TEMPLATES[template].positions as readonly [MediaPosition, ...MediaPosition[]];
  return z.object({ ...base, template: z.literal(template), media_position: z.enum(positions as [MediaPosition, ...MediaPosition[]]), content: z.object(content).strict() }).strict();
}

/** One strict schema per template. */
export const SLIDE_SCHEMAS = {
  hero_cover: slide("hero_cover", { subtitle: text(240), chips: z.array(text(48)).min(2).max(4), visuals: z.array(visual(0, 0)).length(1) }),
  split_cover: slide("split_cover", { subtitle: text(240), points: points(2, 4), visuals: z.array(visual(0, 0)).length(1) }),
  section_divider: slide("section_divider", { number: text(4), subtitle: text(240), items: z.array(text(110)).min(2).max(4) }),
  learning_objectives: slide("learning_objectives", { items: points(3, 6) }),
  split_big_visual: slide("split_big_visual", { visuals: z.array(visual(2, 5)).length(1) }),
  annotated_spotlight: slide("annotated_spotlight", { visuals: z.array(visual(2, 5)).length(1) }),
  visual_zoom_stack: slide("visual_zoom_stack", { visuals: z.array(visual(2, 4)).length(1) }),
  atlas_gallery_4: slide("atlas_gallery_4", { visuals: z.array(visual(0, 0)).length(4) }),
  dual_compare_visual: slide("dual_compare_visual", { visuals: z.array(visual(2, 3)).length(2), verdict: text(260) }),
  normal_vs_pathologic: slide("normal_vs_pathologic", { visuals: z.array(visual(2, 3)).length(2), verdict: text(260) }),
  trio_cards_visual: slide("trio_cards_visual", { visuals: z.array(visual(0, 0)).length(3) }),
  quad_matrix_2x2: slide("quad_matrix_2x2", { axis_x: z.array(text(48)).length(2), axis_y: z.array(text(48)).length(2), cells: points(4, 4) }),
  differential_table: slide("differential_table", table(2, 6)),
  timeline_flow: slide("timeline_flow", {
    steps: z.array(z.object({ label: text(40), heading: text(80), text: text(200) }).strict()).min(3).max(6),
  }),
  decision_tree: slide("decision_tree", {
    root: text(160),
    branches: z.array(z.object({ condition: text(80), result: text(110), actions: z.array(text(150)).min(1).max(3) }).strict()).min(2).max(3),
  }),
  cycle_diagram: slide("cycle_diagram", { center: text(70), steps: points(3, 6) }),
  mechanism_cascade: slide("mechanism_cascade", { steps: points(3, 6), outcome: text(200) }),
  pyramid_tiers: slide("pyramid_tiers", { tiers: points(3, 5) }),
  red_flag_alert: slide("red_flag_alert", { flags: points(3, 6), action: text(260) }),
  protocol_dosage_table: slide("protocol_dosage_table", { ...table(2, 6), caution: text(260) }),
  scoring_criteria_grid: slide("scoring_criteria_grid", {
    score_name: text(80),
    criteria: z.array(z.object({ label: text(140), points: text(30) }).strict()).min(3).max(9),
    interpretation: z.array(z.object({ range: text(40), meaning: text(150) }).strict()).min(2).max(5),
  }),
  clinical_case_vignette: slide("clinical_case_vignette", {
    patient: text(620),
    clues: z.array(text(120)).min(3).max(5),
    question: text(240),
    answer: text(520),
  }),
  drug_interaction_card: slide("drug_interaction_card", {
    drug: text(70),
    drug_class: text(100),
    interactions: z.array(z.object({ with: text(70), effect: text(170), action: text(170) }).strict()).min(2).max(5),
  }),
  galenic_formulation_flow: slide("galenic_formulation_flow", { form: text(80), steps: points(3, 6) }),
  dental_arch_step_protocol: slide("dental_arch_step_protocol", { site: text(110), steps: points(3, 6) }),
  key_takeaways_grid: slide("key_takeaways_grid", { items: points(4, 6) }),
  mini_qcm_check: slide("mini_qcm_check", {
    question: text(420),
    options: z.array(text(200)).min(4).max(5),
    correct: z.array(z.number().int().min(1).max(5)).min(1).max(4),
    explanation: text(520),
  }),
  mnemonic_anchor: slide("mnemonic_anchor", {
    word: text(14),
    letters: z.array(z.object({ letter: text(3), meaning: text(170) }).strict()).min(3).max(8),
  }),
} as const satisfies Record<SlideTemplateId, z.ZodTypeAny>;

export type SlideOf<T extends SlideTemplateId> = z.infer<(typeof SLIDE_SCHEMAS)[T]>;
export type Slide = { [T in SlideTemplateId]: SlideOf<T> }[SlideTemplateId];
export type SlideVisual = SlideOf<"split_big_visual">["content"]["visuals"][number];

const SlideSchema = z.unknown().transform((value, ctx): Slide => {
  const template = (value as { template?: unknown } | null)?.template;
  const schema = typeof template === "string" && Object.prototype.hasOwnProperty.call(SLIDE_SCHEMAS, template) ? SLIDE_SCHEMAS[template as SlideTemplateId] : null;
  if (!schema) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "unknown slide template" });
    return z.NEVER;
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    parsed.error.issues.forEach((issue) => ctx.addIssue(issue));
    return z.NEVER;
  }
  return parsed.data as Slide;
});

/** The illustrations a slide shows, in order ([] for a pure HTML/SVG slide). */
export function visualsOf(value: Slide): SlideVisual[] {
  return "visuals" in value.content ? (value.content.visuals as SlideVisual[]) : [];
}

// ─── the rules between slides, and between texts and pictures ──────────────

/** Whatever a slide's own schema cannot see. [] when the deck is right. */
export function slidesProblems(slides: readonly Slide[], assets: readonly AssetItem[]): string[] {
  const problems: string[] = [];
  if (slides[0]?.template !== "hero_cover") problems.push("the deck opens with hero_cover");
  slides.forEach((current, i) => {
    if (current.id !== `s${String(i + 1).padStart(2, "0")}`) problems.push(`slide ${i + 1}: wrong id`);
    if (i > 0 && slides[i - 1].template === current.template) problems.push(`slides ${i} and ${i + 1} share the template ${current.template}`);
    const visuals = visualsOf(current);
    if (visuals.length !== TEMPLATES[current.template].visuals) problems.push(`slide ${i + 1}: ${visuals.length} illustration(s) for ${current.template}`);
    if (new Set(visuals.map((v) => v.asset_index)).size !== visuals.length) problems.push(`slide ${i + 1}: the same illustration twice`);
    for (const shown of visuals) {
      const landmarks = assets.find((asset) => asset.asset_index === shown.asset_index)?.visible_landmarks ?? [];
      const seen = new Set<number>();
      for (const callout of shown.callouts) {
        if (callout.landmark > landmarks.length) problems.push(`slide ${i + 1}: landmark ${callout.landmark} is not drawn in illustration ${shown.asset_index}`);
        if (seen.has(callout.landmark)) problems.push(`slide ${i + 1}: landmark ${callout.landmark} explained twice`);
        seen.add(callout.landmark);
      }
    }
    if ((current.template === "differential_table" || current.template === "protocol_dosage_table") && current.content.rows.some((row) => row.length !== current.content.columns.length))
      problems.push(`slide ${i + 1}: a table row does not match its columns`);
    if (current.template === "mini_qcm_check") {
      const { correct, options } = current.content;
      if (new Set(correct).size !== correct.length || correct.some((n) => n > options.length) || correct.length === options.length) problems.push(`slide ${i + 1}: impossible answer key`);
    }
  });
  if (slides.length > 0 && new Set(slides.map((s) => s.template)).size / slides.length < MIN_DISTINCT_RATIO) problems.push("less than 65% of distinct templates");
  const used = new Set(slides.flatMap((s) => visualsOf(s).map((v) => v.asset_index)));
  for (let index = 1; index <= ASSET_COUNT; index += 1) if (!used.has(index)) problems.push(`illustration ${index} is never shown`);
  return problems;
}

export const DECK_ID_RE = /^d[0-9a-z]{8}-[0-9a-f]{12}$/;

export const SlidesDeckSchema = z
  .object({
    version: z.literal(1),
    deck_id: z.string().regex(DECK_ID_RE),
    created_at: z.string().datetime(),
    language: z.enum(SLIDES_LANGUAGES),
    direction: z.enum(["ltr", "rtl"]),
    title: text(120),
    subtitle: text(240),
    filiere: z.enum(FILIERES),
    stage: z.enum(CURSUS_STAGES),
    /** The programme's discipline. */
    module: z.enum(DISCIPLINE_IDS),
    accent_palette: z.enum(ACCENT_PALETTE_IDS),
    asset_sheet: AssetSheetSchema,
    slides: z.array(SlideSchema).min(MIN_SLIDES).max(MAX_SLIDES),
  })
  .strict()
  .superRefine((deck, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (deck.direction !== directionOf(deck.language)) issue("Arabic, and only Arabic, runs right to left");
    if (deck.accent_palette !== DISCIPLINES[deck.module].palette) issue("the accent follows the discipline");
    // A slide refused by its own schema is already an issue: there is nothing to compare it with.
    if (deck.slides.every((slide) => "content" in slide)) slidesProblems(deck.slides, deck.asset_sheet.items).forEach(issue);
  });
export type SlidesDeck = z.infer<typeof SlidesDeckSchema>;
