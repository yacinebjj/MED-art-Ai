/**
 * The subject of a finished Copilot reply, for its topic pictures
 * (components/assistant/TopicImages.tsx, lib/medical-topic-images.ts) — read
 * from the reply itself, the same way in both Copilots: its first heading
 * that names a subject (not a section name like « Définition » or
 * « Traitement »), else its first bolded term. Null when the reply is not a
 * medical explanation worth illustrating: too short, or a QCM, flashcards or
 * a clinical case (a picture could give the answer away).
 */

export interface ReplyImageTopic {
  topic: string;
  lang: "fr" | "en" | "ar";
}

const MIN_REPLY_CHARS = 400;
const MAX_TOPIC_CHARS = 80;
const MAX_TOPIC_WORDS = 8;
const HEADINGS_READ = 5;
const BOLD_WINDOW = 1500;

/** Section names: alone (or joined by « et », « , »…), a heading names no subject. Compared without accents, lowercased. */
const GENERIC = new Set([
  "definition", "definitions", "introduction", "intro", "resume", "synthese", "conclusion", "reponse", "reponses", "explication", "explications",
  "en bref", "point cle", "points cles", "a retenir", "l'essentiel", "essentiel", "vue d'ensemble", "generalites", "rappel", "rappels",
  "physiopathologie", "etiologie", "etiologies", "cause", "causes", "clinique", "signes cliniques", "signes", "symptomes", "diagnostic",
  "diagnostics", "diagnostic differentiel", "diagnostic positif", "traitement", "traitements", "prise en charge", "complications",
  "epidemiologie", "examens complementaires", "paraclinique", "bilan", "mecanisme", "mecanismes", "anatomie", "histologie", "physiologie",
  "imagerie", "tableau", "tableau recapitulatif", "recapitulatif", "schema", "schemas", "figure", "figures", "images", "references", "sources",
  "evolution", "pronostic", "prevention", "classification", "facteurs de risque", "memo", "mnemonique", "astuce", "astuces", "exemple",
  "exemples", "question", "questions", "conseil", "conseils", "pour aller plus loin", "en pratique", "a savoir", "le saviez-vous", "objectifs",
  "plan", "sommaire", "notes", "remarque", "remarques", "important", "attention", "recap", "overview", "summary", "key points", "in short",
  "answer", "explanation", "takeaways", "key takeaways", "bottom line", "pathophysiology", "etiology", "clinical features", "symptoms",
  "signs", "diagnosis", "differential diagnosis", "treatment", "management", "epidemiology", "mechanism", "mechanisms", "anatomy",
  "histology", "physiology", "imaging", "prognosis", "classification", "risk factors", "example", "examples", "tips", "note",
  "تعريف", "مقدمة", "الخلاصة", "ملخص", "الأسباب", "الأعراض", "التشخيص", "العلاج", "المضاعفات", "الفيزيولوجيا المرضية",
]);

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu;
const ARABIC = /[؀-ۿ]/;
const LETTER = /[A-Za-zÀ-ɏ؀-ۿ]/;
const LEAD_PHRASE =
  /^(?:qu['’]est[- ]ce (?:que|qu['’])\s*|comprendre\s+|tout savoir sur\s+|focus(?: sur)?\s*:?\s*|zoom sur\s+|cours(?: sur| de)?\s*:?\s+|fiche(?: de r[ée]vision)?\s*:?\s+|explication(?:s)?(?: de la| de l['’]| des| du| de| d['’])?\s+|introduction (?:à|a|au|aux)\s+|r[ée]sum[ée] (?:de la|de l['’]|des|du|de|sur)\s+|synth[èe]se (?:de la|de l['’]|des|du|de|sur)\s+|what (?:is|are)\s+|understanding\s+|overview of\s+|introduction to\s+)/i;
const ARTICLE = /^(?:l['’]|le\s+|la\s+|les\s+|un\s+|une\s+|des\s+|du\s+|de la\s+|de l['’]|the\s+|an?\s+)/i;
const NUMBERING = /^(?:(?:partie|part|section|chapitre|chapter)\s+\S+\s*[:.\-–—]?\s*|(?:\d{1,2}|[IVX]{1,4}|[A-H])[.)]\s+)/i;

function normalized(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function isGeneric(segment: string): boolean {
  const parts = normalized(segment)
    .replace(/[.!?:]+$/g, "")
    .split(/\s*(?:,|&|\/|\bet\b|\band\b|\bou\b|\bor\b|\+)\s*/)
    .filter(Boolean);
  return parts.length === 0 || parts.every((part) => GENERIC.has(part.replace(ARTICLE, "").trim()) || GENERIC.has(part));
}

/** Markdown and decoration out: the words a heading or a bolded term says. */
function plain(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~#>]+/g, " ")
    .replace(EMOJI, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The subject a heading or bolded term names, cleaned for a search, or null. */
function subjectOf(raw: string): string | null {
  const text = plain(raw).replace(NUMBERING, "");
  for (const piece of text.split(/\s*[:—–|]\s*|\s+-\s+/)) {
    if (!piece || isGeneric(piece)) continue;
    const topic = piece
      .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
      .replace(LEAD_PHRASE, "")
      .replace(ARTICLE, "")
      .replace(/[?!.,;…]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const words = topic.split(" ").filter(Boolean);
    if (topic.length >= 3 && topic.length <= MAX_TOPIC_CHARS && words.length <= MAX_TOPIC_WORDS && LETTER.test(topic) && !isGeneric(topic)) return topic;
  }
  return null;
}

function looksLikeExercise(text: string): boolean {
  const head = text.slice(0, 400);
  if (/\b(?:cas clinique|clinical case|vignette clinique)\b/i.test(head)) return true;
  if (/\b(?:recto|verso|flash-?cards?)\b/i.test(text)) return true;
  const options = text.match(/^\s*(?:[-*]\s+)?(?:\*\*)?\(?[A-E][).](?:\*\*)?\s/gm)?.length ?? 0;
  return options >= 4 && /\b(?:r[ée]ponses?|corrig[ée]s?|answers?|correct)\b/i.test(text);
}

function replyLanguage(topic: string, text: string): ReplyImageTopic["lang"] {
  if (ARABIC.test(topic)) return "ar";
  const sample = text.slice(0, 2000);
  const french = sample.match(/\b(?:le|la|les|des|est|une|du|dans|pour|qui|avec|sont)\b/gi)?.length ?? 0;
  const english = sample.match(/\b(?:the|is|are|and|of|with|which|that|this|for)\b/gi)?.length ?? 0;
  return english > french * 1.2 ? "en" : "fr";
}

export function replyImageTopic(markdown: string): ReplyImageTopic | null {
  const text = markdown.replace(/```[\s\S]*?(?:```|$)/g, " ").replace(/<svg[\s\S]*?(?:<\/svg>|$)/gi, " ");
  if (plain(text).length < MIN_REPLY_CHARS || looksLikeExercise(text)) return null;

  let topic: string | null = null;
  const headings = text.match(/^#{1,4}[ \t]+.+$/gm) ?? [];
  for (const heading of headings.slice(0, HEADINGS_READ)) {
    topic = subjectOf(heading.replace(/^#{1,4}[ \t]+/, "").replace(/[ \t]#+[ \t]*$/, ""));
    if (topic) break;
  }
  if (!topic) {
    const window = text.slice(0, BOLD_WINDOW);
    const bold = /\*\*([^*\n]{3,90})\*\*/g;
    for (let match = bold.exec(window); match && !topic; match = bold.exec(window)) {
      if (match[1].split(/\s+/).filter(Boolean).length <= 6) topic = subjectOf(match[1]);
    }
  }
  return topic ? { topic, lang: replyLanguage(topic, text) } : null;
}
