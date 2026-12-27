import { callOpenRouterChain, type ChainAttempt } from "@/lib/ai/call-resilient";
import { openRouterTranslator, repairFrenchInJson, withEnglishLock } from "@/lib/ai/english-guard";
import { failureOf, readingJson, withFailure } from "@/lib/ai/failure-cause";
import { ficheExcerpt } from "@/lib/ai/infographic-sheet";
import { FLASHCARD_MODEL, STUDIO_MODEL, type ChatMessageInput } from "@/lib/ai/openrouter";
import { STUDIO_BYPASS_MOCK } from "@/lib/ai/studio-prompts";
import { parseJsonResponse, sanitizeForPostgres } from "@/lib/course-generation-shared";
import { DISCIPLINES, MAX_SLIDES, MIN_SLIDES, directionOf, type SlidesLanguage } from "@/lib/slides/constants";
import { courseFigures } from "@/lib/slides/figures";
import { CODE_KEYS, isWrittenIn, landmarkSlide, normalizeOutline, normalizeSlide, settleDeck, type DeckOutline, type WriteContext } from "@/lib/slides/normalize";
import { ARABIC_LOCK, outlinePrompt, slidesSystemPrompt, writerPrompt } from "@/lib/slides/prompts";
import { SlidesDeckSchema, type Slide, type SlidesDeck } from "@/lib/slides/schema";

/**
 * Studio « Slides » — the texts of a deck, in two steps under one deadline:
 *
 *  1. the outline (one call): the subject, the twelve illustrations and what
 *     each of them shows, the order of the slides. As soon as it is known the
 *     sheet can be drawn, while the rest is written;
 *  2. the slides, four by four, side by side: each batch only receives the
 *     illustrations its slides show and what is drawn in them.
 *
 * Same ladder as the other Studio tools (STUDIO_MODEL, then the faster
 * FLASHCARD_MODEL) and same generation ledger: after a failure, what was
 * already written is replayed for free. A new version of a deck the student
 * already has never goes through the ledger.
 */

/** What a model reads of a long course: its headings, then evenly spread passages. */
const COURSE_CHARS = 48_000;
const OUTLINE_MAX_TOKENS = 8_000;
const BATCH_MAX_TOKENS = 6_500;
const BATCH_SIZE = 4;

const OUTLINE_ATTEMPTS: ChainAttempt[] = [
  { model: STUDIO_MODEL, timeoutMs: 105_000 },
  { model: FLASHCARD_MODEL, timeoutMs: 60_000 },
];
const BATCH_ATTEMPTS: ChainAttempt[] = [
  { model: STUDIO_MODEL, timeoutMs: 80_000 },
  { model: FLASHCARD_MODEL, timeoutMs: 45_000 },
];
/** Slides refused once are asked again together, if there is time. */
const RESCUE_ATTEMPTS: ChainAttempt[] = [{ model: FLASHCARD_MODEL, timeoutMs: 40_000 }];
const RESCUE_MIN_MS = 25_000;

export interface DeckSource {
  language: SlidesLanguage;
  title: string;
  /** The course's own text. */
  text: string;
  /** A new version of a deck the student already has: written anew, never replayed. */
  fresh: boolean;
}

/** 12 to 22 slides, by the length of the course. */
export function slideTarget(chars: number): number {
  return Math.min(MAX_SLIDES, Math.max(MIN_SLIDES, MIN_SLIDES + Math.round((chars - 3_000) / 3_500)));
}

type Json = Record<string, unknown>;

function ask<T extends Json>(source: DeckSource, prompt: string, options: { attempts: ChainAttempt[]; maxTokens: number; deadlineAt: number; label: string; namespace: string; accept: (value: Json) => void }): Promise<{ value: T; model: string }> {
  const { language } = source;
  const closed = language === "en" ? withEnglishLock(prompt, ['- "visual_prompt" is always in English.']) : language === "ar" ? `${prompt}\n\n${ARABIC_LOCK}` : prompt;
  const messages: ChatMessageInput[] = [
    { role: "system", content: slidesSystemPrompt(language, source.title, ficheExcerpt(source.text, COURSE_CHARS)) },
    { role: "user", content: closed },
  ];
  return callOpenRouterChain<T>(messages, {
    attempts: options.attempts,
    maxTokens: options.maxTokens,
    deadlineMs: options.deadlineAt - Date.now(),
    label: options.label,
    temperature: 0.4,
    responseFormat: { type: "json_object" },
    providerSort: "throughput",
    bypassMock: STUDIO_BYPASS_MOCK,
    validate: (raw) => {
      const value = sanitizeForPostgres(readingJson(() => parseJsonResponse(raw))) as T;
      // An Arabic deck answered in French is a refused answer, not a deck.
      if (!isWrittenIn(language, value)) throw new Error("Réponse qui n'est pas en arabe.");
      options.accept(value);
      return value;
    },
    ...(language === "en"
      ? { postProcess: (value: T, remainingMs: number) => repairFrenchInJson(value, { translate: openRouterTranslator(), deadlineAt: Date.now() + remainingMs - 3_000, skipKeys: CODE_KEYS, label: options.label }) }
      : {}),
    ...(source.fresh ? {} : { ledger: { namespace: options.namespace, peerWaitMs: 60_000, leaseMs: 4 * 60_000 } }),
  });
}

/** Step 1. Throws when no model gave a usable outline in time. */
export async function writeOutline(source: DeckSource, deadlineAt: number): Promise<DeckOutline> {
  const { value } = await ask(source, outlinePrompt(slideTarget(source.text.trim().length)), {
    attempts: OUTLINE_ATTEMPTS,
    maxTokens: OUTLINE_MAX_TOKENS,
    deadlineAt,
    label: "[slides:plan]",
    namespace: "slides-outline",
    accept: (answer) => void normalizeOutline(answer),
  });
  return normalizeOutline(value);
}

/** Step 2. Throws when the deck cannot hold its contract. */
export async function writeDeck(source: DeckSource, outline: DeckOutline, deckId: string, deadlineAt: number): Promise<{ deck: SlidesDeck; fallbacks: number; removedFigures: number }> {
  const { plans, sheet } = outline;
  const ctx: WriteContext = { assets: sheet.items, figures: courseFigures(`${source.title}\n${source.text}`), removed: { count: 0 } };
  const written = new Map<number, Slide>();

  const read = (value: Json, numbers: readonly number[], context: WriteContext) => {
    const answers = (Array.isArray(value.slides) ? value.slides : []) as Json[];
    return numbers.flatMap((n, i): [number, Slide][] => {
      const answer = answers.find((item) => Number(item?.n) === n) ?? (answers.length === numbers.length && !answers.some((item) => numbers.includes(Number(item?.n))) ? answers[i] : undefined);
      const slide = answer && isWrittenIn(source.language, answer) ? normalizeSlide(plans[n - 1], answer, context) : null;
      return slide ? [[n, slide]] : [];
    });
  };
  const writeBatch = async (numbers: readonly number[], attempts: ChainAttempt[]) => {
    const { value } = await ask(source, writerPrompt(plans, numbers, sheet.items), {
      attempts,
      maxTokens: BATCH_MAX_TOKENS,
      deadlineAt,
      label: `[slides:${numbers.join(",")}]`,
      namespace: "slides-batch",
      // At least half of the batch, or the next model writes it.
      accept: (answer) => {
        const count = read(answer, numbers, { ...ctx, removed: { count: 0 } }).length;
        if (count * 2 < numbers.length) throw new Error(`Slides incomplets : ${count}/${numbers.length}.`);
      },
    });
    read(value, numbers, ctx).forEach(([n, slide]) => written.set(n, slide));
  };

  const all = plans.map((_, i) => i + 1);
  const batches: number[][] = [];
  for (let i = 0; i < all.length; i += BATCH_SIZE) batches.push(all.slice(i, i + BATCH_SIZE));
  const outcomes = await Promise.allSettled(batches.map((numbers) => writeBatch(numbers, BATCH_ATTEMPTS)));
  const refused = outcomes.flatMap((outcome) => (outcome.status === "rejected" ? [outcome.reason as unknown] : []));
  // Nothing came from any batch: the providers are down, not one slide.
  if (written.size === 0) throw withFailure(new Error("Aucun slide n'a pu être écrit."), failureOf(refused[0]));

  const missing = all.filter((n) => !written.has(n));
  if (missing.length > 0 && deadlineAt - Date.now() > RESCUE_MIN_MS) {
    const groups: number[][] = [];
    for (let i = 0; i < missing.length; i += BATCH_SIZE + 1) groups.push(missing.slice(i, i + BATCH_SIZE + 1));
    await Promise.allSettled(groups.map((numbers) => writeBatch(numbers, RESCUE_ATTEMPTS)));
  }

  let fallbacks = 0;
  const slides = plans.flatMap((plan, i): Slide[] => {
    const slide = written.get(i + 1);
    if (slide) return [slide];
    fallbacks += 1;
    const certain = landmarkSlide(plan, outline.subtitle, ctx);
    return certain ? [certain] : [];
  });

  const { module, filiere, stage, title, subtitle } = outline;
  const parsed = SlidesDeckSchema.safeParse({
    version: 1,
    deck_id: deckId,
    created_at: new Date().toISOString(),
    language: source.language,
    direction: directionOf(source.language),
    title,
    subtitle,
    filiere,
    stage,
    module,
    accent_palette: DISCIPLINES[module].palette,
    asset_sheet: sheet,
    slides: settleDeck(slides),
  });
  if (!parsed.success) {
    const problems = parsed.error.issues.slice(0, 4).map((issue) => issue.message);
    throw withFailure(new Error(`Deck refusé : ${problems.join(" ; ")}.`), { cause: "schema_rejected" });
  }
  return { deck: parsed.data, fallbacks, removedFigures: ctx.removed.count };
}
