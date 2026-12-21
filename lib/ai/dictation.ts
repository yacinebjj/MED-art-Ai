import { frenchFragmentCount } from "@/lib/ai/english-guard";
import { transcribeWithFreeOmni } from "@/lib/ai/omni-routing";
import { PRIMARY_FREE_OMNI, transcribeAudioViaOpenRouter, type TranscriptionFormat } from "@/lib/ai/openrouter";
import { GEMINI_MODELS_URL, SAFETY_SETTINGS, geminiApiKey, geminiFreeApiKey, geminiPaidFallbackEnabled, logGeminiUsage } from "@/lib/ai/tableau/gemini-stream";
import { reserveFreeTierCapacity } from "@/lib/platform-spend-guard";
import { isSpokenLanguage, type SpokenLanguage } from "@/lib/voice/spoken-language";

/**
 * Voice dictation engine (/api/assistant/transcribe, both Copilots): one
 * short clip → the words exactly as spoken, and the language they were
 * spoken in — `dz` Algerian Darja, `ar` Standard Arabic, `fr`, `en` — which
 * the Copilot's reply is then locked to (copilotSpokenLanguageDirective,
 * lib/ai/copilot-brain.ts).
 *
 * Free first, billed keys only as a last resort:
 *  1. Gemini audio on the free Google AI Studio project (GEMINI_FREE_API_KEY):
 *     it hears Darja, Arabic, French and English natively, keeps the French or
 *     English medical terms said inside a Darja or Arabic sentence, and names
 *     the language itself (structured JSON output).
 *  2. The free multimodal OpenRouter model (PRIMARY_FREE_OMNI), on the
 *     platform's shared free-tier daily ceiling.
 *  3. A plan with a paid audio fallback only: Gemini on the billed key
 *     (GEMINI_API_KEY, unless GEMINI_PAID_FALLBACK=off), then Whisper.
 * The engines of 2 and Whisper name no language: it is read from the words
 * (detectSpokenLanguage). The clip stays in memory, for this request only.
 */

/** Models tried on each Gemini key, in order (DICTATION_GEMINI_MODELS replaces the list): 2.5 Flash-Lite first, its free quota is not the Copilot's. */
const GEMINI_DICTATION_MODELS = (process.env.DICTATION_GEMINI_MODELS ?? "gemini-2.5-flash-lite,gemini-3.5-flash-lite")
  .split(",")
  .map((model) => model.trim())
  .filter(Boolean);
/** The whole cascade fits the route's 60 s. */
const CASCADE_BUDGET_MS = 50_000;
const GEMINI_ATTEMPT_MS = 20_000;
const MAX_TRANSCRIPT_TOKENS = 2_048;

const TRANSCRIBE_INSTRUCTION = `Tu es un sténographe médical. L'enregistrement est un étudiant algérien en médecine qui dicte un message ou une question.

TRANSCRIPTION FIDÈLE, mot pour mot, dans la langue réellement parlée :
- Ne traduis jamais, ne reformule jamais, ne corrige ni la grammaire ni le style, ne réponds pas à la question, n'ajoute rien.
- Darja algérienne : en écriture arabe, telle qu'elle est prononcée (واش، كيفاش، علاش، بزاف، راني، كاين، تاع، ماكانش…) — jamais ramenée à l'arabe classique.
- Arabe standard : en écriture arabe, tel qu'il est prononcé.
- Mots français ou anglais prononcés dans une phrase en darja ou en arabe (insuffisance cardiaque, pneumothorax, diagnostic, traitement, CT scan, ECG…) : en lettres latines, avec leur orthographe exacte — jamais translittérés en lettres arabes, jamais déformés phonétiquement.
- Sigles médicaux en majuscules (ECG, IRM, HTA, AVC, NFS, CRP, CT scan…), noms de maladies et de médicaments avec leur orthographe officielle.
- Ponctuation simple ; pas d'horodatage, pas de nom de locuteur, pas de guillemets autour du texte.
- Silence, bruit seul ou parole inaudible : "text" est une chaîne vide. N'invente jamais un mot que tu n'entends pas.

"detected_lang", la langue dominante de l'enregistrement :
- "dz" : darja algérienne, même mêlée de termes français ;
- "ar" : arabe standard (fusha), même avec des termes médicaux français ou anglais ;
- "fr" : français ;
- "en" : anglais.`;

const TRANSCRIPT_SCHEMA = {
  type: "OBJECT",
  properties: {
    text: { type: "STRING", description: "La transcription fidèle, mot pour mot ; chaîne vide si rien n'est audible." },
    detected_lang: { type: "STRING", enum: ["dz", "ar", "fr", "en"] },
  },
  required: ["text", "detected_lang"],
  propertyOrdering: ["text", "detected_lang"],
};

/** Whisper's prompt is a vocabulary and style prior, not an instruction: the student's real languages and correctly spelled medical terms. */
const WHISPER_PROMPT =
  "Question d'un étudiant en médecine algérien, en français, en arabe ou en darija algérienne, parfois mélangés. Vocabulaire médical : insuffisance cardiaque, hypertension artérielle, physiopathologie, sémiologie, électrocardiogramme, glomérulonéphrite, pneumopathie, antibiothérapie, QCM, cas clinique. واش هي الأعراض تاع المرض ؟";

export interface DictationTranscript {
  /** Verbatim; empty when nothing but silence or noise was heard. */
  text: string;
  language: SpokenLanguage;
  /** Which engine answered (server logs only). */
  engine: string;
}

/** Every engine failed or was out of quota. */
export class DictationUnavailableError extends Error {}

export async function transcribeDictation(audio: Buffer, mimeType: string, paidAllowed: () => Promise<boolean>): Promise<DictationTranscript> {
  const deadline = Date.now() + CASCADE_BUDGET_MS;
  const failures: string[] = [];

  const freeKey = geminiFreeApiKey();
  const fromFreeGemini = freeKey ? await viaGemini(audio, mimeType, freeKey, "free", deadline, failures) : null;
  if (fromFreeGemini) return fromFreeGemini;

  const format = containerFormat(mimeType);
  const capacity = await reserveFreeTierCapacity();
  if (!capacity.allowed) failures.push(`${PRIMARY_FREE_OMNI}: ${capacity.reason ?? "plafond gratuit atteint"}`);
  else {
    try {
      const text = cleanTranscript(await transcribeWithFreeOmni(audio, format));
      return { text, language: detectSpokenLanguage(text), engine: PRIMARY_FREE_OMNI };
    } catch (error) {
      failures.push(`${PRIMARY_FREE_OMNI}: ${describe(error)}`);
    }
  }

  if (await paidAllowed()) {
    const paidKey = geminiPaidFallbackEnabled() ? geminiApiKey() : null;
    const fromPaidGemini = paidKey && paidKey !== freeKey ? await viaGemini(audio, mimeType, paidKey, "paid", deadline, failures) : null;
    if (fromPaidGemini) return fromPaidGemini;
    try {
      const { text: raw } = await transcribeAudioViaOpenRouter(audio, format, { prompt: WHISPER_PROMPT });
      const text = cleanTranscript(raw);
      return { text, language: detectSpokenLanguage(text), engine: "whisper" };
    } catch (error) {
      failures.push(`whisper: ${describe(error)}`);
    }
  }

  throw new DictationUnavailableError(failures.join(" | ") || "aucun moteur disponible");
}

async function viaGemini(
  audio: Buffer,
  mimeType: string,
  key: string,
  tier: "free" | "paid",
  deadline: number,
  failures: string[]
): Promise<DictationTranscript | null> {
  for (const model of GEMINI_DICTATION_MODELS) {
    const timeoutMs = Math.min(GEMINI_ATTEMPT_MS, deadline - Date.now());
    if (timeoutMs < 3_000) return null;
    try {
      return { ...(await geminiTranscribe(audio, mimeType, model, key, timeoutMs)), engine: `gemini:${tier}:${model}` };
    } catch (error) {
      failures.push(`${model} (${tier}): ${describe(error)}`);
    }
  }
  return null;
}

async function geminiTranscribe(audio: Buffer, mimeType: string, model: string, key: string, timeoutMs: number): Promise<Omit<DictationTranscript, "engine">> {
  const response = await fetch(`${GEMINI_MODELS_URL}/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: TRANSCRIBE_INSTRUCTION }] },
      contents: [{ role: "user", parts: [{ inlineData: { mimeType: geminiAudioType(mimeType), data: audio.toString("base64") } }, { text: "Transcris cet enregistrement." }] }],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: MAX_TRANSCRIPT_TOKENS,
        responseMimeType: "application/json",
        responseSchema: TRANSCRIPT_SCHEMA,
        // Thinking off for the fastest answer; Gemini 3 Flash-Lite refuses a budget, so its lowest level (as lib/vocal/pipeline.ts).
        thinkingConfig: /^gemini-3/.test(model) && model.includes("flash-lite") ? { thinkingLevel: "minimal" } : { thinkingBudget: 0 },
      },
      safetySettings: SAFETY_SETTINGS,
    }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${(await response.text().catch(() => "")).slice(0, 160)}`);
  const data = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; usageMetadata?: unknown };
  logGeminiUsage("dictation", model, data.usageMetadata);
  const raw = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
  const answer = JSON.parse(raw) as { text?: unknown; detected_lang?: unknown };
  const text = cleanTranscript(typeof answer.text === "string" ? answer.text : "");
  return { text, language: settleLanguage(text, answer.detected_lang) };
}

// ─── The language, read from the words ─────────────────────────────────────

const ARABIC_LETTER = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LATIN_LETTER = /[a-z\u00E0-\u00FF]/;
const WORD_SEPARATOR = /[^a-z0-9'\u00E0-\u00FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+/;

/** Words only Algerian Darja uses — never Standard Arabic. */
const DARJA_WORDS = new Set(
  "واش كيفاش علاش وقتاش وين فين قداش شحال بزاف شوية شويا مليح مليحة راني راك راكي راه راهي راهو راهم كاين كاينة كاش ضرك ذرك دروك درك باش برك بركا خلاص تاع تاعو تاعها تاعهم نتاع ديال هاذ هاذي هاذا هادي هادا هذوك بلي ماشي نحب تحب نقدر تقدر نسقسي نسقسيك سقسي كيما والو يعطيك مزال مازال بصح نشوف شوف ندير دير تدير نديرو زعما هكا هكذاك خويا".split(" ")
);
/** Darja's negation wraps the verb: ما…ش (ماكانش، مافهمتش، مانعرفش). */
const DARJA_NEGATION = /^و?ما[\u0600-\u06FF]{2,}ش$/;
/** Darja written in Latin letters (arabizi). */
const ARABIZI_WORDS = new Set(
  "wach wesh wech kifach kifech kifah 3lach 3lah wa9tach bzaf bezzaf bzzaf chwiya chwia mlih rani rak raki rahi raho kayen kayna makach makanch dorka drk derka brk barka khlas ta3 nta3 ntaa belli machi n7ab nhab n9der nsa9si sa9si 9adach ch7al walou ya3tik mazal bessah bsah nchouf chouf ndir za3ma zaama khouya".split(" ")
);
/** Arabizi spells ع ح ق with 3 7 9 before a letter (n9ra, m3a, 7aja) — two letters at least, so T3, B9 or CD3 never count. */
const ARABIZI_DIGITS = /^(?=(?:[^a-z]*[a-z]){2})[a-z]*[379][a-z]+$/;
const FRENCH_WORDS = new Set(
  "le la les un une des du de et est sont ou où que qui quoi quel quelle quels quelles pour dans avec sur sous par pas ne ce cet cette ces je tu il elle nous vous ils elles mon ma mes ton ta tes sa ses leur leurs comment pourquoi quand combien explique expliquer moi toi aussi mais donc entre chez très".split(" ")
);
const ENGLISH_WORDS = new Set(
  "the is are was were be what what's how why when where which who whose of and or in at with for from to this that these those i i'm you it it's my your can could does do did should would will about please explain tell between difference there".split(" ")
);
const FRENCH_ELISION = /^(?:l|d|c|j|n|s|m|t|qu|jusqu|lorsqu|puisqu)'./;
/** Words of Standard Arabic that Darja does not use (it says واش, نحب, لازم…). */
const FUSHA_WORDS = new Set("ماذا لماذا هل الذي التي الذين يتم تتم ذلك تلك هؤلاء أريد أرجو يجب اشرح وضح".split(" "));
const FUSHA_QUESTION = /(?:^|\s)ما (?:هو|هي)(?:\s|$|[؟?])/;

function isDarjaWord(word: string): boolean {
  return DARJA_WORDS.has(word) || (word.startsWith("و") && DARJA_WORDS.has(word.slice(1))) || DARJA_NEGATION.test(word);
}

interface WordReading {
  arabicScript: boolean;
  darja: boolean;
  language: SpokenLanguage;
  /** The words settle it — a Darja or Standard Arabic word, arabizi, or two French or English words ahead. */
  sure: boolean;
}

function readWords(text: string): WordReading {
  const words = text.toLowerCase().replace(/[’`]/g, "'").split(WORD_SEPARATOR).filter(Boolean);
  const arabic = words.filter((word) => ARABIC_LETTER.test(word));
  const latin = words.filter((word) => !ARABIC_LETTER.test(word) && LATIN_LETTER.test(word));
  // Arabic letters only come from Darja or Arabic, even when French terms sit in the sentence.
  if (arabic.length > latin.length || (arabic.length >= 2 && arabic.length * 10 >= latin.length * 3)) {
    const darja = arabic.some(isDarjaWord);
    const sure = darja || arabic.some((word) => FUSHA_WORDS.has(word)) || FUSHA_QUESTION.test(text);
    return { arabicScript: true, darja, language: darja ? "dz" : "ar", sure };
  }
  if (latin.some((word) => ARABIZI_WORDS.has(word) || ARABIZI_DIGITS.test(word))) return { arabicScript: false, darja: true, language: "dz", sure: true };
  let french = 0;
  let english = 0;
  for (const word of latin) {
    if (FRENCH_ELISION.test(word) || FRENCH_WORDS.has(word)) french += 1;
    if (ENGLISH_WORDS.has(word)) english += 1;
  }
  if (french !== english) return { arabicScript: false, darja: false, language: french > english ? "fr" : "en", sure: Math.max(french, english) >= 2 };
  // A tie (one bare term, "ECG"): English only when nothing in it reads as French.
  return { arabicScript: false, darja: false, language: english > 0 && frenchFragmentCount(text) === 0 ? "en" : "fr", sure: false };
}

/**
 * The language a typed Copilot message is written in, when its words settle
 * it; otherwise `fallback` (the language the student chose for the app) —
 * never over Arabic letters: null then, and the Copilot's language mirror
 * follows the conversation.
 */
export function messageLanguage(text: string, fallback?: SpokenLanguage): SpokenLanguage | null {
  const read = readWords(text);
  if (read.sure) return read.language;
  return read.arabicScript ? null : (fallback ?? null);
}

/** The language of a transcript, from its words alone (engines that do not name it). */
export function detectSpokenLanguage(text: string): SpokenLanguage {
  return readWords(text).language;
}

/**
 * Gemini's own `detected_lang`, held to what was written: Arabic letters are
 * Darja or Arabic whatever the claim, and a Darja word settles it; Latin
 * letters are French or English as heard — a French question spoken with an
 * Algerian accent stays French — and Darja only when written in arabizi.
 */
function settleLanguage(text: string, claimed: unknown): SpokenLanguage {
  const read = readWords(text);
  if (read.darja || !isSpokenLanguage(claimed)) return read.language;
  if (read.arabicScript) return claimed === "dz" ? "dz" : "ar";
  return claimed === "fr" || claimed === "en" ? claimed : read.language;
}

// ─── Small helpers ─────────────────────────────────────────────────────────

const NOISE_TAG = /[[(]\s*(?:inaudible|silence|bruits?|noise|musique|music|rires?|laughs?|unclear|غير مسموع|صمت)\s*[\])]/gi;

/** Trimmed, unquoted, without the engines' "[inaudible]"-style tags: empty when that is all there was. */
function cleanTranscript(raw: string): string {
  return raw
    .replace(NOISE_TAG, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["«“]+|["»”]+$/g, "")
    .trim();
}

/** The browser's recording type as Gemini reads it (lib/copilot-attachments.ts maps attached audio the same way). */
function geminiAudioType(mimeType: string): string {
  const base = mimeType.split(";")[0]?.trim().toLowerCase() || "audio/webm";
  if (base === "audio/x-m4a" || base === "audio/m4a" || base === "video/mp4") return "audio/mp4";
  if (base === "audio/mp3" || base === "audio/x-mp3") return "audio/mpeg";
  if (base === "video/webm") return "audio/webm";
  return base;
}

// MediaRecorder's container varies by browser (Chrome/Edge: webm/opus, Safari: mp4/aac, Firefox: ogg) —
// "webm" when unknown: Whisper tolerates a close-but-wrong hint far better than a refused upload.
const CONTAINER_FORMATS: Record<string, TranscriptionFormat> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/aac": "aac",
  "audio/flac": "flac",
};

function containerFormat(mimeType: string): TranscriptionFormat {
  return CONTAINER_FORMATS[geminiAudioType(mimeType)] ?? "webm";
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
