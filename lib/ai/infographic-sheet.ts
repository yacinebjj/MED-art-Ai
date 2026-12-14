import { callOpenRouter, CHAT_MODEL, generateOpenRouterImageViaImagesApi, IMAGE_MODEL, PRIMARY_FREE_OMNI, type ChatMessageInput, type OpenRouterResponseFormat } from "@/lib/ai/openrouter";
import { FREE_OMNI_MAX_TOKENS } from "@/lib/ai/omni-routing";
import { runThroughLedger } from "@/lib/ai/generation-ledger";
import { normalizeText, sha256 } from "@/lib/content-similarity";
import { buildLanguageDirective, type ContentLanguage } from "@/lib/ai/language-directive";
import { reserveFreeTierCapacity } from "@/lib/platform-spend-guard";
import { FICHE_SYNTHESE_VERSION } from "@/lib/infographic-fiche-key";

/**
 * STUDIO "INFOGRAPHIE / FICHE DE SYNTHÈSE" — product order 2026-11-09.
 *
 * Two steps, each its own route:
 *  1. app/api/studio/infographic/prompt — a TEXT model reads the course and
 *     extracts its plan from the course ALONE: one title, one core topic
 *     (with the drawings it calls for) and 4 to 12 sections that cover the
 *     whole course, in its own order. The code — never the model — pours
 *     them into the strict image prompt (buildFicheSynthesePrompt).
 *     Free PRIMARY_FREE_OMNI first — hedged since 2026-11-18: when it has no
 *     plan after OMNI_HEDGE_AFTER_MS (or fails sooner), the ultra-cheap
 *     fallbacks (qwen3.7-flash in JSON mode, then Llama 3.1 8B held to a
 *     strict JSON schema — a small fraction of a cent per course) run
 *     alongside it and the first valid plan wins; if every model fails, a
 *     plan built from the course's own headings. The step cannot fail.
 *  2. app/api/studio/infographic — that prompt goes to Meta's Muse Image
 *     (FICHE_IMAGE_MODEL) for a large vertical poster (FICHE_ASPECT_RATIO);
 *     the image is stored and shown in the Studio.
 * v2 (2026-12-06, students' reports: notions missing from the sheet, notions
 * that are not in the course): the plan is read from the course's own text
 * (ficheCourseText), all of it (ficheExcerpt), one section per part of the
 * course instead of six fixed boxes, and the image prompt renders that text
 * and nothing else.
 * v3 (2026-12-08, "still far too poor in information"): up to 12 sections
 * of 6 to 14 points each (every item of every list), a reference plan as
 * dense as the plans asked for, the stronger model first among the
 * fallbacks, and an image prompt where text comes first: every point in
 * full, in a tight bento grid, the drawings kept small.
 * The plan is kept in the generation ledger, so step 2 reuses step 1's plan
 * for 0 tokens. The image route never takes a prompt from the browser.
 */

/** Sections of the poster, one numbered box each: as many as the course has parts (a plan built from the course's headings may have fewer). */
export const FICHE_TOPIC_MIN = 4;
export const FICHE_TOPIC_MAX = 12;

/**
 * The poster's shape, sent as the Images API's `aspect_ratio`: vertical 3:4
 * (product order 2026-12-14: the textbook-poster format, wide enough for a
 * central illustration framed by two columns of cards). Muse Image listed 2:3
 * and 9:16 among its values (checked live 2026-12-06; no resolution setting):
 * a quick refusal of 3:4 falls back to the proven 2:3 (generateFicheImage).
 */
export const FICHE_ASPECT_RATIO = "3:4";
const FICHE_ASPECT_FALLBACK = "2:3";

/**
 * The sheet's image model — Meta's Muse Image, by product order (2026-11-09),
 * with no other model behind it. Checked live 2026-11-09: id
 * "meta/muse-image" (canonical meta/muse-image-1.0-eval-20260824), text +
 * image in, image out, provider Meta, billed per image token. Its one
 * endpoint is OpenRouter's dedicated Images API (POST /api/v1/images), so it
 * goes through generateOpenRouterImageViaImagesApi, not chat completions. It
 * reasons before it renders, hence the long time budget below. It is
 * IMAGE_MODEL (lib/ai/openrouter.ts), the only image model the app can call.
 */
export const FICHE_IMAGE_MODEL = IMAGE_MODEL;

/** The ultra-cheap extraction fallback ($0.02 / $0.04 per million tokens), held to a strict JSON schema. */
export const FICHE_OUTLINE_CHEAP_MODEL = "meta-llama/llama-3.1-8b-instruct";

/** Course text given to the extraction: a whole course of about 25 pages; a longer one is spread over this size (ficheExcerpt), never cut at its end. */
export const MAX_SOURCE_CHARS_FOR_FICHE = 60_000;

const OMNI_OUTLINE_TIMEOUT_MS = 45_000;
const CHEAP_OUTLINE_TIMEOUT_MS = 60_000;
/**
 * The free Omni model gets this long on its own (2026-11-18): past it, the
 * cheap fallbacks start IN PARALLEL and the first valid plan wins — so a slow
 * free model can no longer hold the student on the plan for up to 45 s before
 * the image is even started. Omni keeps running and still wins when it
 * answers first.
 */
export const OMNI_HEDGE_AFTER_MS = 9_000;
/** Floor of the image call's time budget (it otherwise gets all the time the route has left). */
const MIN_IMAGE_TIMEOUT_MS = 30_000;
/**
 * A plan built from the course's headings (every model failed) is kept this
 * long — enough for the image step that follows to reuse it instead of
 * re-running the failed models — then retried with the models.
 */
const HEADINGS_PLAN_REUSE_MS = 15 * 60_000;

export interface FicheTopic {
  /** The box's heading, in French. */
  heading: string;
  /** Its key points, in French, separated by " ; " (a mechanism as "A → B → C"). */
  details: string;
}

export interface FicheOutline {
  /** The sheet's title, in French. */
  title: string;
  /** The core medical topic, in English (it sits in the English image prompt). */
  coreTopic: string;
  /** Specific anatomical / medical drawings for that topic, in English. */
  illustrations: string[];
  /** FICHE_TOPIC_MIN to FICHE_TOPIC_MAX sections, in the course's order (a plan built from the course's headings may have fewer). */
  topics: FicheTopic[];
  /** 4 to 6 metaphors, cutaways and processes merged INTO the one central illustration: what to draw (English) and its 2-5 word label. Absent on older plans. */
  scene?: { visual: string; label: string }[];
  /** At most 6 side cards: a 1-4 word heading and 2 to 4 micro-labels of 3 to 6 words. Absent on older plans. */
  cards?: { heading: string; labels: string[] }[];
  /** 1 or 2 real clinical memory acronyms, expanded. */
  memo?: string;
  /** The exam equation: terrain + key signs = DIAGNOSIS (urgency or first-line action). */
  rule?: string;
}

/** Who produced the plan: the free Omni model, a cheap fallback, or the course's own headings (no model). */
export type FicheOutlineSource = "omni" | "fallback" | "course-headings";

/**
 * Key of the sheet's caches (shared image cache, stored file, ledger): the
 * sheet version + the content language + the normalized course text. French
 * keeps the historical key (every sheet stored before languages existed is
 * French); English gets its own, so it is never served a French sheet.
 */
export function ficheContentHash(sourceText: string, language: ContentLanguage = "fr"): string {
  return sha256(`${FICHE_SYNTHESE_VERSION}:${language === "en" ? "en:" : ""}${normalizeText(sourceText)}`);
}

// ─── the strict image prompt ───────────────────────────────────────────────

/** Older plans (no "cards"): at most 6 cards from the sections, each point cut to a micro-label of its own first words. */
function distilledCards(topics: FicheTopic[]): { heading: string; labels: string[] }[] {
  const picked = topics.length > 6 ? [...topics.slice(0, 5), ...topics.slice(-1)] : topics;
  return picked.map((topic) => ({
    heading: topic.heading,
    labels: topic.details
      .split(/\s*;\s*/)
      .map((point) => (point.split(/ : | → | \(|, /)[0] ?? point).split(/\s+/).filter(Boolean).slice(0, 6).join(" "))
      .filter(Boolean)
      .slice(0, 3),
  }));
}

/** Older plans (no "rule"): the first point of the diagnosis section. */
function fallbackRule(outline: FicheOutline): string {
  const topic = outline.topics.find((item) => item.details && /diagnos|crit[èe]re|criteria/i.test(item.heading)) ?? outline.topics.find((item) => item.details);
  const point = (topic?.details ?? "").split(/\s*;\s*/).find(Boolean)?.trim() ?? "";
  const cut = point.length > 150 ? point.lastIndexOf(" ", 150) : -1;
  return cut > 60 ? `${point.slice(0, cut)}…` : point || outline.title;
}

/**
 * The poster prompt, filled with the extracted plan. v4 (product order
 * 2026-12-14): a vertical 3:4 vintage-modern textbook poster — ONE composite
 * central hero (55-60 %) where every metaphor, cutaway and device is merged
 * into the same patient or target system, with 2-5 word leader-line labels;
 * at most 6 side cards (3 left, 3 right) of mini icons with one 3-6 word
 * micro-label each, never paragraphs; a MÉMO of real acronyms and a RÈGLE D'OR
 * exam equation, both written by the text model from the course (step 1).
 */
export function buildFicheSynthesePrompt(outline: FicheOutline, language: ContentLanguage = "fr"): string {
  const en = language === "en";
  const languageName = en ? "English" : "French";
  const cards = (outline.cards && outline.cards.length >= 3 ? outline.cards : distilledCards(outline.topics)).slice(0, 6);
  const left = cards.slice(0, Math.ceil(cards.length / 2));
  const right = cards.slice(left.length);
  const cardLines = (list: { heading: string; labels: string[] }[]) =>
    list.map((card) => `- card "${card.heading}": ${card.labels.map((label) => `a mini icon with "${label}" under it`).join("; ")}`).join("\n");
  const scene =
    outline.scene && outline.scene.length >= 3
      ? outline.scene.map((item) => `- ${item.visual}, labelled "${item.label}"`).join("\n")
      : outline.illustrations.map((drawing) => `- ${drawing}, drawn as a translucent cutaway inside the same body`).join("\n");
  const memo = outline.memo ? `${en ? "MEMO" : "MÉMO"} : ${outline.memo}` : "";
  const rule = `${en ? "GOLDEN RULE" : "RÈGLE D'OR"} : ${outline.rule || fallbackRule(outline)}`;
  return [
    `A VERTICAL 3:4 vintage-modern medical educational poster on a warm, textured cream parchment background, in the style of a detailed anatomical textbook plate: fine dark ink outlines, soft watercolor shading, crisp and perfectly legible ${languageName} typography with correct accents, generous spacing around every text.`,
    `TEXT, ABSOLUTE RULE: render ONLY the exact ${languageName} texts written in quotes below, each once, and NOTHING ELSE: no paragraph, no bullet list, no sentence, no extra caption, no gibberish, no pseudo-text, no misspelling.`,
    `HEADER: at the top center, the title "${outline.title}" in large bold dark-brown capitals on a beige ribbon banner.`,
    `CENTRAL HERO (55-60% of the poster, in the center): ONE single cohesive anatomical-clinical scene of ${outline.coreTopic} — one patient or one target system — never several floating diagrams, never separate boxes or radiology panels in the center. Every element below is physically merged onto or inside that same illustration (translucent cutaways inside the same body, metaphor objects built into the very structure they explain, devices placed on the body), each linked by a crisp thin dark leader line to its short bold label:`,
    scene,
    `SIDE CARDS: exactly ${cards.length} rounded beige cards, ${left.length} stacked on the left and ${right.length} on the right of the hero, each with a darker beige header strip carrying its bold dark-brown heading; inside, small precise mini medical icons, each with ONLY its one micro-label under it — nothing else in the card, never a paragraph or a list.`,
    "Left column:",
    cardLines(left),
    "Right column:",
    cardLines(right),
    `FOOTER: ${memo ? `one dark-brown line reading "${memo}", then ` : ""}a gold-tan ribbon banner across the bottom reading "${rule}".`,
    "STYLE: vintage-modern medical textbook poster, warm cream parchment texture, beige and gold-tan cards and ribbons, dark-brown text, harmonious muted watercolor colours with red accents for lesions and inflammation, balanced composition. Zero blurry text, zero gibberish, zero invented words: every word on the poster is one written above in quotes.",
  ].join("\n");
}

// ─── extraction ────────────────────────────────────────────────────────────

/** The FORMAT and DENSITY of a plan, shown to the model (a course on type 2 diabetes): never a source of facts. */
const REFERENCE_OUTLINE: FicheOutline = {
  title: "LE DIABÈTE DE TYPE 2 : Physiopathologie, Diagnostic & Prise en charge",
  coreTopic: "type 2 diabetes and glucose metabolism",
  illustrations: [
    "pancreas cross-section with islets of Langerhans",
    "beta cell secreting insulin",
    "insulin binding to its receptor and GLUT4 translocation",
    "liver and muscle glucose fluxes",
    "diabetic retina and kidney glomerulus",
    "diabetic foot with plantar ulcer",
  ],
  topics: [
    { heading: "Définition & Épidémiologie", details: "Hyperglycémie chronique ; insulinorésistance + déficit insulinosécrétoire relatif ; environ 90 % des diabètes ; adulte de plus de 40 ans le plus souvent ; longtemps asymptomatique : diagnostic souvent tardif" },
    { heading: "Facteurs de risque", details: "Obésité abdominale ; sédentarité ; hérédité : apparenté du 1er degré diabétique ; âge ; antécédent de diabète gestationnel ou de macrosomie ; syndrome métabolique ; HTA ; dyslipidémie" },
    { heading: "Physiopathologie", details: "Graisse viscérale → acides gras libres + adipokines → insulinorésistance musculaire (↓ captation du glucose par GLUT4) et hépatique (↑ néoglucogenèse) ; hyperinsulinisme compensateur → épuisement des cellules β → carence insulinique relative → hyperglycémie ; glucotoxicité + lipotoxicité → apoptose des cellules β ; ↓ effet incrétine du GLP-1 ; histoire naturelle : insulinorésistance → intolérance au glucose → diabète" },
    { heading: "Signes cliniques", details: "Souvent asymptomatique : découverte fortuite ou par une complication ; syndrome polyuro-polydipsique ; amaigrissement ; asthénie ; infections récidivantes : cutanées, urinaires, mycoses génitales ; vision floue" },
    { heading: "Critères diagnostiques", details: "Glycémie à jeun ≥ 1,26 g/L (7 mmol/L) à 2 reprises ; glycémie ≥ 2 g/L (11,1 mmol/L) à tout moment + symptômes ; HbA1c ≥ 6,5 % ; HGPO 75 g : glycémie à 2 h ≥ 2 g/L ; hyperglycémie modérée à jeun : 1,10 à 1,25 g/L" },
    { heading: "Complications chroniques", details: "Microangiopathie : rétinopathie, néphropathie (microalbuminurie → protéinurie → insuffisance rénale), neuropathie (polynévrite sensitive distale, neuropathie autonome) ; macroangiopathie : coronaropathie, AVC, AOMI ; pied diabétique : neuropathie + ischémie → mal perforant plantaire → infection → amputation" },
    { heading: "Complications aiguës", details: "Coma hyperosmolaire : sujet âgé, déshydratation, glycémie très élevée ; hypoglycémie sous sulfamides ou insuline : sueurs, tremblements, confusion → resucrage ; acidose lactique sous metformine si insuffisance rénale" },
    { heading: "Prise en charge", details: "Mesures hygiéno-diététiques : perte de poids, activité physique ≥ 150 min/semaine ; metformine en 1re intention, contre-indiquée si DFG < 30 mL/min ; iSGLT2 ou analogue du GLP-1 si maladie cardiovasculaire ou rénale ; iDPP4, sulfamides ; insulinothérapie si échec ; objectif HbA1c ≤ 7 % ; suivi annuel : fond d'œil, albuminurie, créatininémie, ECG, examen des pieds" },
  ],
  scene: [
    { visual: "translucent pancreas inside the abdomen whose beta-cell islets fade like burnt-out bulbs", label: "Épuisement des cellules β" },
    { visual: "a padlock on the GLUT4 door of a translucent thigh muscle cell", label: "Insulinorésistance musculaire" },
    { visual: "sugar cubes pouring out of a translucent liver", label: "↑ Néoglucogenèse hépatique" },
    { visual: "a belt of yellow visceral fat around the waist", label: "Obésité abdominale" },
    { visual: "a cracked retina and a leaking kidney glomerulus seen through the skin", label: "Microangiopathie" },
    { visual: "a plantar ulcer under the foot beside a frayed nerve wire", label: "Pied diabétique" },
  ],
  cards: [
    { heading: "Terrain", labels: ["Adulte de plus de 40 ans", "Obésité abdominale, sédentarité", "Apparenté du 1er degré diabétique"] },
    { heading: "Physiopathologie", labels: ["Insulinorésistance musculaire et hépatique", "Épuisement des cellules β"] },
    { heading: "Diagnostic", labels: ["Glycémie à jeun ≥ 1,26 g/L", "HbA1c ≥ 6,5 %", "HGPO : glycémie 2 h ≥ 2 g/L"] },
    { heading: "Complications chroniques", labels: ["Rétinopathie, néphropathie, neuropathie", "Coronaropathie, AVC, AOMI", "Pied diabétique"] },
    { heading: "Complications aiguës", labels: ["Coma hyperosmolaire du sujet âgé", "Hypoglycémie sous sulfamides ou insuline"] },
    { heading: "Traitement", labels: ["Mesures hygiéno-diététiques", "Metformine en 1re intention", "iSGLT2 ou GLP-1 si atteinte cardio-rénale"] },
  ],
  memo: "MICRO = R-N-N : Rétinopathie, Néphropathie, Neuropathie • MACRO = C-A-A : Coronaropathie, AVC, AOMI",
  rule: "Adulte > 40 ans obèse + glycémie à jeun ≥ 1,26 g/L à 2 reprises = DIABÈTE DE TYPE 2 (MHD + metformine)",
};

const OUTLINE_SYSTEM_PROMPT = `You extract the content of a large, ultra-dense, one-page illustrated medical poster ("Fiche de synthèse") from ONE medical course. Your ONLY job is to return ONE JSON object and nothing else — no markdown fence, no comment.

JSON shape (exactly these keys):
{"title": string, "coreTopic": string, "illustrations": string[], "topics": [{"heading": string, "details": string}], "scene": [{"visual": string, "label": string}], "cards": [{"heading": string, "labels": string[]}], "memo": string, "rule": string}
POSTER KEYS (after "topics", in the same language as the topics; they condense the course — same facts, nothing invented — and never shorten "topics"):
- "scene": 4 to 6 items, the visual metaphors, translucent cutaways, devices and pathological processes merged physically INTO the one central illustration (one patient or one target system): "visual" in ENGLISH, one concrete drawable object or cutaway placed exactly where its mechanism happens; "label" 2 to 5 words.
- "cards": at most 6 exam cards covering the whole course (terrain, mechanism, signs, investigations, complications, treatment… as this course requires): "heading" 1 to 4 words; "labels" 2 to 4 micro-labels of 3 to 6 words each, never a sentence.
- "memo": 1 or 2 real clinical memory acronyms for this subject, each expanded (letters = words of the course), at most 140 characters; never a list of the section headings.
- "rule": the exam equation "terrain + key signs = DIAGNOSIS (urgency or first-line action)" built from the course's facts, at most 140 characters; never a generic definition.

THE COURSE IS THE ONLY SOURCE — absolute rule:
- Every heading and every fact comes from the course text the user gives: its own notions, names, numbers and units, copied exactly. Nothing from your own knowledge: no notion, value, drug, sign, classification, cause or epidemiology the course does not state, even a true and classic one.
- A part the course does not cover gets NO section (no "Épidémiologie" or "Traitement" when the course has none). Never fill a gap.

COVER THE MAXIMUM OF THE COURSE, ULTRA-CONDENSED:
- The poster is the student's complete revision sheet: it holds as much of the course as possible. Condense the WORDING (telegraphic style), never the CONTENT: no notion of the course may be missing.
- "topics": 6 to ${FICHE_TOPIC_MAX} sections (${FICHE_TOPIC_MIN} or 5 only for a very short course) that follow the course's own chapters and sections, in the course's order, and together cover ALL of it: every chapter and section, every definition, classification, pathophysiological mechanism, etiology, clinical sign, diagnostic criterion, threshold value, complication and management or treatment it contains. Never skip the end of the course.
- Each "heading": in FRENCH, 2 to 6 words, the course's own name for that part.
- Each "details": in FRENCH, 6 to 14 short, dense points separated by " ; " (telegraphic style, no full sentences), at most 650 characters. A list of the course is given with ALL its items (every type, stage, grade, cause, sign, criterion, complication, drug with its dose), never "etc.", never a sample. Write a mechanism as a cascade with arrows: "A → B → C". Keep every threshold, dose, percentage and unit exactly as the course gives it.
- "title": in FRENCH, the course's exact subject in UPPERCASE, optionally followed by " : " and a short subtitle naming its angle, taken from the course.
- "coreTopic": in ENGLISH, the course's core medical topic in a few words.
- "illustrations": in ENGLISH, 4 to 6 specific anatomical, cellular or mechanism drawings of what THIS course describes — never generic words like "icons".
- Never use double quotes inside a value.

Example of the FORMAT and DENSITY expected — the plan for a course on type 2 diabetes. Take NO fact from it: even for a course on the same subject, every fact comes from that course alone.
${JSON.stringify(REFERENCE_OUTLINE)}`;

/** A course title is its uploaded file's name: "Diabète_type_2.pdf" → "Diabète type 2". */
export function courseSubject(courseTitle: string): string {
  return courseTitle
    .replace(/\.(pdf|docx?|pptx?|txt|md|rtf|odt)$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** A line that names a part of a course: a Markdown heading, or a numbered one ("I. …", "2) …", "1.3 …", "B – …"). */
const COURSE_HEADING_LINE = /^\s*(?:#{1,4}\s+(.+?)|(?:(?:[IVXLC]{1,6}|\d{1,2}|[A-H])\s*[.)\-–—]|\d{1,2}(?:\.\d{1,2}){1,2}\.?)\s+(.{3,90}?))\s*$/;

/**
 * The course text the plan is read from: all of it when it fits in
 * MAX_SOURCE_CHARS_FOR_FICHE. A longer course is never cut at its end (v2:
 * its last parts were missing from the sheet): it is given as its own plan
 * (its heading lines), then passages spread evenly from its start to its end.
 */
export function ficheExcerpt(text: string, maxChars = MAX_SOURCE_CHARS_FOR_FICHE): string {
  const body = text.trim();
  if (body.length <= maxChars) return body;
  let headings = "";
  for (const line of body.split("\n")) {
    if (!COURSE_HEADING_LINE.test(line)) continue;
    const entry = `${line.trim().slice(0, 120)}\n`;
    if (headings.length + entry.length > maxChars / 10) break;
    headings += entry;
  }
  const plan = headings ? `PLAN DU COURS :\n${headings}\n` : "";
  const room = maxChars - plan.length;
  const passages = Math.min(60, Math.max(4, Math.ceil(body.length / room) * 4));
  const share = Math.floor(room / passages) - 8;
  // The first passage opens the course, the last one closes it.
  const stride = (body.length - share) / (passages - 1);
  const parts: string[] = [];
  for (let index = 0; index < passages; index += 1) {
    const start = Math.floor(index * stride);
    parts.push(body.slice(start, start + share).trim());
  }
  return `${plan}${parts.join("\n[…]\n")}`;
}

/** English sheet: the plan is translated (same facts, numbers and units), never re-sourced. */
const OUTLINE_ENGLISH_RULE =
  "\n\nLANGUAGE: this poster is in ENGLISH. Translate faithfully into English the title, coreTopic, illustrations, every heading and every detail (the course itself may be in French): the same facts, numbers and units — only the language changes." +
  buildLanguageDirective("en");

function buildOutlineMessages(courseTitle: string, sourceText: string, language: ContentLanguage): ChatMessageInput[] {
  return [
    { role: "system", content: OUTLINE_SYSTEM_PROMPT + (language === "en" ? OUTLINE_ENGLISH_RULE : "") },
    {
      role: "user",
      content: `Course title: "${courseSubject(courseTitle)}"\n\nCourse text, the ONLY source:\n"""\n${ficheExcerpt(sourceText)}\n"""\n\nReturn the JSON object now: every part of this course covered, nothing that is not in it.`,
    },
  ];
}

/** Strict JSON schema for the cheap fallback (structured outputs). Array lengths are checked in code (parseFicheOutline). */
const OUTLINE_JSON_SCHEMA: OpenRouterResponseFormat = {
  type: "json_schema",
  json_schema: {
    name: "fiche_outline",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "coreTopic", "illustrations", "topics"],
      properties: {
        title: { type: "string" },
        coreTopic: { type: "string" },
        illustrations: { type: "array", items: { type: "string" } },
        topics: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["heading", "details"],
            properties: { heading: { type: "string" }, details: { type: "string" } },
          },
        },
      },
    },
  },
};

/** One line of prompt-safe text: no control characters or line breaks, no double quotes (they delimit values in the prompt), single spaces, capped at a word boundary. */
function cleanField(value: unknown, maxChars: number): string {
  if (typeof value !== "string") return "";
  let text = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 32;
    text += code < 32 || code === 127 ? " " : char;
  }
  text = text
    .replace(/["“”«»„]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars);
  // At the end of a whole point (" ; ") when one ends far enough in, else at a word.
  const lastPoint = cut.lastIndexOf(" ; ");
  const lastBreak = lastPoint > maxChars * 0.6 ? lastPoint : Math.max(cut.lastIndexOf(", "), cut.lastIndexOf(" "));
  return (lastBreak > maxChars * 0.6 ? cut.slice(0, lastBreak) : cut).trim();
}

/** Trailing punctuation the template adds itself (each box ends with its own "." after the parenthesis). */
function trimTrailingPunctuation(text: string): string {
  return text.replace(/[\s.;:,!]+$/u, "");
}

const GENERIC_ILLUSTRATIONS = [
  "detailed anatomical cross-sections",
  "organ and tissue illustrations",
  "cellular and molecular mechanisms",
  "clinical examination scenes",
  "medical imaging",
  "treatment and pharmacology diagrams",
];

/**
 * A model's answer → a valid plan, or null. Tolerates a code fence, text
 * around the object and close key names; requires a title and at least
 * FICHE_TOPIC_MIN distinct topics with a heading (the first FICHE_TOPIC_MAX are kept).
 */
export function parseFicheOutline(raw: string): FicheOutline | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw.slice(start, end + 1));
  } catch {
    // A plan cut short in its poster keys (written after "topics") still yields its core.
    const extras = raw.search(/,\s*"(?:scene|cards|memo|rule)"\s*:/);
    try {
      data = extras > start ? JSON.parse(`${raw.slice(start, extras)}}`) : null;
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;

  const title = trimTrailingPunctuation(cleanField(record.title, 140));
  if (!title) return null;

  const rawTopics = Array.isArray(record.topics) ? record.topics : [];
  const topics: FicheTopic[] = [];
  for (const item of rawTopics) {
    if (!item || typeof item !== "object") continue;
    const topic = item as Record<string, unknown>;
    const heading = trimTrailingPunctuation(cleanField(topic.heading ?? topic.title ?? topic.name, 70));
    const rawPoints = topic.details ?? topic.points ?? topic.description;
    const rawDetails = Array.isArray(rawPoints) ? rawPoints.filter((detail): detail is string => typeof detail === "string").join(" ; ") : rawPoints;
    const details = trimTrailingPunctuation(cleanField(rawDetails, 720));
    if (heading && !topics.some((existing) => existing.heading.toLowerCase() === heading.toLowerCase())) topics.push({ heading, details });
    if (topics.length === FICHE_TOPIC_MAX) break;
  }
  if (topics.length < FICHE_TOPIC_MIN) return null;

  const coreTopic = trimTrailingPunctuation(cleanField(record.coreTopic, 140)) || title;
  const illustrations = (Array.isArray(record.illustrations) ? record.illustrations : [])
    .map((value) => trimTrailingPunctuation(cleanField(value, 70)))
    .filter(Boolean)
    .slice(0, 6);

  const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
  const tidy = (value: unknown, maxChars: number) => cleanField(value, maxChars).replace(/[\s.;,:]+$/, "");
  const scene = (Array.isArray(record.scene) ? record.scene : [])
    .map((item: unknown) => {
      const value = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      return { visual: tidy(value.visual, 160), label: tidy(value.label, 48) };
    })
    .filter((item) => item.visual && item.label && words(item.label) <= 7)
    .slice(0, 6);
  const cards = (Array.isArray(record.cards) ? record.cards : [])
    .map((item: unknown) => {
      const value = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const labels = (Array.isArray(value.labels) ? value.labels : [])
        .map((label: unknown) => tidy(label, 60))
        .filter((label: string) => label && words(label) <= 8)
        .slice(0, 4);
      return { heading: tidy(value.heading, 40), labels };
    })
    .filter((card) => card.heading && card.labels.length > 0)
    .slice(0, 6);
  const memo = tidy(record.memo, 170);
  const rule = tidy(record.rule, 170);

  return {
    title,
    coreTopic,
    illustrations: illustrations.length >= 3 ? illustrations : GENERIC_ILLUSTRATIONS,
    topics,
    ...(scene.length >= 3 ? { scene } : {}),
    ...(cards.length >= 3 ? { cards } : {}),
    ...(memo ? { memo } : {}),
    ...(rule ? { rule } : {}),
  };
}

/**
 * The plan without any model — the last resort that keeps the step from
 * ever failing: the course's own parts (its heading lines, up to
 * FICHE_TOPIC_MAX), each with the text written under it, so the poster still
 * shows the course's words and nothing else (v2: no stock clinical outline
 * left for the image model to fill). A course without headings is one box.
 */
export function defaultFicheOutline(courseTitle: string, sourceText: string): FicheOutline {
  const subject = trimTrailingPunctuation(cleanField(courseSubject(courseTitle), 120)) || "Cours de médecine";
  const parts: { heading: string; lines: string[] }[] = [];
  let current: { heading: string; lines: string[] } | null = null;
  for (const line of sourceText.split("\n")) {
    const match = line.match(COURSE_HEADING_LINE);
    const heading = match
      ? trimTrailingPunctuation(
          cleanField(
            (match[1] ?? match[2] ?? "").replace(/[*_`#]/g, "").replace(/^(?:partie|chapitre|section)\s+(?:\d+|[IVXLC]+)\s*[:.\-–—]\s*/i, ""),
            70
          )
        )
      : "";
    if (heading) {
      const known = parts.find((part) => part.heading.toLowerCase() === heading.toLowerCase());
      if (known) {
        current = known;
        continue;
      }
      if (parts.length === FICHE_TOPIC_MAX) break;
      current = { heading, lines: [] };
      parts.push(current);
    } else if (current && line.trim()) {
      current.lines.push(line.trim().replace(/^[-*•·]\s*/, ""));
    }
  }
  const pointsOf = (lines: string[]) =>
    trimTrailingPunctuation(
      cleanField(
        lines
          .join(" ")
          .replace(/[*_`#]/g, "")
          .replace(/[.!?]\s+/g, " ; "),
        650
      )
    );
  const topics = parts.map((part) => ({ heading: part.heading, details: pointsOf(part.lines) }));
  return {
    title: subject.toLocaleUpperCase("fr-FR"),
    coreTopic: subject,
    illustrations: GENERIC_ILLUSTRATIONS,
    topics: topics.length > 0 ? topics : [{ heading: subject, details: pointsOf(sourceText.split("\n").map((line) => line.trim()).filter(Boolean)) }],
  };
}

interface StoredOutline {
  outline: FicheOutline;
  source: FicheOutlineSource;
  /** When the plan was made (ms). */
  at: number;
}

function isStoredOutline(value: unknown): value is StoredOutline {
  if (!value || typeof value !== "object") return false;
  const { outline, source, at } = value as Partial<StoredOutline>;
  const wellFormed =
    !!outline &&
    typeof outline.title === "string" &&
    typeof outline.coreTopic === "string" &&
    Array.isArray(outline.illustrations) &&
    Array.isArray(outline.topics) &&
    outline.topics.length >= 1 &&
    outline.topics.length <= FICHE_TOPIC_MAX;
  if (!wellFormed) return false;
  if (source === "omni" || source === "fallback") return true;
  return source === "course-headings" && typeof at === "number" && Date.now() - at < HEADINGS_PLAN_REUSE_MS;
}

type OutlineCallOptions = NonNullable<Parameters<typeof callOpenRouter>[1]>;

const CHEAP_OUTLINE_ATTEMPTS: OutlineCallOptions[] = [
  // The Copilot's own model first (hybrid thinking: reasoning OFF), JSON mode: it follows the long-plan rules better than the 8B model.
  { model: CHAT_MODEL, maxTokens: 7000, temperature: 0.2, reasoning: { enabled: false }, responseFormat: { type: "json_object" }, timeoutMs: CHEAP_OUTLINE_TIMEOUT_MS, bypassMock: true },
  // Strict JSON schema (structured outputs): the answer is the object, by construction.
  { model: FICHE_OUTLINE_CHEAP_MODEL, maxTokens: 4000, temperature: 0.2, responseFormat: OUTLINE_JSON_SCHEMA, timeoutMs: CHEAP_OUTLINE_TIMEOUT_MS, bypassMock: true },
];

/** The free Omni model alone; throws when it gives no valid plan. */
async function extractWithOmni(messages: ChatMessageInput[]): Promise<FicheOutline> {
  const outline = parseFicheOutline(
    await callOpenRouter(messages, {
      model: PRIMARY_FREE_OMNI,
      maxTokens: FREE_OMNI_MAX_TOKENS,
      temperature: 0.2,
      reasoning: { effort: "low" },
      timeoutMs: OMNI_OUTLINE_TIMEOUT_MS,
      bypassMock: true,
    })
  );
  if (!outline) throw new Error("Omni : plan illisible.");
  return outline;
}

/** The ultra-cheap fallbacks, in order; throws the last error when none gives a valid plan. */
async function extractWithCheapModels(messages: ChatMessageInput[]): Promise<FicheOutline> {
  let lastError: unknown = new Error("Aucun modèle n'a produit de plan.");
  for (const options of CHEAP_OUTLINE_ATTEMPTS) {
    try {
      const outline = parseFicheOutline(await callOpenRouter(messages, options));
      if (outline) return outline;
      lastError = new Error(`${options.model} : plan illisible.`);
    } catch (error) {
      lastError = error;
    }
    console.error(`[infographic-sheet] Repli "${options.model}" sans plan valide:`, lastError instanceof Error ? lastError.message : lastError);
  }
  throw lastError;
}

/**
 * Free Omni first, hedged: if it has no valid plan after OMNI_HEDGE_AFTER_MS
 * (or fails sooner), the cheap fallbacks run alongside it and the first valid
 * plan wins. Throws only when every model failed.
 */
async function extractWithModels(
  courseTitle: string,
  sourceText: string,
  language: ContentLanguage
): Promise<{ outline: FicheOutline; source: FicheOutlineSource }> {
  const messages = buildOutlineMessages(courseTitle, sourceText, language);

  // One request on the shared free-tier daily ceiling (lib/platform-spend-guard.ts).
  const capacity = await reserveFreeTierCapacity();
  if (!capacity.allowed) return { outline: await extractWithCheapModels(messages), source: "fallback" };

  return new Promise((resolve, reject) => {
    let settled = false;
    let cheapStarted = false;
    let failures = 0;
    let hedgeTimer: ReturnType<typeof setTimeout> | undefined;

    const win = (outline: FicheOutline, source: FicheOutlineSource) => {
      if (settled) return;
      settled = true;
      clearTimeout(hedgeTimer);
      resolve({ outline, source });
    };
    const lose = (error: unknown) => {
      failures += 1;
      if (failures < 2 || settled) return;
      settled = true;
      clearTimeout(hedgeTimer);
      reject(error instanceof Error ? error : new Error("Aucun modèle n'a produit de plan."));
    };
    const startCheap = () => {
      if (cheapStarted || settled) return;
      cheapStarted = true;
      extractWithCheapModels(messages).then((outline) => win(outline, "fallback"), lose);
    };

    extractWithOmni(messages).then(
      (outline) => win(outline, "omni"),
      (error) => {
        console.error("[infographic-sheet] Omni gratuit sans plan valide, bascule sur le repli économique:", error instanceof Error ? error.message : error);
        lose(error);
        startCheap();
      }
    );
    hedgeTimer = setTimeout(() => {
      if (settled) return;
      console.warn(`[infographic-sheet] Omni sans plan après ${OMNI_HEDGE_AFTER_MS / 1000}s — le repli économique démarre en parallèle.`);
      startCheap();
    }, OMNI_HEDGE_AFTER_MS);
  });
}

/**
 * Step 1: the sheet's plan for one course text. Kept in the generation ledger
 * by text (shared by every student with the same course, like the image), so
 * the image step gets it for 0 tokens. Never throws: when every model fails,
 * the plan comes from the course's own headings — kept only
 * HEADINGS_PLAN_REUSE_MS, so the models are tried again later.
 */
export async function extractFicheOutline(input: {
  courseTitle: string;
  sourceText: string;
  /** From ficheContentHash(sourceText, language): it already separates the languages in the ledger. */
  contentHash: string;
  language?: ContentLanguage;
}): Promise<{ outline: FicheOutline; source: FicheOutlineSource }> {
  const headingsPlan = (): StoredOutline => ({ outline: defaultFicheOutline(input.courseTitle, input.sourceText), source: "course-headings", at: Date.now() });
  try {
    const stored = await runThroughLedger<StoredOutline>(
      {
        namespace: "infographic-fiche-outline",
        key: { version: FICHE_SYNTHESE_VERSION, contentHash: input.contentHash },
        peerWaitMs: 60_000,
        leaseMs: 120_000,
        isValid: isStoredOutline,
      },
      async () => {
        try {
          return { ...(await extractWithModels(input.courseTitle, input.sourceText, input.language ?? "fr")), at: Date.now() };
        } catch (error) {
          console.error("[infographic-sheet] Plan construit depuis les titres du cours (aucun modèle disponible):", error instanceof Error ? error.message : error);
          return headingsPlan();
        }
      }
    );
    return { outline: stored.outline, source: stored.source };
  } catch (error) {
    // The ledger is fail-open by design; this is only a last guard so the step never fails.
    console.error("[infographic-sheet] Ledger indisponible pour le plan:", error instanceof Error ? error.message : error);
    const fallback = headingsPlan();
    return { outline: fallback.outline, source: fallback.source };
  }
}

/**
 * Step 2: the image for a finished prompt — Muse Image only (FICHE_IMAGE_MODEL),
 * as a vertical poster (FICHE_ASPECT_RATIO), given all the time left before
 * `deadline` (epoch ms) so the route always answers within its own duration. Throws its error when no image came back.
 */
export async function generateFicheImage(prompt: string, deadline: number): Promise<{ imageDataUrl: string; model: string }> {
  for (const aspectRatio of [FICHE_ASPECT_RATIO, FICHE_ASPECT_FALLBACK]) {
    const startedAt = Date.now();
    try {
      const { imageDataUrl } = await generateOpenRouterImageViaImagesApi(prompt, {
        aspectRatio,
        timeoutMs: Math.max(MIN_IMAGE_TIMEOUT_MS, deadline - Date.now()),
      });
      return { imageDataUrl, model: FICHE_IMAGE_MODEL };
    } catch (error) {
      console.error(`[infographic-sheet] Muse Image ("${FICHE_IMAGE_MODEL}", ${aspectRatio}) sans image:`, error instanceof Error ? error.message : error);
      // Only a quick refusal (e.g. an unsupported ratio) gets one more try, in 2:3, and only with time left for it.
      if (aspectRatio === FICHE_ASPECT_FALLBACK || Date.now() - startedAt > 15_000 || deadline - Date.now() < MIN_IMAGE_TIMEOUT_MS) throw error;
    }
  }
  throw new Error("Muse Image : aucune image");
}
