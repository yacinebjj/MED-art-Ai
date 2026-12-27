import type { Filiere, MediaPosition } from "@/lib/slides/constants";

/**
 * The deck's TemplateRegistry: one entry per slide template — how many
 * illustrations it shows, where they may sit, when the model should pick it
 * and which content it must write. Each entry has its own Zod schema
 * (lib/slides/schema.ts) and its own pure React component
 * (components/slides/registry.tsx); adding a template means one line in each,
 * and TypeScript refuses a build where one of the three is missing.
 *
 * No Zod and no server import here: safe in client code.
 */

export const TEMPLATE_IDS = [
  // Opening & navigation
  "hero_cover",
  "split_cover",
  "section_divider",
  "learning_objectives",
  // Dominant visuals, anatomy, imaging
  "split_big_visual",
  "annotated_spotlight",
  "visual_zoom_stack",
  "atlas_gallery_4",
  // Comparisons & differentials
  "dual_compare_visual",
  "normal_vs_pathologic",
  "trio_cards_visual",
  "quad_matrix_2x2",
  "differential_table",
  // Mechanisms, pathophysiology, pharmacology
  "timeline_flow",
  "decision_tree",
  "cycle_diagram",
  "mechanism_cascade",
  "pyramid_tiers",
  // Clinical, therapeutic, dental, pharmacy
  "red_flag_alert",
  "protocol_dosage_table",
  "scoring_criteria_grid",
  "clinical_case_vignette",
  "drug_interaction_card",
  "galenic_formulation_flow",
  "dental_arch_step_protocol",
  // Memory & self-assessment
  "key_takeaways_grid",
  "mini_qcm_check",
  "mnemonic_anchor",
] as const;
export type SlideTemplateId = (typeof TEMPLATE_IDS)[number];

export type TemplateGroup = "opening" | "visual" | "comparison" | "mechanism" | "clinical" | "memory";

export interface TemplateInfo {
  group: TemplateGroup;
  /** Illustrations of the sheet it shows: 0 = pure HTML/SVG. */
  visuals: 0 | 1 | 2 | 3 | 4;
  /** Where its illustration may sit; the first one is the default. */
  positions: readonly MediaPosition[];
  /** For the outline: when to pick it. */
  use: string;
  /** For the writer: the exact JSON of its "content". */
  fields: string;
  /**
   * Templates that can carry the same message, with the same number of
   * illustrations, when this one was already used. Only where the meaning
   * survives: a chain is never turned into a cycle nor into a hierarchy.
   */
  kin: readonly SlideTemplateId[];
  /** Only offered to this branch. */
  only?: Filiere;
}

const VISUAL_WITH_CALLOUTS = (max: number) =>
  `{"visuals":[{"asset_index":N,"caption":"8-16 words: what this illustration shows","callouts":[{"landmark":1,"text":"10-20 words that explain THIS landmark"}, … one per visible landmark, 2 to ${max}]}]`;

export const TEMPLATES: Record<SlideTemplateId, TemplateInfo> = {
  hero_cover: {
    group: "opening",
    visuals: 1,
    positions: ["right", "left"],
    use: "the opening slide, once, always first: the most iconic illustration of the course",
    fields: `{"subtitle":"12-22 words: what the course is about","chips":["2 to 4 key notions, 1-4 words each"],"visuals":[{"asset_index":N,"caption":"8-16 words: what this illustration shows","callouts":[]}]}`,
    kin: [],
  },
  split_cover: {
    group: "opening",
    visuals: 1,
    positions: ["left", "right"],
    use: "an overview: the big picture of the subject beside one large illustration",
    fields: `{"subtitle":"12-22 words","points":[{"heading":"1-5 words","text":"10-20 words"} × 2 to 4, all explained by the illustration],"visuals":[{"asset_index":N,"caption":"8-16 words: what this illustration shows","callouts":[]}]}`,
    kin: ["split_big_visual", "visual_zoom_stack", "annotated_spotlight"],
  },
  section_divider: {
    group: "opening",
    visuals: 0,
    positions: ["center"],
    use: "opens a new part of a long course",
    fields: `{"number":"02","subtitle":"10-20 words: what this part covers","items":["2 to 4 notions of this part, 2-8 words each"]}`,
    kin: [],
  },
  learning_objectives: {
    group: "opening",
    visuals: 0,
    positions: ["center"],
    use: "what the student must know at the end, right after the cover",
    fields: `{"items":[{"heading":"2-6 words","text":"8-16 words"} × 4 to 6]}`,
    kin: ["key_takeaways_grid"],
  },
  split_big_visual: {
    group: "visual",
    visuals: 1,
    positions: ["left", "right"],
    use: "one structure or lesion, giant illustration with explanation cards",
    fields: `${VISUAL_WITH_CALLOUTS(5)}}`,
    kin: ["annotated_spotlight", "visual_zoom_stack", "split_cover"],
  },
  annotated_spotlight: {
    group: "visual",
    visuals: 1,
    positions: ["center"],
    use: "one giant central illustration surrounded by callouts: anatomy, a lesion, an instrument",
    fields: `${VISUAL_WITH_CALLOUTS(5)}}`,
    kin: ["split_big_visual", "visual_zoom_stack", "split_cover"],
  },
  visual_zoom_stack: {
    group: "visual",
    visuals: 1,
    positions: ["right", "left"],
    use: "one structure explained level by level, from the whole to the detail",
    fields: `${VISUAL_WITH_CALLOUTS(4)}, ordered from the whole to the finest detail}`,
    kin: ["split_big_visual", "annotated_spotlight", "split_cover"],
  },
  atlas_gallery_4: {
    group: "visual",
    visuals: 4,
    positions: ["top", "bottom"],
    use: "four related structures, stages, lesions or instruments side by side",
    fields: `{"visuals":[{"asset_index":N,"caption":"10-20 words that explain THIS illustration and its landmarks","callouts":[]} × 4]}`,
    kin: [],
  },
  dual_compare_visual: {
    group: "comparison",
    visuals: 2,
    positions: ["top", "bottom"],
    use: "two entities the student confuses, one illustration each",
    fields: `{"visuals":[{"asset_index":N,"caption":"8-16 words","callouts":[{"landmark":1,"text":"8-16 words"} × 2 or 3]} × 2],"verdict":"12-24 words: the one criterion that tells them apart"}`,
    kin: [],
  },
  normal_vs_pathologic: {
    group: "comparison",
    visuals: 2,
    positions: ["top"],
    use: "the normal structure (first asset) facing the diseased one (second asset); only when the sheet holds both",
    fields: `{"visuals":[{"asset_index":N,"caption":"8-16 words","callouts":[{"landmark":1,"text":"8-16 words"} × 2 or 3]} × 2, the NORMAL one first],"verdict":"12-24 words: what the disease changes"}`,
    kin: ["dual_compare_visual"],
  },
  trio_cards_visual: {
    group: "comparison",
    visuals: 3,
    positions: ["top", "bottom"],
    use: "three types, stages, techniques or causes, one illustration each",
    fields: `{"visuals":[{"asset_index":N,"caption":"12-24 words that explain THIS illustration and its landmarks","callouts":[]} × 3]}`,
    kin: [],
  },
  quad_matrix_2x2: {
    group: "comparison",
    visuals: 0,
    positions: ["center"],
    use: "four cases crossed by two criteria of the course",
    fields: `{"axis_x":["left column, 1-4 words","right column, 1-4 words"],"axis_y":["top row, 1-4 words","bottom row, 1-4 words"],"cells":[{"heading":"1-5 words","text":"10-22 words"} × 4, in the order top-left, top-right, bottom-left, bottom-right]}`,
    kin: ["differential_table", "key_takeaways_grid"],
  },
  differential_table: {
    group: "comparison",
    visuals: 0,
    positions: ["center"],
    use: "a differential diagnosis or a comparison on several criteria",
    fields: `{"columns":["criterion","entity 1","entity 2", … 3 to 5 headers of 1-4 words],"rows":[["criterion","cell","cell"] × 3 to 6, cells of 1-12 words, as many cells as columns]}`,
    kin: ["key_takeaways_grid"],
  },
  timeline_flow: {
    group: "mechanism",
    visuals: 0,
    positions: ["center"],
    use: "stages in time: natural history, development, phases, surgical steps",
    fields: `{"steps":[{"label":"the time or stage, 1-4 words","heading":"1-5 words","text":"8-16 words"} × 3 to 6]}`,
    kin: ["mechanism_cascade"],
  },
  decision_tree: {
    group: "mechanism",
    visuals: 0,
    positions: ["center"],
    use: "a diagnostic or therapeutic algorithm given by the course",
    fields: `{"root":"the first question or finding, 4-14 words","branches":[{"condition":"1-6 words","result":"2-9 words","actions":["1 to 3 actions of 3-14 words"]} × 2 or 3]}`,
    kin: ["differential_table"],
  },
  cycle_diagram: {
    group: "mechanism",
    visuals: 0,
    positions: ["center"],
    use: "a loop: a physiological cycle, a vicious circle, a biochemical cycle",
    fields: `{"center":"the cycle's name, 1-5 words","steps":[{"heading":"1-5 words","text":"8-18 words"} × 3 to 6, each one leading to the next, the last one back to the first]}`,
    kin: ["mechanism_cascade", "timeline_flow"],
  },
  mechanism_cascade: {
    group: "mechanism",
    visuals: 0,
    positions: ["center"],
    use: "a chain of causes and consequences: pathophysiology, signalling, coagulation, ADME",
    fields: `{"steps":[{"heading":"1-6 words","text":"8-18 words"} × 3 to 6, each one causing the next],"outcome":"the final consequence, 6-16 words"}`,
    kin: ["timeline_flow"],
  },
  pyramid_tiers: {
    group: "mechanism",
    visuals: 0,
    positions: ["center"],
    use: "a hierarchy: treatment steps, levels of severity, levels of evidence or organisation",
    fields: `{"tiers":[{"heading":"1-6 words","text":"8-18 words"} × 3 to 5, the top of the pyramid first]}`,
    kin: ["timeline_flow", "key_takeaways_grid"],
  },
  red_flag_alert: {
    group: "clinical",
    visuals: 0,
    positions: ["center"],
    use: "the danger signs or absolute contraindications of the course",
    fields: `{"flags":[{"heading":"1-6 words","text":"8-16 words"} × 3 to 6],"action":"what to do at once according to the course, 8-22 words"}`,
    kin: ["key_takeaways_grid"],
  },
  protocol_dosage_table: {
    group: "clinical",
    visuals: 0,
    positions: ["center"],
    use: "drugs or protocols with their doses; only when the course gives the doses",
    fields: `{"columns":["drug","dose","route or rhythm", … 3 to 5 headers of 1-4 words],"rows":[["drug","cell","cell"] × 2 to 6, cells of 1-12 words copied exactly from the course],"caution":"the main precaution of the course, 8-22 words"}`,
    kin: ["differential_table"],
  },
  scoring_criteria_grid: {
    group: "clinical",
    visuals: 0,
    positions: ["center"],
    use: "a score or classification given by the course (CURB-65, Wells, Glasgow, Black, Kennedy, Angle…)",
    fields: `{"score_name":"the score's name","criteria":[{"label":"2-12 words","points":"+1, class I…"} × 3 to 9],"interpretation":[{"range":"0-1, class II…","meaning":"3-12 words"} × 2 to 5]}`,
    kin: ["differential_table"],
  },
  clinical_case_vignette: {
    group: "clinical",
    visuals: 0,
    positions: ["center"],
    use: "a short case that applies the course, with its answer",
    fields: `{"patient":"the case in 30-55 words","clues":["3 to 5 decisive clues, 2-10 words each"],"question":"one question, 6-20 words","answer":"the answer and its reason, from the course, 20-45 words"}`,
    kin: ["mini_qcm_check"],
  },
  drug_interaction_card: {
    group: "clinical",
    visuals: 0,
    positions: ["center"],
    use: "one drug and its interactions, given by the course",
    fields: `{"drug":"the drug","drug_class":"its class, 1-8 words","interactions":[{"with":"1-5 words","effect":"4-14 words","action":"what to do, 3-14 words"} × 2 to 5]}`,
    kin: ["differential_table"],
  },
  galenic_formulation_flow: {
    group: "clinical",
    visuals: 0,
    positions: ["center"],
    use: "the manufacturing steps of a dosage form",
    fields: `{"form":"the dosage form, 1-6 words","steps":[{"heading":"1-5 words","text":"8-18 words"} × 3 to 6]}`,
    kin: ["timeline_flow", "mechanism_cascade"],
    only: "pharmacie",
  },
  dental_arch_step_protocol: {
    group: "clinical",
    visuals: 0,
    positions: ["center"],
    use: "a dental procedure step by step",
    fields: `{"site":"the tooth, arch or surface concerned, 2-10 words","steps":[{"heading":"1-5 words","text":"8-18 words"} × 3 to 6]}`,
    kin: ["timeline_flow", "mechanism_cascade"],
    only: "dentaire",
  },
  key_takeaways_grid: {
    group: "memory",
    visuals: 0,
    positions: ["center"],
    use: "the facts to remember, near the end",
    fields: `{"items":[{"heading":"1-5 words","text":"10-20 words"} × 4 to 6]}`,
    kin: [],
  },
  mini_qcm_check: {
    group: "memory",
    visuals: 0,
    positions: ["center"],
    use: "one exam question with its corrected answer, near the end",
    fields: `{"question":"10-35 words","options":["4 or 5 options of 2-16 words, without A/B/C"],"correct":[the numbers of the right options, from 1],"explanation":"why, from the course, 20-45 words"}`,
    kin: [],
  },
  mnemonic_anchor: {
    group: "memory",
    visuals: 0,
    positions: ["center"],
    use: "a mnemonic whose every letter stands for a notion of the course",
    fields: `{"word":"3 to 8 letters","letters":[{"letter":"A","meaning":"3-14 words"} × one per letter]}`,
    kin: ["key_takeaways_grid"],
  },
};

export function isTemplateId(value: unknown): value is SlideTemplateId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(TEMPLATES, value);
}

/** Never two slides of the same template in a row; past this, a template counts as overused. */
export const MAX_TEMPLATE_USES = 2;
