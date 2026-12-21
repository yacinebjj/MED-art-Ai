/**
 * The subjects of a finished Copilot reply, for its topic pictures
 * (components/assistant/TopicImages.tsx, lib/medical-topic-images.ts) — the
 * same way in both Copilots, from the reply's first TOPIC_WINDOW characters
 * (so a reply still streaming gives the same answer once it is that long,
 * and its pictures can be asked for early), in order of trust:
 *   1. its first heading that names a subject (not « Définition »),
 *   2. the student's question, its request words taken off — only when the
 *      reply names it in the same words: the student's own wording (darja,
 *      arabizi, typos, personal context) is never searched,
 *   3. its first bolded terms.
 * Each is cleaned of decoration (« en un coup d'œil », « c'est quoi ? »,
 * emojis…) — the encyclopedia's search wants every word to match. Null when
 * the reply is not a medical explanation worth illustrating: too short, or a
 * QCM, flashcards or a clinical case (a picture could give the answer away).
 */

export interface ReplyImageTopic {
  /** Subjects to try, best first (at most MAX_CANDIDATES), each 1–8 words. */
  candidates: string[];
  lang: "fr" | "en" | "ar";
}

const MIN_REPLY_CHARS = 400;
export const TOPIC_WINDOW = 1500;
const MAX_CANDIDATES = 4;
const MAX_TOPIC_CHARS = 80;
const MAX_TOPIC_WORDS = 8;
const HEADINGS_READ = 5;
const BOLD_TERMS = 2;

/** Section names: alone (or joined by « et », « , »…), they name no subject. Compared without accents, lowercased. */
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
  "histology", "physiology", "imaging", "prognosis", "risk factors", "example", "examples", "tips", "note", "role", "fonction", "fonctions",
  "types", "stades", "examen", "examens", "cours", "fiche", "merci", "bonjour",
  "تعريف", "مقدمة", "الخلاصة", "ملخص", "الأسباب", "الأعراض", "التشخيص", "العلاج", "المضاعفات", "الفيزيولوجيا المرضية",
]);

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu;
const ARABIC = /[؀-ۿ]/;
const LETTER = /[A-Za-zÀ-ɏ؀-ۿ]/;
const WORD_BREAK = /[^a-z0-9À-ɏ؀-ۿ]+/;
/** Decoration around a subject, anywhere in a heading or a question. */
const FILLER =
  /\b(?:en un coup d['’](?:oe|œ)il|en bref|en r[ée]sum[ée]|en d[ée]tails?|en pratique|en profondeur|simplement|clairement|facilement|rapidement|expliqu(?:é|ée|és|ées)(?: simplement)?|d[ée]crypt(?:é|ée|és|ées)|pour les nuls|de a [àa] z|les bases|l['’]essentiel|tout comprendre|tout savoir(?: sur)?|ce qu['’]il faut (?:savoir|retenir)|vue d['’]ensemble|c['’]est quoi|qu['’]est[- ]ce que c['’]est|in a nutshell|explained|made simple|at a glance|the basics|stp|svp|s['’]il (?:te|vous) pla[iî]t|please)\b/gi;
const LEAD_PHRASE =
  /^(?:qu['’]est[- ]ce (?:que|qu['’])\s*|comprendre\s+|focus(?: sur)?\s*:?\s*|zoom sur\s+|cours(?: sur| de)?\s*:?\s+|fiche(?: de r[ée]vision)?\s*:?\s+|explication(?:s)?(?: de la| de l['’]| des| du| de| d['’])?\s+|introduction (?:à|a|au|aux)\s+|r[ée]sum[ée] (?:de la|de l['’]|des|du|de|sur)\s+|synth[èe]se (?:de la|de l['’]|des|du|de|sur)\s+|what (?:is|are)\s+|understanding\s+|overview of\s+|introduction to\s+)/i;
/** A question's request words: « explique-moi », « c'est quoi », « peux-tu me parler de »… */
const REQUEST =
  /^(?:(?:alors|bon|ok|salut|bonjour|stp|svp)[\s,!]+)*(?:(?:est[- ]ce que\s+)?(?:tu\s+)?(?:peux|pourrais|pouvez|pourriez)[- ](?:tu|vous)\s+(?:me\s+|nous\s+)?)?(?:m['’]expliquer|nous expliquer|expliquer|explique(?:[- ](?:moi|nous))?|expliquez(?:[- ](?:moi|nous))?|d[ée]cris(?:[- ]moi)?|d[ée]crire|d[ée]finis|d[ée]finir|parle(?:[- ](?:moi|nous))?\s+(?:de la|de l['’]|des|du|de|d['’])|parler\s+(?:de la|de l['’]|des|du|de|d['’])|donne(?:[- ](?:moi|nous))?|fais(?:[- ](?:moi|nous))?|faire|r[ée]sume(?:[- ]moi)?|r[ée]sumer|c['’]est quoi|qu['’]est[- ]ce (?:que|qu['’])|quels?\s+(?:sont|est)|quelles?\s+(?:sont|est)|comment\s+(?:fonctionne|marche|se (?:fait|forme|d[ée]veloppe)|on (?:traite|diagnostique)|traiter|diagnostiquer)|pourquoi|what\s+(?:is|are)|explain|describe|tell me about|give me)\s*/i;
/** « un cours sur », « une fiche de »… */
const FORMAT = /^(?:une?\s+)?(?:cours|r[ée]sum[ée]|sch[ée]ma|fiche|point|explication|synth[èe]se|topo)\s+(?:sur|de la|de l['’]|des|du|de|d['’])\s*/i;
/** « les signes de », « le traitement du »…: the subject is what follows. */
const ASPECT =
  /^(?:(?:les?|la|l['’])\s*)?(?:signes?(?:\s+cliniques)?|sympt[oô]mes?|causes?|traitements?|prise en charge|physiopathologie|m[ée]canismes?|d[ée]finition|diagnostic|complications?|[ée]tiologies?|anatomie|histologie|physiologie|r[ôo]le|fonctions?|classification|stades?|types?|facteurs de risque|examens?|bilan|[ée]pid[ée]miologie)\s+(?:de la|de l['’]|des|du|de|d['’])\s*/i;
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

/** Markdown and decoration out: the words a heading, a bolded term or a question says. */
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

/** A piece of text as a search subject, or null (too long, too short, only a section name). */
function asSubject(piece: string): string | null {
  const topic = piece
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(FILLER, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(LEAD_PHRASE, "")
    .replace(ARTICLE, "")
    .replace(/^[\s,;:–—-]+|[\s?!.,;:…–—-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const words = topic.split(" ").filter(Boolean);
  return topic.length >= 3 && topic.length <= MAX_TOPIC_CHARS && words.length <= MAX_TOPIC_WORDS && LETTER.test(topic) && !isGeneric(topic) ? topic : null;
}

/** The subject a heading or bolded term names, or null. */
function subjectOf(raw: string): string | null {
  const text = plain(raw).replace(NUMBERING, "");
  for (const piece of text.split(/\s*[:—–|]\s*|\s+-\s+/)) {
    if (!piece || isGeneric(piece)) continue;
    const topic = asSubject(piece);
    if (topic) return topic;
  }
  return null;
}

/** The subject of the student's question, or null (a follow-up like « et le traitement ? » names none). */
function questionSubject(question: string): string | null {
  let text = plain(question.split("\n").find((line) => LETTER.test(line) && !/^[📎🎧]/u.test(line.trim())) ?? "");
  for (let pass = 0; pass < 3; pass++) {
    const next = text.replace(REQUEST, "").replace(FORMAT, "").replace(ASPECT, "").replace(ARTICLE, "").replace(FILLER, " ").replace(/\s+/g, " ").trim();
    if (next === text) break;
    text = next;
  }
  return asSubject(text);
}

/** `subject` when every word of it (3 letters or more) is in the reply too, else null. */
function namedByReply(subject: string | null, reply: string): string | null {
  if (!subject) return null;
  const said = new Set(normalized(plain(reply)).split(WORD_BREAK));
  const words = normalized(subject).split(WORD_BREAK).filter((word) => word.length >= 3);
  return words.length > 0 && words.every((word) => said.has(word)) ? subject : null;
}

function looksLikeExercise(text: string): boolean {
  const head = text.slice(0, 400);
  if (/\b(?:cas clinique|clinical case|vignette clinique)\b/i.test(head)) return true;
  if (/\b(?:recto|verso|flash-?cards?)\b/i.test(text)) return true;
  const options = text.match(/^\s*(?:[-*]\s+)?(?:\*\*)?\(?[A-E][).](?:\*\*)?\s/gm)?.length ?? 0;
  return options >= 4 && /\b(?:r[ée]ponses?|corrig[ée]s?|answers?|correct)\b/i.test(text);
}

function replyLanguage(subject: string, text: string): ReplyImageTopic["lang"] {
  if (ARABIC.test(subject)) return "ar";
  const sample = text.slice(0, 2000);
  const french = sample.match(/\b(?:le|la|les|des|est|une|du|dans|pour|qui|avec|sont)\b/gi)?.length ?? 0;
  const english = sample.match(/\b(?:the|is|are|and|of|with|which|that|this|for)\b/gi)?.length ?? 0;
  return english > french * 1.2 ? "en" : "fr";
}

export function replyImageTopic(markdown: string, question?: string | null): ReplyImageTopic | null {
  const text = markdown.replace(/```[\s\S]*?(?:```|$)/g, " ").replace(/<svg[\s\S]*?(?:<\/svg>|$)/gi, " ");
  if (plain(text).length < MIN_REPLY_CHARS || looksLikeExercise(text)) return null;
  const head = text.slice(0, TOPIC_WINDOW);

  const found: (string | null)[] = [];
  const headings = head.match(/^#{1,4}[ \t]+.+$/gm) ?? [];
  let heading: string | null = null;
  for (const line of headings.slice(0, HEADINGS_READ)) {
    heading = subjectOf(line.replace(/^#{1,4}[ \t]+/, "").replace(/[ \t]#+[ \t]*$/, ""));
    if (heading) break;
  }
  found.push(heading, question ? namedByReply(questionSubject(question), head) : null);
  const bold = /\*\*([^*\n]{3,90})\*\*/g;
  let terms = 0;
  for (let match = bold.exec(head); match && terms < BOLD_TERMS; match = bold.exec(head)) {
    if (match[1].split(/\s+/).filter(Boolean).length > 6) continue;
    const term = subjectOf(match[1]);
    if (term) {
      found.push(term);
      terms++;
    }
  }

  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const subject of found) {
    const key = subject ? normalized(subject) : "";
    if (!subject || seen.has(key)) continue;
    seen.add(key);
    candidates.push(subject);
    if (candidates.length === MAX_CANDIDATES) break;
  }
  return candidates.length > 0 ? { candidates, lang: replyLanguage(candidates[0], text) } : null;
}
