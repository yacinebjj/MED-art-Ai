import { ASSET_COUNT, type SlidesLanguage } from "@/lib/slides/constants";
import { TEMPLATES, type SlideTemplateId } from "@/lib/slides/registry";
import { renderOf } from "@/lib/slides/normalize";
import type { AssetItem } from "@/lib/slides/schema";
import type { SlidePlan } from "@/lib/slides/skeleton";

/** What a model would answer: the plan and the slides of a small deck about a dilated heart. */

export const COURSE = `La cardiomyopathie dilatée associe une dilatation du ventricule gauche et une fraction d'éjection inférieure à 40 %.
Le traitement repose sur le ramipril, 2,5 mg par jour puis 10 mg par jour, et le bisoprolol 1,25 mg.
Le NT-proBNP est supérieur à 450 pg/mL avant 50 ans. La FEVG normale est de 60 à 70 %. On surveille la kaliémie à 1 500 mg de sodium près.
Après trois mois de traitement, un défibrillateur se discute si la FEVG reste inférieure ou égale à 35 %.`;

const WORDS: Record<SlidesLanguage, { concept: string; landmark: string; text: string }> = {
  fr: { concept: "Cœur dilaté", landmark: "paroi amincie", text: "Le ventricule gauche se dilate et sa paroi s'amincit" },
  en: { concept: "Dilated heart", landmark: "thinned wall", text: "The left ventricle dilates and its wall gets thinner" },
  ar: { concept: "قلب متوسع", landmark: "جدار رقيق", text: "يتوسع البطين الأيسر ويصبح جداره رقيقا (ventricule gauche)" },
};

export const assetsOf = (language: SlidesLanguage = "fr"): AssetItem[] =>
  Array.from({ length: ASSET_COUNT }, (_, i) => ({
    asset_index: i + 1,
    title_anchor: `${WORDS[language].concept} ${"ABCDEFGHIJKL"[i]}`,
    visual_prompt: "Anterior view of a dilated human heart, thinned left ventricular wall, enlarged cavities, muted clinical colours",
    visible_landmarks: (language === "en" ? ["one", "two", "three"] : ["un", "deux", "trois"]).map((n) => `${WORDS[language].landmark} ${n}`),
    render: renderOf(i + 1, i === 9 ? "glass3d" : "painted"),
  }));

export const PLAN: SlidePlan[] = (
  [
    ["hero_cover", [1]],
    ["learning_objectives", []],
    ["normal_vs_pathologic", [1, 2]],
    ["annotated_spotlight", [3]],
    ["mechanism_cascade", []],
    ["split_big_visual", [4]],
    ["trio_cards_visual", [5, 6, 7]],
    ["differential_table", []],
    ["visual_zoom_stack", [8]],
    ["atlas_gallery_4", [9, 10, 11, 12]],
    ["protocol_dosage_table", []],
    ["red_flag_alert", []],
    ["key_takeaways_grid", []],
    ["mini_qcm_check", []],
  ] as [SlideTemplateId, number[]][]
).map(([template, assets]) => ({ template, assets, title: `Message ${template.replace(/_/g, " ")}`, focus: "Ce que la slide enseigne, tiré du cours" }));

/** What the French contents below say, in English. */
const ENGLISH: Record<string, string> = {
  Cardiologie: "Cardiology", Remodelage: "Remodelling", Traitement: "Treatment", Critère: "Criterion", Dilatée: "Dilated", Hypertrophique: "Hypertrophic",
  Paroi: "Wall", Amincie: "Thinned", Épaissie: "Thickened", Cavité: "Cavity", Réduite: "Reduced", "< 40 %": "< 40%", Conservée: "Preserved",
  Molécule: "Drug", "Dose de départ": "Starting dose", "Dose cible": "Target dose", "2,5 mg": "2.5 mg", "1,25 mg": "1.25 mg", "Surveiller la kaliémie.": "Monitor serum potassium.",
  Sec: "Dry", Humide: "Wet", Chaud: "Warm", Froid: "Cold", "FEVG abaissée ?": "Reduced LVEF?", Oui: "Yes", Non: "No", Traiter: "Treat", Surveiller: "Monitor",
  "Introduire le ramipril": "Start ramipril", "Revoir le patient": "Review the patient", Âge: "Age", Dyspnée: "Dyspnoea", Œdème: "Oedema", Œdèmes: "Oedema", Galop: "Gallop",
  Faible: "Low", Élevé: "High", FEVG: "LVEF", "Homme de 54 ans, dyspnée d'effort depuis 3 semaines.": "A 54-year-old man, breathless on exertion for 3 weeks.", "Quel diagnostic ?": "Which diagnosis?",
  IEC: "ACE inhibitor", Potassium: "Potassium", Hyperkaliémie: "Hyperkalaemia", AINS: "NSAIDs", "Insuffisance rénale": "Kidney failure", Éviter: "Avoid", Comprimé: "Tablet",
  "Molaire mandibulaire": "Mandibular molar", "La cardiomyopathie dilatée :": "Dilated cardiomyopathy:", "A. amincit la paroi": "A. thins the wall", "B. épaissit la paroi": "B. thickens the wall",
  "C. abaisse la FEVG": "C. lowers the LVEF", "D. réduit la cavité": "D. shrinks the cavity", CMD: "DCM", Muscle: "Muscle", Dilatation: "Dilatation",
};
const inEnglish = <T>(value: T): T =>
  (typeof value === "string"
    ? (ENGLISH[value] ?? value.replace(/^Étape /, "Step ").replace(/ encore$/, " again"))
    : Array.isArray(value)
      ? value.map(inEnglish)
      : value && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, inEnglish(item)]))
        : value) as T;

/** The `content` a model writes for a template, complete. */
export const contentFor = (template: SlideTemplateId, assets: number[], language: SlidesLanguage = "fr"): Record<string, unknown> => {
  const content = frenchContent(template, assets, language);
  return language === "en" ? inEnglish(content) : content;
};

function frenchContent(template: SlideTemplateId, assets: number[], language: SlidesLanguage): Record<string, unknown> {
  const { text } = WORDS[language];
  const points = (n: number) => Array.from({ length: n }, (_, i) => ({ heading: `${WORDS[language].concept} ${"ABCDEF"[i]}`, text: `${text}.` }));
  const visuals = (callouts: number) => assets.map((asset_index) => ({ asset_index, caption: `${text}.`, callouts: Array.from({ length: callouts }, (_, i) => ({ landmark: i + 1, text: `${text}.` })) }));
  switch (template) {
    case "hero_cover":
      return { subtitle: text, chips: ["FEVG", "Remodelage", "Traitement"], visuals: visuals(0) };
    case "split_cover":
      return { subtitle: text, points: points(3), visuals: visuals(0) };
    case "section_divider":
      return { number: "02", subtitle: text, items: [text, `${text} encore`] };
    case "learning_objectives":
      return { items: points(4) };
    case "split_big_visual":
    case "annotated_spotlight":
    case "visual_zoom_stack":
      return { visuals: visuals(3) };
    case "atlas_gallery_4":
    case "trio_cards_visual":
      return { visuals: visuals(0) };
    case "dual_compare_visual":
    case "normal_vs_pathologic":
      return { visuals: visuals(2), verdict: `${text}.` };
    case "quad_matrix_2x2":
      return { axis_x: ["Sec", "Humide"], axis_y: ["Chaud", "Froid"], cells: points(4) };
    case "differential_table":
      return { columns: ["Critère", "Dilatée", "Hypertrophique"], rows: [["Paroi", "Amincie", "Épaissie"], ["Cavité", "Dilatée", "Réduite"], ["FEVG", "< 40 %", "Conservée"]] };
    case "protocol_dosage_table":
      return { columns: ["Molécule", "Dose de départ", "Dose cible"], rows: [["Ramipril", "2,5 mg", "10 mg"], ["Bisoprolol", "1,25 mg", "—"]], caution: "Surveiller la kaliémie." };
    case "timeline_flow":
      return { steps: points(4).map((p, i) => ({ label: `Étape ${i + 1}`, ...p })) };
    case "decision_tree":
      return { root: "FEVG abaissée ?", branches: [{ condition: "Oui", result: "Traiter", actions: ["Introduire le ramipril"] }, { condition: "Non", result: "Surveiller", actions: ["Revoir le patient"] }] };
    case "cycle_diagram":
      return { center: "Remodelage", steps: points(4) };
    case "mechanism_cascade":
      return { steps: points(4), outcome: text };
    case "pyramid_tiers":
      return { tiers: points(4) };
    case "red_flag_alert":
      return { flags: points(4), action: text };
    case "scoring_criteria_grid":
      return { score_name: "Score", criteria: [["Âge", "1"], ["Dyspnée", "2"], ["Œdème", "1"]].map(([label, value]) => ({ label, points: value })), interpretation: [{ range: "0-1", meaning: "Faible" }, { range: "2-4", meaning: "Élevé" }] };
    case "clinical_case_vignette":
      return { patient: "Homme de 54 ans, dyspnée d'effort depuis 3 semaines.", clues: ["Dyspnée", "Œdèmes", "Galop"], question: "Quel diagnostic ?", answer: `${text}.` };
    case "drug_interaction_card":
      return { drug: "Ramipril", drug_class: "IEC", interactions: [{ with: "Potassium", effect: "Hyperkaliémie", action: "Surveiller" }, { with: "AINS", effect: "Insuffisance rénale", action: "Éviter" }] };
    case "galenic_formulation_flow":
      return { form: "Comprimé", steps: points(4) };
    case "dental_arch_step_protocol":
      return { site: "Molaire mandibulaire", steps: points(4) };
    case "key_takeaways_grid":
      return { items: points(5) };
    case "mini_qcm_check":
      return { question: "La cardiomyopathie dilatée :", options: ["A. amincit la paroi", "B. épaissit la paroi", "C. abaisse la FEVG", "D. réduit la cavité"], correct: ["A", "C"], explanation: `${text}.` };
    case "mnemonic_anchor":
      return { word: "CMD", letters: [{ letter: "C", meaning: "Cavité" }, { letter: "M", meaning: "Muscle" }, { letter: "D", meaning: "Dilatation" }] };
  }
}

export const answerFor = (plan: SlidePlan, n: number, language: SlidesLanguage = "fr"): Record<string, unknown> => ({
  n,
  title: `${WORDS[language].text}`,
  kicker: language === "en" ? "Cardiology" : "Cardiologie",
  takeaway: `${WORDS[language].text}.`,
  notes: `${WORDS[language].text}. `.repeat(4),
  content: contentFor(plan.template, plan.assets, language),
});

export const outlineAnswer = (language: SlidesLanguage = "fr", plans: SlidePlan[] = PLAN): Record<string, unknown> => ({
  title: WORDS[language].concept,
  subtitle: WORDS[language].text,
  filiere: "medecine",
  stage: "clinique",
  module: "cardiologie",
  assets: assetsOf(language),
  slides: language === "fr" ? plans : plans.map((plan) => ({ ...plan, title: WORDS[language].text, focus: WORDS[language].text })),
});

export const ALL_TEMPLATES = Object.keys(TEMPLATES) as SlideTemplateId[];
