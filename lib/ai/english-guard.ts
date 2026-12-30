/**
 * English mode for every Studio / Lab generation and the Module exam
 * (lib/exam-generation.ts).
 *
 * Root cause of the « English mode mixes French and English » P0
 * (2026-12-20): the model was not the problem, the prompts were. Every Studio
 * prompt is written in French and several of them COMMAND French
 * (« Rédige tout en français. » in JSON_ONLY_RULES and the Résumé prompt,
 * « Tout le texte est en français » in Explication, « le français par défaut »
 * in QWEN_OUTPUT_RULES, « in FRENCH » in the infographic plan); they quote
 * French headings, labels and consignes as literal examples the model copies
 * word for word; and they keep talking French AFTER the English directive
 * (output rules, trailer, user turn, corrective re-prompts) — so the answer
 * started in English and drifted back into French. Cas clinique did not even
 * receive the English directive (its study-year prompt replaced it).
 *
 * The fix has three layers, ENGLISH MODE ONLY — a French request never goes
 * through any of them, so its prompts, and every cache / ledger key derived
 * from them, stay byte-identical:
 *  1. englishModePrompt(): rewrites the explicit French-language commands and
 *     the literal French headings / labels / consignes of a prompt into their
 *     English equivalents (exact substring replacements: a sentence that is
 *     not there is simply left alone).
 *  2. withEnglishLock(): restates the language rule LAST, at the end of the
 *     user turn — the position the model weighs most.
 *  3. repairFrenchInJson() / repairFrenchInMarkdown(): a deterministic
 *     detector finds any French that still slipped through and only those
 *     lines are translated, each translation validated (structure, numbers,
 *     less French than before), and « » become English quotes. Fail-open and
 *     bounded by the caller's own deadline: a repair can never fail a
 *     generation nor exceed its budget.
 */

import { callDeepSeek, EXPLICATION_MODEL } from "@/lib/ai/deepseek";
import { callOpenRouter, FLASHCARD_MODEL, STUDIO_MODEL, type ChatMessageInput } from "@/lib/ai/openrouter";

// ─── 1. prompt normalization ───────────────────────────────────────────────

/**
 * [French, English] exact substrings of the Studio and Module-exam prompts.
 * Each French side occurs only in the prompt it was written for, so the whole
 * table can be applied to any prompt.
 */
const ENGLISH_MODE_REPLACEMENTS: readonly (readonly [string, string])[] = [
  // Explicit language commands.
  ["- Rédige tout en français.", "- Write everything in English."],
  [
    "- Tout le texte est en français, sauf la ligne de résumé en arabe qui clôt chaque chapitre.",
    "- All the text is in English, except the one-line Arabic summary that closes each chapter.",
  ],
  // Cas clinique schema (lib/prompts/public-course-sections.ts).
  ['"titre_section": "Récit Clinique Immersif"', '"titre_section": "Immersive Clinical Case"'],
  ['{ "label": "TA", ', '{ "label": "BP", '],
  ['{ "label": "FC", ', '{ "label": "HR", '],
  ['{ "label": "Température", ', '{ "label": "Temperature", '],
  ['{ "label": "Hémoglobine", ', '{ "label": "Hemoglobin", '],
  ['"Justification pédagogique de cette question."', '"Teaching rationale for this question."'],
  // Cas clinique, 1st year (STUDIO_CAS_CLINIQUE_YEAR1_SYSTEM_PROMPT).
  ["ACCESSIBILITÉ RADICALE — même pour quelqu'un qui galère en français", "ACCESSIBILITÉ RADICALE — même pour quelqu'un qui galère en anglais"],
  [
    "- Écris comme si l'étudiant en face de toi ne maîtrisait pas bien le français et n'avait AUCUN prérequis scientifique. Zéro jargon lâché sans filet.",
    "- Write in plain, simple English, as if the student in front of you were not fluent in English and had NO scientific background. Zero jargon left unexplained.",
  ],
  ['"titre": "Titre court et percutant"', '"titre": "Short, punchy title"'],
  ['"paragraphes": ["Premier paragraphe...", "Deuxième paragraphe...", "..."]', '"paragraphes": ["First paragraph...", "Second paragraph...", "..."]'],
  // QCM (STUDIO_QCMS_SYSTEM_PROMPT): the consignes and verdict words it quotes.
  ["(« Monsieur B., 59 ans », « Mme S., 69 ans »)", '("Mr B., 59 years old", "Mrs S., 69 years old")'],
  [
    "(« Cochez la proposition FAUSSE. » ou « Toutes les propositions suivantes sont exactes, SAUF une : laquelle ? »)",
    '("Select the FALSE statement." or "All of the following statements are correct EXCEPT one. Which one?")',
  ],
  ["(« Cochez les propositions justes. »)", '("Select the correct statements.")'],
  ["(« Quelle est la réponse juste ? », « Quelle est votre conduite immédiate ? »)", '("Which answer is correct?", "What is your immediate management?")'],
  ["« Toutes les propositions sont fausses » (ou « Aucune proposition n'est exacte »)", '"All of the statements are false" (or "None of the statements is correct")'],
  ["« Toutes les propositions sont justes »", '"All of the statements are correct"'],
  ["commence par « Vrai. » ou « Faux. »", 'starts with "True." or "False."'],
  ["(« Piège : seuil exact, mais sans symptômes il faut deux mesures. »)", '("Trap: the threshold is right, but without symptoms two measurements are needed.")'],
  ["« Faux — c'est la proposition à cocher. »", '"False — this is the statement to select."'],
  ["« Vrai. » ou « Faux. » porte sur la combinaison", '"True." or "False." applies to the combination'],
  ['"A": "Vrai. ...", "B": "Faux. ...", "C": "Faux. ...", "D": "Vrai. ...", "E": "Faux. ..."', '"A": "True. ...", "B": "False. ...", "C": "False. ...", "D": "True. ...", "E": "False. ..."'],
  ['"globale": "Notion testée, en une phrase.', '"globale": "The concept tested, in one sentence.'],
  // Résumé parts (lib/ai/studio-resume-prompts.ts): the titles they spell out.
  ['"titre": "L\'Essentiel"', '"titre": "The Essentials"'],
  ["« L'Essentiel »", '"The Essentials"'],
  ['"Définition & enjeux"', '"Definition & key issues"'],
  ["« Définition & enjeux »", '"Definition & key issues"'],
  ['"Signes d\'alarme"', '"Warning signs"'],
  ["« Signes d'alarme »", '"Warning signs"'],
  ["« Facteurs de risque », « Rappel anatomo-physiologique », « Formes cliniques »", '"Risk factors", "Anatomy & physiology refresher", "Clinical forms"'],
  ['"Cascade physiopathologique"', '"Pathophysiological cascade"'],
  ["« Cascade physiopathologique »", '"Pathophysiological cascade"'],
  ["« Mécanismes clés »", '"Key mechanisms"'],
  ["« Étape », « Mécanisme », « Conséquence clinique ou biologique »", '"Step", "Mechanism", "Clinical or biological consequence"'],
  ['["Étape", "Mécanisme", "Conséquence clinique ou biologique"]', '["Step", "Mechanism", "Clinical or biological consequence"]'],
  ['"Pièges cliniques"', '"Clinical pitfalls"'],
  ["« Pièges cliniques »", '"Clinical pitfalls"'],
  ['"Arsenal diagnostique"', '"Diagnostic toolkit"'],
  ["« Arsenal diagnostique »", '"Diagnostic toolkit"'],
  ["(Clinique, Biologie, Imagerie, Histologie, Scores… selon le cours)", "(Clinical, Laboratory, Imaging, Histology, Scores… depending on the course)"],
  ["« Sévérité & pronostic », « Classification », « Stades »", '"Severity & prognosis", "Classification", "Stages"'],
  ['"Règles thérapeutiques"', '"Treatment rules"'],
  ["« Règles thérapeutiques »", '"Treatment rules"'],
  ["« Aiguës », « Chroniques », et « Iatrogènes »", '"Acute", "Chronic", and "Iatrogenic"'],
  ['"titre": "Aiguës"', '"titre": "Acute"'],
  ['"titre": "Chroniques"', '"titre": "Chronic"'],
  ['"Terrains particuliers"', '"Special populations"'],
  ["« Terrains particuliers »", '"Special populations"'],
  ["« Terrain : ce qui change »", '"Population: what changes"'],
  ['"Surveillance & suivi"', '"Monitoring & follow-up"'],
  ["« Surveillance & suivi »", '"Monitoring & follow-up"'],
  ["« Régulation », « Rapports anatomiques », « Applications cliniques »", '"Regulation", "Anatomical relations", "Clinical applications"'],
  ["« affirmation avec le mot absolu en **gras** — VRAI : raison »", '"statement with the absolute word in **bold** — TRUE: reason"'],
  ["« affirmation avec le mot absolu en **gras** — FAUX : ce que dit le cours »", '"statement with the absolute word in **bold** — FALSE: what the course says"'],
  ['"contenu": "But de l\'étape, en une phrase.', '"contenu": "Goal of the step, in one sentence.'],
  ["« Contre-indications majeures »", '"Major contraindications"'],
  ["« Erreurs à éviter »", '"Mistakes to avoid"'],
  ["« Critères d'hospitalisation », « Objectifs thérapeutiques » ni « Surveillance »", '"Admission criteria", "Treatment goals" nor "Monitoring"'],
  // Explication (STUDIO_EXPLICATION_SYSTEM_PROMPT + generateExplicationPart): headings and callout labels.
  ["« ## Sommaire »", '"## Contents"'],
  ["(« ## Chapitre I : … »)", '("## Chapter I: …")'],
  ["« ## Récapitulatif »", '"## Recap"'],
  ["« ## Titre du chapitre »", '"## Chapter title"'],
  ["« > **L'Astuce du Prof** : »", '"> **Professor\'s Tip:**"'],
  ["« > 💡 **The Prof's Tip:** »", "« > 💡 **Professor's Tip:** »"],
  ["« > 🟢 **L'essentiel en une phrase :** »", '"> 🟢 **The key idea in one sentence:**"'],
  ["🔤 **Le mot décortiqué :**", "🔤 **The word, decoded:**"],
  ["💡 **Imagine :**", "💡 **Picture it:**"],
  ["⚙️ **Étape par étape :**", "⚙️ **Step by step:**"],
  ["🩺 **Chez le patient :**", "🩺 **In the patient:**"],
  ["🔁 **La boucle :**", "🔁 **The loop:**"],
  ["📏 **Les chiffres :**", "📏 **The numbers:**"],
  ["🧭 **Repère-toi :**", "🧭 **Find your bearings:**"],
  ["⏳ **Dans le temps :**", "⏳ **Over time:**"],
  ["🔎 **Le raisonnement :**", "🔎 **The reasoning:**"],
  ["💊 **Le maillon visé :**", "💊 **The link it targets:**"],
  // The scale each step of a chain opens with, and the steps other lines refer to.
  ["*molécule*", "*molecule*"],
  ["*cellule*", "*cell*"],
  ["*tissu*", "*tissue*"],
  ["*organe*", "*organ*"],
  ["➔ retour à l'étape 2", "➔ back to step 2"],
  ["(étape 4)", "(step 4)"],
  ["(étape 5)", "(step 5)"],
  ["(étape 6)", "(step 6)"],
  // Matrix (app/api/studio/matrix/route.ts).
  ['écris "Non précisé dans le cours"', 'écris "Not specified in the course"'],
  ["7. Tout en français.", "7. Everything in English."],
  // Case simulator (app/api/studio/case-simulator/route.ts).
  ['"label": "NFS" }', '"label": "CBC" }'],
  ["(ex. « Douleur thoracique chez un homme de 58 ans »)", '(e.g. "Chest pain in a 58-year-old man")'],
  [
    "4 à 7 constantes (TA, FC, FR, température, SpO2, glycémie capillaire, poids/IMC...)",
    "4 à 7 constantes (BP, HR, RR, temperature, SpO2, capillary blood glucose, weight/BMI...)",
  ],
  ['"label": nom court en français }', '"label": short name in English }'],
  ["ex. « Auscultation cardiaque », « Palpation abdominale »", 'e.g. "Cardiac auscultation", "Abdominal palpation"'],
  [
    "14. Tout est en français, médicalement exact, et parfaitement cohérent entre anamnèse, constantes et résultats.",
    "14. Everything is written in English, medically accurate, and perfectly consistent across history, vital signs and results.",
  ],
  ['"feedback" : 3 à 6 phrases en français, en tutoyant l\'étudiant,', '"feedback" : 3 to 6 sentences in English, addressing the student directly as "you",'],
  // Clinical connections (app/api/studio/clinical-connections/route.ts).
  [
    "2. Chaque connexion fait une phrase, en français, concrète et médicalement exacte — jamais une généralité vague.",
    "2. Each connection is one sentence, written in English, concrete and medically accurate — never a vague generality.",
  ],
  [
    "3. Si un autre cours du module est cité dans une connexion, utilise son titre exact tel que fourni.",
    "3. If another course of the module is cited in a connection, give its title in English (translated if it is written in French).",
  ],
  // Cours au Tableau Live (lib/ai/tableau/prompt.ts).
  ["(« regarde cette flèche… », « ici, tu vois… »)", '("look at this arrow…", "here, you see…")'],
  ["(« Vue d'ensemble », « Coupe transversale »)", '("Overview", "Cross-section")'],
  ["elle commence par « D'après toi, »", 'elle commence par "In your opinion,"'],
  ["(« 24 millimoles par litre »)", '("24 millimoles per litre")'],
  ["(« Le cours dit que… »)", '("The course says that…")'],
  ["(« le nœud sinusal », « l'onde P », « la phase 2 »)", '("the sinoatrial node", "the P wave", "phase 2")'],
  ['"text":"Nœud sinusal : 60-100/min"', '"text":"Sinoatrial node: 60-100/min"'],
  [
    "- Français parlé, naturel, au tutoiement, sur le ton d'un professeur chaleureux et passionné.",
    '- Spoken English, natural, addressing the student as "you", in the tone of a warm and passionate professor.',
  ],
  [
    "- Français parlé, naturel, au tutoiement, sur le ton d'un professeur chaleureux et passionné :",
    '- Spoken English, natural, addressing the student as "you", in the tone of a warm and passionate professor:',
  ],
  // Infographic plan (lib/ai/infographic-sheet.ts).
  ['- Each "heading": in FRENCH,', '- Each "heading": in ENGLISH,'],
  ['- Each "details": in FRENCH,', '- Each "details": in ENGLISH,'],
  ['- "title": in FRENCH,', '- "title": in ENGLISH,'],
  ['optionally followed by " : " and a short subtitle', 'optionally followed by ": " and a short subtitle'],
  // Module exam (lib/ai/exam-prompts.ts): its own consignes, verdict words and examples. The Studio
  // QCM blocks it imports are covered above (patients, « Vrai. » / « Faux. », « Piège : … »).
  ['"vignette": "Parmi les propositions suivantes, quelle(s) est(sont) celle(s) qui ... (RJ) :"', '"vignette": "Which of the following statements ... (RJ):"'],
  ["« (RJ) : » ou « (RF) : »", '"(RJ):" or "(RF):"'],
  ["(« … est FAUSSE », « … SAUF une »)", '("… is FALSE", "… EXCEPT one")'],
  ["« Toutes les propositions sont fausses » ou « Aucune proposition n'est exacte »", '"All of the statements are false" or "None of the statements is correct"'],
  ["« Faux — c'est une proposition à cocher. »", '"False — this is a statement to select."'],
  [
    "sans « Vrai. » ni « Faux. » en tête (la correction affiche déjà « Exacte » ou « Inexacte »)",
    'without a leading "True." or "False." (the correction already shows whether it is correct or incorrect)',
  ],
  ['"commentaire": "Notion testée, en une phrase.', '"commentaire": "The concept tested, in one sentence.'],
  ['(ex: "Critères de Light — Transudat vs Exsudat")', '(e.g. "Light\'s criteria — Transudate vs Exudate")'],
];

/** The year-1 cas clinique bullet that asks for Darija woven into French: one whole line. */
const DARIJA_BULLET_PREFIX = "- INTÉGRATION SUBTILE DE LA DARJA";
const DARIJA_BULLET_ENGLISH =
  "- LANGUAGE: plain English only — no Darija, no Arabic and no French word or expression anywhere in the text; clarify with simple everyday English images instead.";

/** The English-mode version of a Studio prompt (see the table above). Never used for French. */
export function englishModePrompt(prompt: string): string {
  let text = prompt;
  for (const [french, english] of ENGLISH_MODE_REPLACEMENTS) {
    if (text.includes(french)) text = text.split(french).join(english);
  }
  if (text.includes(DARIJA_BULLET_PREFIX)) {
    text = text
      .split("\n")
      .map((line) => (line.startsWith(DARIJA_BULLET_PREFIX) ? DARIJA_BULLET_ENGLISH : line))
      .join("\n");
  }
  return text;
}

// ─── 2. the closing language lock ──────────────────────────────────────────

const LOCK_HEAD =
  "ENGLISH OUTPUT LOCK — final rule, it overrides every earlier instruction about the output language (including any line telling you to write in French):";

const LOCK_RULES = [
  "- Write 100% of the human-readable text in English, from the first word to the last: titles, headings, table headers and cells, labels, list items, questions, answer options, explanations, dialogue lines and diagram labels.",
  "- The instructions above are written in French and quote French headings, labels and example phrases: never copy them — always write their natural English equivalent.",
  "- The course is in French: express every fact you take from it in natural English. Never quote or keep a French word, phrase or sentence from it, not even in brackets or quotation marks.",
  "- Standard English medical terms and abbreviations only: hypertension (not HTA), BP (not PA or TA), ACE inhibitor (not IEC), ARB (not ARA2), stroke (not AVC), MI (not IDM), GFR (not DFG), BMI (not IMC), ABPM (not MAPA), LVH (not HVG), RAAS (not SRAA), PE (not EP), DVT (not TVP), CBC (not NFS), ESR (not VS), CKD (not IRC), COPD (not BPCO); a decimal point, never a decimal comma (3.5 mmol/L, not 3,5 mmol/L).",
  "- English punctuation: quotation marks “…”, never « »; no space before a colon, semicolon, question mark or exclamation mark.",
  '- JSON keys and code values stay exactly as the format above specifies (ids, enum codes such as "medecin", "patient" or "conditionnalite", icon and color names, answer letters): only the human-readable text is written in English.',
];

const LOCK_TAIL = "- Before you answer, reread every value: anything still in French must be rewritten in English. The student must never see a single French word.";

/** Extra lines for Explication: its Arabic summary line and its English headings. */
export const EXPLICATION_LOCK_RULES: readonly string[] = [
  "- Only exception: the one-line Arabic summary that closes each chapter stays in Arabic, exactly as specified.",
  '- Headings and markers in English: "## Contents", "## Chapter I: …", "## Recap", "🔤 **The word, decoded:**", "💡 **Picture it:**", "⚙️ **Step by step:**", "🔁 **The loop:**", "🩺 **In the patient:**", "📏 **The numbers:**", "🧭 **Find your bearings:**", "⏳ **Over time:**", "🔎 **The reasoning:**", "💊 **The link it targets:**", "> 🟢 **The key idea in one sentence:**", "> **Professor\'s Tip:**".',
  '- Each step of a "Step by step" chain opens with its scale in English italics: *molecule*, *cell*, *tissue*, *organ* or *patient*; a line that refers to a step writes "(step 5)".',
];

/** The closing English rule, optionally with a few task-specific lines. */
export function englishOutputLock(extraRules: readonly string[] = []): string {
  return [LOCK_HEAD, ...LOCK_RULES, ...extraRules, LOCK_TAIL].join("\n");
}

/** `userPrompt` followed by the English lock — always the LAST thing the model reads. */
export function withEnglishLock(userPrompt: string, extraRules: readonly string[] = []): string {
  return `${userPrompt}\n\n${englishOutputLock(extraRules)}`;
}

// ─── 3a. detection ─────────────────────────────────────────────────────────

const LETTER = "A-Za-zÀ-ÖØ-öø-ÿŒœ";
const WORD_RE = new RegExp(`[${LETTER}]+`, "g");
const NON_LETTER_RE = new RegExp(`[^${LETTER}]`, "g");
// A one-letter possessive (« the four S's ») is English, not an elision.
const ELISION_RE = new RegExp(`(?:^|[^${LETTER}])(?:[ldnsmtcj]|qu|jusqu|lorsqu|puisqu)['’](?![sS](?:[^${LETTER}]|$))[${LETTER}]`, "i");
const FRENCH_ACCENT_RE = /[àâçéèêëîïôùûœÀÂÇÉÈÊËÎÏÔÙÛŒ]/;
const ARABIC_RE = /[؀-ۿ]/;
const CHUNK_SPLIT_RE = /\*\*|\s[-–—]\s|[|«»“”"()[\]{}:;.!?→➔➡⇒•…]+/;

/** French expressions English medicine uses as is. */
const LOAN_PHRASES_RE = new RegExp(
  `(^|[^${LETTER}])(?:de novo|et al|en bloc|en face|en masse|en route|en plaque|à la carte|a la carte|caf[ée][ -]au[ -]lait|peau d['’]orange|torsades? de pointes|cri du chat|(?:la )?belle indiff[ée]rence|petit mal|grand mal|folie [àa] deux|d[ée]j[àa] vu|tic douloureux|mal de mer|coup de gr[âa]ce|raison d['’][êe]tre|b[êe]te noire|laissez[ -]faire|vis[ -][àa][ -]vis|fait accompli|cul[ -]de[ -]sac|tour de force|par excellence|joie de vivre|savoir[ -]faire|bruit de galop|maladie de roger)(?=$|[^${LETTER}])`,
  "gi"
);

/** Accented words English medical text legitimately contains (eponyms, loanwords). */
const ACCENTED_ENGLISH = new Set([
  "barré", "ménière", "ménétrier", "behçet", "chédiak", "séquard", "clérambault", "débridement", "râle", "râles", "naïve", "naïveté", "café",
  "protégé", "fiancé", "cliché", "ménard", "lasègue",
]);

/** French medical abbreviations English never uses (HTA = hypertension, IEC = ACE inhibitor…): left in an English text, they are French. */
const FRENCH_ABBREVIATIONS = new Set([
  "HTA", "HTAP", "IEC", "AVC", "AIT", "IDM", "DFG", "IMC", "MAPA", "HVG", "SRAA", "TVP", "MTEV", "NFS", "IRC", "IRA", "BPCO", "AINS", "ECBU",
  "OAP", "AOMI", "IRM", "HBPM", "AVK", "VIH", "SIDA", "VHB", "VHC", "SDRA", "CIVD", "ACFA", "BAV", "VGM", "CCMH", "TCMH", "IVG",
]);

/** French grammatical words. "a", "on", "son", "plus", "car", "sera", "non", "mal", "y" are left out: English uses them too. */
const FRENCH_FUNCTION_WORDS = new Set([
  "le", "la", "les", "des", "du", "de", "un", "une", "est", "sont", "et", "ou", "où", "au", "aux", "ce", "cet", "cette", "ces", "il", "elle",
  "ils", "elles", "nous", "vous", "ne", "pas", "mais", "donc", "ni", "dans", "avec", "sans", "sous", "sur", "entre", "vers", "chez", "par",
  "pour", "selon", "lors", "puis", "tout", "toute", "tous", "toutes", "très", "aussi", "comme", "même", "après", "avant", "quand", "lorsque",
  "alors", "ainsi", "dont", "cela", "ceci", "celle", "celui", "ceux", "leur", "leurs", "sa", "ses", "se", "qui", "que", "quoi", "quel",
  "quelle", "quels", "quelles", "être", "été", "avoir", "fait", "faut", "peut", "doit", "était", "soit", "lui", "en", "à", "ça", "déjà",
  "encore", "toujours", "jamais", "plusieurs", "chaque", "peu", "moins", "trop", "bien", "si", "ont", "aucun", "aucune", "certains",
  "certaines", "quelques", "beaucoup", "parmi", "durant", "malgré", "cependant", "toutefois", "pourtant", "parce", "pourquoi", "combien",
]);

/** English grammatical words, matched case-insensitively. */
const ENGLISH_FUNCTION_WORDS = new Set([
  "the", "and", "of", "to", "in", "is", "are", "was", "were", "be", "been", "being", "with", "for", "by", "from", "at", "as", "or", "not",
  "this", "that", "these", "those", "it", "its", "which", "who", "whom", "whose", "what", "when", "where", "why", "how", "than", "then",
  "there", "their", "they", "them", "he", "she", "his", "her", "we", "our", "you", "your", "has", "have", "had", "do", "does", "did", "can",
  "could", "may", "might", "must", "should", "would", "will", "shall", "into", "onto", "about", "after", "before", "because", "but", "if",
  "so", "such", "each", "every", "both", "only", "also", "more", "most", "less", "least", "very", "all", "any", "some", "other", "between",
  "during", "without", "within", "under", "over", "while", "until", "upon", "no", "yes", "own", "same", "an",
]);

/**
 * Common French words of medical text that are not English words (compared
 * without accents). Accented forms are caught by the accent rule anyway.
 */
const FRENCH_LEXICON = new Set([
  "traitement", "traitements", "maladie", "maladies", "douleur", "douleurs", "bilan", "bilans", "suivi", "signes", "alarme", "risque",
  "risques", "rappel", "formes", "forme", "enjeux", "stades", "stade", "particulier", "particuliers", "particuliere", "particulieres",
  "examen", "examens", "imagerie", "biologie", "histologie", "pronostic", "cardiaque", "cardiaques", "sanguin", "sanguins", "coeur",
  "foie", "poumon", "poumons", "cerveau", "peau", "homme", "hommes", "enfant", "enfants", "nourrisson", "jour", "jours", "semaine",
  "semaines", "mois", "heure", "heures", "fois", "souvent", "parfois", "rarement", "depuis", "insuffisance", "infarctus", "myocarde",
  "vaisseaux", "glucides", "lipides", "insuline", "estomac", "intestin", "selles", "toux", "vomissements", "amaigrissement", "vertiges",
  "essoufflement", "choc", "mesure", "mesures", "seuil", "seuils", "posologie", "voie", "orale", "objectif", "objectifs", "cible", "cibles",
  "effets", "contre", "sel", "alcool", "tabac", "exercice", "surpoids", "sommeil", "nuit", "matin", "soir", "debout", "assis", "jambe",
  "jambes", "patiente", "patientes", "malade", "malades", "medecin", "medecins", "hopital", "urgence", "urgences", "grossesse",
  "accouchement", "poids", "taille", "derniere", "autre", "autres", "essentiel", "regles", "regle", "piege", "pieges", "etape", "etapes",
  "eviter", "majeur", "majeure", "majeurs", "majeures", "mineur", "mineure", "aigu", "aigue", "aigus", "aigues", "iatrogene", "iatrogenes",
  "severite", "permet", "entraine", "provoque", "augmente", "diminue", "favorise", "associe", "associee", "associes", "associees", "eleve",
  "elevee", "eleves", "elevees", "faible", "faibles", "leger", "legere", "legers", "legeres", "haut", "haute", "hauts", "hautes", "basse",
  "basses", "ensuite", "enfin", "notamment", "surtout", "egalement", "afin", "partir", "sinon", "voire", "environ", "chirurgie", "embolie",
  "etat", "atteinte", "atteint", "sujet", "sujets", "agee", "agees", "annee", "annees", "deuxieme", "troisieme", "apres", "tres", "deja",
  "etre", "fievre", "cephalees", "nausees", "diarrhee", "dyspnee", "asthenie", "oedeme", "symptome", "symptomes", "pression", "artere",
  "arteres", "arteriel", "arterielle", "veine", "veines", "rouges", "blancs", "plaquettes", "taux", "uree", "ponction",
  "prelevement", "resultat", "resultats", "normale", "normales", "anormal", "anormale", "positif", "negatif", "efficace", "efficacite",
  "rapide", "lente", "progressif", "brutale", "frequente", "frequentes", "rares", "moderee", "moyen", "moyenne", "importante",
  "importants", "importantes", "principale", "prise", "puisque", "voici", "etaient", "peuvent", "doivent", "avons", "avez", "sommes",
  "bebe", "nouveau", "jeune", "jeunes", "vieux", "mort", "deces", "cours", "chapitre", "partie", "parties",
  "sommaire", "recapitulatif", "histoire", "secondes", "astuce", "idee", "cle", "cles", "conduite", "tenir",
  "cochez", "reponse", "reponses", "juste", "justes", "fausse", "fausses", "vrai", "faux",
  "pourquoi", "automesure", "automesures", "hypertendu", "hypertendus", "hypertendue", "hypertendues", "tensionnel", "tensionnels",
  "surestimation", "ordonnance", "ordonnances", "jeun",
]);

/** English words with a French-looking ending. */
const SUFFIX_EXCEPTIONS = new Set([
  "technique", "techniques", "unique", "oblique", "obliques", "critique", "critiques", "physique", "physiques", "antique", "antiques",
  "boutique", "boutiques", "clique", "cliques", "mystique", "communique", "communiques", "applique", "pique", "amateur", "amateurs",
  "chauffeur", "chauffeurs", "entrepreneur", "entrepreneurs", "connoisseur", "connoisseurs", "saboteur", "liqueur", "liqueurs", "masseur",
  "masseurs", "voyeur", "grandeur", "provocateur", "raconteur", "restaurateur", "hauteur", "poseur", "secateurs", "rongeur", "rongeurs",
  "questionnaire", "questionnaires", "millionaire", "millionaires", "solitaire", "doctrinaire", "debonaire", "repertoire", "repertoires",
  "armoire", "armoires", "memoire", "memoires", "conservatoire", "moire", "bureaux", "chateaux", "plateaux", "tableaux", "beaux",
  "trousseaux", "organelle", "organelles", "micelle", "micelles", "gazelle", "gazelles", "nacelle", "nacelles", "bagatelle", "chanterelle",
  "chanterelles", "masseuse", "masseuses", "chartreuse", "chanteuse", "motifs", "coifs", "calorie", "prairie", "lingerie", "menagerie",
  "camaraderie", "reverie", "coterie", "sortie", "zombie", "cookie", "brownie", "smoothie", "hoodie", "goalie", "rookie", "birdie",
  "auntie", "boogie", "bougie", "valkyrie", "magpie", "selfie", "yuppie", "hippie", "junkie", "techie", "veggie", "bookie", "collie",
  "sweetie", "freebie", "foodie", "newbie", "oldie", "rotisserie", "charcuterie", "patisserie", "brasserie", "kiddie", "nightie",
  "budgie", "townie", "wheelie", "walkie", "talkie", "doggie", "laddie", "lassie", "pinkie", "quickie", "stymie", "cowrie", "eyrie",
]);

const FRENCH_SUFFIX_RE = /(?:iques?|ismes?|istes?|eux|euses?|eurs?|aires?|oires?|aux|elles?|[^f]ifs)$/;

function stripAccents(word: string): string {
  return word.replace(/œ/g, "oe").normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function hasFrenchSuffix(plain: string): boolean {
  if (plain.length < 5 || SUFFIX_EXCEPTIONS.has(plain)) return false;
  return FRENCH_SUFFIX_RE.test(plain) || (plain.length >= 6 && plain.endsWith("ie"));
}

const PARTICLES = new Set(["de", "du", "des", "la", "le"]);

/** True when this fragment of a line (a sentence, a label, a table cell…) contains French. */
function chunkIsFrench(rawChunk: string): boolean {
  let chunk = rawChunk.replace(LOAN_PHRASES_RE, "$1 ");
  const letters = chunk.replace(NON_LETTER_RE, "");
  if (letters.length < 2) return false;
  // An all-capitals heading (« DÉFINITION ET ENJEUX ») is read in lower case.
  const upper = letters.replace(/[^A-ZÀ-ÖØ-ÞŒ]/g, "").length;
  if (upper / letters.length > 0.6 && chunk.trim().split(/\s+/).length >= 2) chunk = chunk.toLowerCase();

  const tokens = chunk.match(WORD_RE) ?? [];
  let strong = ELISION_RE.test(chunk) ? 1 : 0;
  let weak = 0;
  let english = 0;
  tokens.forEach((token, index) => {
    const lower = token.toLowerCase();
    // Abbreviations (ECG, VRAI) are never counted, except the French-only ones (HTA, IEC, AVC…).
    if (token.length > 1 && token === token.toUpperCase()) {
      if (FRENCH_ABBREVIATIONS.has(token)) strong++;
      return;
    }
    const capitalized = token[0] !== lower[0];
    if (ENGLISH_FUNCTION_WORDS.has(lower)) {
      english++;
      return;
    }
    // A capitalized word inside a fragment is a proper noun (eponym, name) in both languages.
    if (capitalized && index > 0) return;
    if (FRENCH_ACCENT_RE.test(token) && !ACCENTED_ENGLISH.has(lower)) strong++;
    if (FRENCH_FUNCTION_WORDS.has(lower)) {
      // « de Quervain », « la Peyronie » : an eponym's particle, not French grammar.
      const next = tokens[index + 1];
      if (PARTICLES.has(lower) && next && next[0] !== next[0].toLowerCase()) return;
      if (lower.length > 2 || !capitalized) weak++;
      return;
    }
    const plain = stripAccents(lower);
    if (FRENCH_LEXICON.has(plain) || hasFrenchSuffix(plain)) strong++;
  });
  if (strong > 0) return true;
  if (weak === 0) return false;
  return tokens.length <= 6 ? english === 0 : weak >= 2 && weak > english;
}

/** Number of French fragments in a text (0 = clean English). Arabic lines are never counted. */
export function frenchFragmentCount(text: string): number {
  let count = 0;
  for (const line of text.split("\n")) {
    if (!line.trim() || ARABIC_RE.test(line)) continue;
    for (const chunk of line.split(CHUNK_SPLIT_RE)) {
      if (chunkIsFrench(chunk)) count++;
    }
  }
  return count;
}

// ─── 3b. repair ────────────────────────────────────────────────────────────

/** Translates French (or mixed) fragments to English, one output per input, same order. */
export type FrenchTranslator = (items: string[], timeoutMs: number) => Promise<string[]>;

type UnitKind = "line" | "mermaid" | "verbatim";
interface Unit {
  kind: UnitKind;
  text: string;
}

/** A Markdown/plain string as lines, fenced code blocks kept whole. */
function splitUnits(text: string): Unit[] {
  const lines = text.split("\n");
  const units: Unit[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^\s*```/.test(line)) {
      let end = index + 1;
      while (end < lines.length && !/^\s*```/.test(lines[end])) end++;
      units.push({ kind: /^\s*```\s*mermaid/i.test(line) ? "mermaid" : "verbatim", text: lines.slice(index, Math.min(end + 1, lines.length)).join("\n") });
      index = end;
      continue;
    }
    // FreeMedImage tags and the Arabic summary line are never touched.
    units.push({ kind: line.includes("<FreeMedImage") || ARABIC_RE.test(line) ? "verbatim" : "line", text: line });
  }
  return units;
}

/** French quotation marks read as French in an English text: « x » becomes “x” (Arabic lines, code and diagrams untouched). */
function withEnglishQuotes(unit: Unit): Unit {
  if (unit.kind !== "line" || !/[«»]/.test(unit.text)) return unit;
  return { kind: unit.kind, text: unit.text.replace(/«\s*/g, "“").replace(/\s*»/g, "”") };
}

/** An English Markdown text with « » made English quotes, nothing else changed (no model call). */
export function englishQuotes(markdown: string): string {
  return /[«»]/.test(markdown) ? splitUnits(markdown).map(withEnglishQuotes).map((unit) => unit.text).join("\n") : markdown;
}

/** The human-readable labels of a Mermaid block: node texts, edge labels, subgraph titles. */
function mermaidLabels(block: string): string {
  const labels: string[] = [];
  for (const match of block.matchAll(/\[([^\]\n]+)\]|\(([^)\n]+)\)|\{([^}\n]+)\}|\|([^|\n]+)\||"([^"\n]+)"/g)) {
    labels.push(match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5] ?? "");
  }
  for (const match of block.matchAll(/^\s*(?:subgraph|title|section)\s+(.+)$/gm)) labels.push(match[1]);
  return labels.join("\n");
}

/** A Mermaid block with every label emptied: a translation must keep it identical. */
function mermaidSkeleton(block: string): string {
  return block
    .replace(/"[^"\n]*"/g, '""')
    .replace(/\[[^\]\n]*\]/g, "[]")
    .replace(/\([^)\n]*\)/g, "()")
    .replace(/\{[^}\n]*\}/g, "{}")
    .replace(/\|[^|\n]*\|/g, "||")
    .replace(/^(\s*(?:subgraph|title|section))\s+.+$/gm, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function unitIsFrench(unit: Unit): boolean {
  if (unit.kind === "verbatim") return false;
  return frenchFragmentCount(unit.kind === "mermaid" ? mermaidLabels(unit.text) : unit.text) > 0;
}

const MARKDOWN_PREFIX_RE = /^\s*(?:#{1,6}\s+|>\s*|[-*+•]\s+|\d{1,3}[.)-]\s+)*/;
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/gu;

function countOf(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

function sortedMatches(text: string, pattern: RegExp): string {
  return (text.match(pattern) ?? []).sort().join(",");
}

/** A translation is kept only when it keeps the line's structure and numbers and is less French than the original. */
function acceptTranslation(unit: Unit, translated: unknown): translated is string {
  if (typeof translated !== "string" || !translated.trim()) return false;
  const original = unit.text;
  if (unit.kind === "mermaid") {
    return mermaidSkeleton(translated) === mermaidSkeleton(original) && frenchFragmentCount(mermaidLabels(translated)) < frenchFragmentCount(mermaidLabels(original));
  }
  if (translated.includes("\n") !== original.includes("\n")) return false;
  const ratio = translated.length / Math.max(1, original.length);
  if (original.length >= 40 ? ratio < 0.4 || ratio > 2.5 : translated.length > Math.max(80, original.length * 4)) return false;
  if ((original.match(MARKDOWN_PREFIX_RE)?.[0] ?? "").replace(/\s+/g, "") !== (translated.match(MARKDOWN_PREFIX_RE)?.[0] ?? "").replace(/\s+/g, "")) return false;
  if (countOf(original, /\|/g) !== countOf(translated, /\|/g)) return false;
  if (countOf(original, /\*\*/g) % 2 !== countOf(translated, /\*\*/g) % 2) return false;
  if (sortedMatches(original, EMOJI_RE) !== sortedMatches(translated, EMOJI_RE)) return false;
  // Every number of the original (doses, thresholds) must still be there.
  const numbers: string[] = [...(translated.match(/\d+/g) ?? [])];
  for (const number of original.match(/\d+/g) ?? []) {
    const at = numbers.indexOf(number);
    if (at === -1) return false;
    numbers.splice(at, 1);
  }
  return frenchFragmentCount(translated) < frenchFragmentCount(original);
}

/** Below this, a translation call cannot finish: the repair is skipped (fail-open). */
const MIN_REPAIR_MS = 8_000;
/** One translation call never waits longer than this. */
const MAX_REPAIR_CALL_MS = 60_000;
const BATCH_CHARS = 5_000;
const BATCH_ITEMS = 40;
/** A pathological answer (almost all French) is repaired up to this much text; anything left stays as generated. */
const MAX_REPAIR_CHARS = 60_000;

export interface RepairOptions {
  translate: FrenchTranslator;
  /** Epoch ms: no translation call starts after it, and every call ends before it. */
  deadlineAt: number;
  /** Log prefix, e.g. "[studio/generate:resume]". */
  label: string;
}

/** Translates the French units (deduplicated, batched, in parallel) and returns the accepted translations. */
async function translateUnits(units: Unit[], options: RepairOptions): Promise<Map<string, string>> {
  const accepted = new Map<string, string>();
  const unique: Unit[] = [];
  const seen = new Set<string>();
  let chars = 0;
  for (const unit of units) {
    if (seen.has(unit.text) || chars + unit.text.length > MAX_REPAIR_CHARS) continue;
    seen.add(unit.text);
    unique.push(unit);
    chars += unit.text.length;
  }
  const remaining = options.deadlineAt - Date.now();
  if (unique.length === 0 || remaining < MIN_REPAIR_MS) {
    if (unique.length > 0) console.warn(`${options.label} Anglais : ${unique.length} passage(s) en français, plus assez de temps pour les traduire.`);
    return accepted;
  }

  const batches: Unit[][] = [];
  let current: Unit[] = [];
  let currentChars = 0;
  for (const unit of unique) {
    if (current.length > 0 && (currentChars + unit.text.length > BATCH_CHARS || current.length >= BATCH_ITEMS)) {
      batches.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(unit);
    currentChars += unit.text.length;
  }
  if (current.length > 0) batches.push(current);

  const timeoutMs = Math.min(remaining, MAX_REPAIR_CALL_MS);
  const results = await Promise.allSettled(batches.map((batch) => options.translate(batch.map((unit) => unit.text), timeoutMs)));
  results.forEach((result, batchIndex) => {
    if (result.status === "rejected") {
      console.warn(`${options.label} Anglais : traduction d'un lot échouée (texte d'origine conservé) :`, result.reason instanceof Error ? result.reason.message : result.reason);
      return;
    }
    batches[batchIndex].forEach((unit, index) => {
      const translated = result.value[index];
      if (acceptTranslation(unit, translated)) accepted.set(unit.text, translated);
    });
  });
  console.warn(`${options.label} Anglais : ${unique.length} passage(s) en français détecté(s), ${accepted.size} traduit(s).`);
  return accepted;
}

function rebuild(units: Unit[], translations: Map<string, string>): string {
  return units.map((unit) => translations.get(unit.text) ?? unit.text).join("\n");
}

/** English Markdown with every French line translated and « » made English quotes (fail-open: the rest unchanged when nothing could be fixed). */
export async function repairFrenchInMarkdown(markdown: string, options: RepairOptions): Promise<string> {
  try {
    const units = splitUnits(markdown).map(withEnglishQuotes);
    const french = units.filter(unitIsFrench);
    const translations = french.length === 0 ? new Map<string, string>() : await translateUnits(french, options);
    return rebuild(units, translations);
  } catch (error) {
    console.warn(`${options.label} Anglais : réparation ignorée :`, error instanceof Error ? error.message : error);
    return markdown;
  }
}

type JsonContainer = Record<string, unknown> | unknown[];
interface StringSlot {
  container: JsonContainer;
  key: string | number;
  units: Unit[];
}

function collectSlots(value: unknown, skipKeys: ReadonlySet<string>, slots: StringSlot[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      if (typeof item === "string") slots.push({ container: value, key: index, units: splitUnits(item) });
      else collectSlots(item, skipKeys, slots);
    });
    return;
  }
  if (!value || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  for (const [key, item] of Object.entries(record)) {
    if (skipKeys.has(key)) continue;
    if (typeof item === "string") slots.push({ container: record, key, units: splitUnits(item) });
    else collectSlots(item, skipKeys, slots);
  }
}

/**
 * The same JSON value with every French line of its human-readable strings
 * translated. `skipKeys`: keys holding codes, never text (enums, ids, answer
 * letters) — never inspected. « » become English quotes. Returns the
 * ORIGINAL value when there is nothing to change or nothing could be fixed;
 * never throws.
 */
export async function repairFrenchInJson<T>(value: T, options: RepairOptions & { skipKeys?: readonly string[] }): Promise<T> {
  try {
    const copy = JSON.parse(JSON.stringify(value)) as T;
    const slots: StringSlot[] = [];
    collectSlots(copy, new Set(options.skipKeys ?? []), slots);
    let quoted = false;
    for (const slot of slots) {
      slot.units = slot.units.map((unit) => {
        const english = withEnglishQuotes(unit);
        if (english !== unit) quoted = true;
        return english;
      });
    }
    const french = slots.flatMap((slot) => slot.units.filter(unitIsFrench));
    const translations = french.length === 0 ? new Map<string, string>() : await translateUnits(french, options);
    if (translations.size === 0 && !quoted) return value;
    for (const slot of slots) {
      const rebuilt = rebuild(slot.units, translations);
      if (Array.isArray(slot.container)) slot.container[slot.key as number] = rebuilt;
      else slot.container[slot.key as string] = rebuilt;
    }
    return copy;
  } catch (error) {
    console.warn(`${options.label} Anglais : réparation ignorée :`, error instanceof Error ? error.message : error);
    return value;
  }
}

// ─── 3c. translators (the models each pipeline already uses) ──────────────

const TRANSLATOR_SYSTEM_PROMPT = `You are a professional medical translator. You receive a JSON object {"items": [...]}: each item is one line or fragment of an English medical study document that still contains French (a whole sentence, a heading, a label, or a few words).
Rewrite each item entirely in natural, precise English, the way a native English-speaking professor of medicine writes:
- Translate every French word. Keep the meaning and every fact, number, unit, dose and threshold exactly; never add, remove or summarize anything.
- Keep the formatting exactly: Markdown markers (#, -, *, **, >, |, numbered lists), emojis, arrows, symbols and their positions. Inside a Mermaid diagram translate only the label texts, never the syntax.
- Standard English medical terms and abbreviations (hypertension not HTA, BP not PA or TA, ACE inhibitor not IEC, ARB not ARA2, stroke not AVC, MI not IDM, GFR not DFG, BMI not IMC, ABPM not MAPA, LVH not HVG, RAAS not SRAA, CBC not NFS, CKD not IRC, COPD not BPCO) and a decimal point (3.5, not 3,5).
- When an item names or quotes a French term (« in French it is called … », or an English term followed by its French name or French abbreviation in brackets), rewrite it so that no French remains: drop the French term, keep the English.
- Leave proper names, Arabic text, code and anything already in English unchanged.
Answer with ONLY the JSON object {"items": [...]}: exactly as many strings as you received, in the same order.`;

function translatorMessages(items: string[]): ChatMessageInput[] {
  return [
    { role: "system", content: TRANSLATOR_SYSTEM_PROMPT },
    { role: "user", content: JSON.stringify({ items }) },
  ];
}

function translatorMaxTokens(items: string[]): number {
  const chars = items.reduce((sum, item) => sum + item.length, 0);
  return Math.min(8_000, Math.ceil(chars / 2.2) + 400);
}

function parseTranslatorAnswer(raw: string, expected: number): string[] {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("réponse de traduction sans JSON.");
  const items = (JSON.parse(raw.slice(start, end + 1)) as { items?: unknown }).items;
  if (!Array.isArray(items) || items.length !== expected) throw new Error("réponse de traduction incomplète.");
  return items.map((item) => (typeof item === "string" ? item : ""));
}

/** Studio / Lab: the fast model first, the Studio model when it fails. */
export function openRouterTranslator(): FrenchTranslator {
  return async (items, timeoutMs) => {
    const deadlineAt = Date.now() + timeoutMs;
    const messages = translatorMessages(items);
    let lastError: unknown = new Error("traduction impossible.");
    for (const model of [FLASHCARD_MODEL, STUDIO_MODEL]) {
      const remaining = deadlineAt - Date.now();
      if (remaining < MIN_REPAIR_MS) break;
      try {
        const raw = await callOpenRouter(messages, {
          model,
          maxTokens: translatorMaxTokens(items),
          temperature: 0.1,
          timeoutMs: remaining,
          bypassMock: true,
          providerSort: "throughput",
        });
        return parseTranslatorAnswer(raw, items.length);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  };
}

/** Explication: the same DeepSeek model that wrote the lesson. */
export function deepSeekTranslator(): FrenchTranslator {
  return async (items, timeoutMs) => {
    const raw = await callDeepSeek(translatorMessages(items), {
      model: EXPLICATION_MODEL,
      maxTokens: translatorMaxTokens(items),
      thinking: false,
      temperature: 0.1,
      timeoutMs,
      jsonOutput: true,
    });
    return parseTranslatorAnswer(raw, items.length);
  };
}
