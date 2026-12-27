import { failureOf } from "@/lib/ai/failure-cause";
import type { GateBlocked, GateResult } from "@/lib/subscription";
import { deckIdOf } from "@/lib/slides/cache-key";
import type { DeckLanguage } from "@/lib/slides/constants";
import {
  allowNewSheet,
  claimDeck,
  countReuse,
  hasDeck,
  linkDeck,
  lockCourse,
  openWriting,
  readOutline,
  readSlides,
  refuseDeck,
  releaseDeck,
  saveDeck,
  saveOutline,
  sweepDecks,
  unlinkDeck,
  unlockCourse,
  watchDeck,
} from "@/lib/slides/store";
import { writeDeck, writeOutline } from "@/lib/slides/write";

/**
 * Studio « Slides » — a student asks for the slides of a course.
 *
 * The deck of a course is written once (lib/slides/cache-key.ts). The first
 * student to ask has it written; whoever brings the same course later has it
 * at once, without a single call to a model; whoever asks in the meantime
 * waits for the one being written. All of them count one Studio generation,
 * given back when no deck comes. A course that has its slides in a language
 * keeps them: nothing here writes a second deck over the first. The other
 * language is another deck, asked for and counted on its own.
 */

/** Whole text generation, and its first step, under the route's 300 s with room for the storage. */
const DEADLINE_MS = 262_000;
const OUTLINE_MS = 168_000;
/** The writer started before whoever waits, so it ends before this. */
const WAIT_MS = 275_000;
const WATCH_EVERY_MS = 3_000;

/** What a creation costs, and to whom. */
export interface Billing {
  /** One Studio generation of the student, whatever the deck then comes from. */
  reserve(): Promise<GateResult>;
  refund(): Promise<unknown>;
  /** The platform's own ceiling: asked only when models are about to be called. */
  capacity(): Promise<{ allowed: boolean; reason?: string }>;
}

export interface CreationRequest {
  userId: string;
  courseId: number;
  language: DeckLanguage;
  /** The course as the server read it in this student's account (`courseContent`). */
  content: string;
  billing: Billing;
  /** Told about a deck that could not be written. */
  onFailure(step: string, error: unknown): void;
}

type Announce = (line: { type: "assets"; deckId: string }) => void;

export type Creation =
  /** Another creation of these slides is under way. */
  | { state: "running" }
  /** The course already has its slides in this language. */
  | { state: "exists" }
  | { state: "refused"; gate: GateBlocked }
  | { state: "full"; reason?: string }
  /** The deck was already made: nothing was asked of any model. */
  | { state: "ready"; deckId: string }
  /** `finish` ends with the deck (true), or with everything given back (false). It announces the illustrations as soon as they can be drawn. */
  | { state: "making"; deckId: string; finish(announce: Announce): Promise<boolean> };

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const messageOf = (error: unknown) => (error instanceof Error ? error.message : error);

/** Throws when the storage does not answer: nothing is counted then. */
export async function createDeck({ userId, courseId, language, content, billing, onFailure }: CreationRequest): Promise<Creation> {
  const { key, edition } = await openWriting(content, language);
  if (!(await lockCourse(userId, courseId, language))) return { state: "running" };
  const deckId = deckIdOf(key);

  /** What to give back when no deck comes, the last taken first. */
  const taken: (() => Promise<unknown>)[] = [() => unlockCourse(userId, courseId, language)];
  const giveBack = async () => {
    for (const step of taken.splice(0).reverse()) await step().catch((error) => console.error("[studio-slides] non rendu :", messageOf(error)));
  };
  const deliver = () => Promise.all([unlockCourse(userId, courseId, language), sweepDecks(userId, courseId, language, key)]);

  try {
    if ((await readSlides(userId, courseId, language)).current) {
      await giveBack();
      return { state: "exists" };
    }
    const gate = await billing.reserve();
    if (!gate.allowed) {
      await giveBack();
      return { state: "refused", gate };
    }
    taken.push(() => billing.refund());
    await linkDeck(userId, courseId, language, key);
    taken.push(() => unlinkDeck(userId, courseId, language, key));

    const claim = await claimDeck(key);
    if (claim === "made") {
      if (!(await hasDeck(key))) throw new Error(`Deck partagé ${deckId} illisible.`);
      await Promise.all([allowNewSheet(key), countReuse(key), deliver()]);
      console.log(`[studio-slides] deck=${deckId} langue=${language} déjà fait : 0 appel IA`);
      return { state: "ready", deckId };
    }
    if (claim === "mine") {
      taken.push(() => releaseDeck(key));
      const capacity = await billing.capacity();
      if (!capacity.allowed) {
        await giveBack();
        return { state: "full", reason: capacity.reason };
      }
    }
    return { state: "making", deckId, finish: claim === "mine" ? write : wait };
  } catch (error) {
    await giveBack();
    throw error;
  }

  async function write(announce: Announce): Promise<boolean> {
    const startedAt = Date.now();
    const source = { text: content, language, edition };
    let step = "storage";
    try {
      await allowNewSheet(key);
      let outline = await readOutline(key);
      if (!outline) {
        step = "outline";
        const planned = await writeOutline(source, startedAt + OUTLINE_MS);
        step = "storage";
        outline = await saveOutline(key, planned);
      }
      const outlineMs = Date.now() - startedAt;
      announce({ type: "assets", deckId });
      step = "slides";
      const { deck, fallbacks, removedFigures } = await writeDeck(source, outline, deckId, startedAt + DEADLINE_MS);
      step = "storage";
      await saveDeck(key, deck);
      console.log(
        `[studio-slides] deck=${deckId} langue=${language} édition=${edition} module=${deck.module} slides=${deck.slides.length} modèles=${new Set(deck.slides.map((slide) => slide.template)).size} replis=${fallbacks} chiffres_retirés=${removedFigures} caractères=${content.length} plan_ms=${outlineMs} ms=${Date.now() - startedAt}`
      );
    } catch (error) {
      console.error(`[studio-slides] échec (${step}) après ${Math.round((Date.now() - startedAt) / 1000)}s :`, messageOf(error));
      if (failureOf(error).cause === "schema_rejected") await refuseDeck(key).catch(() => undefined);
      await giveBack();
      onFailure(step, error);
      return false;
    }
    await releaseDeck(key);
    await deliver();
    return true;
  }

  async function wait(announce: Announce): Promise<boolean> {
    const startedAt = Date.now();
    let announced = false;
    // Twice in a row, because the writer takes the deck, then says so in the storage.
    for (let alone = 0; alone < 2 && Date.now() - startedAt < WAIT_MS; ) {
      const seen = await watchDeck(key).catch(() => null);
      if (seen?.outlined && !announced) {
        announced = true;
        announce({ type: "assets", deckId });
      }
      if (seen?.made) {
        await Promise.all([countReuse(key), deliver()]);
        return true;
      }
      if (seen) alone = seen.held ? 0 : alone + 1;
      await pause(WATCH_EVERY_MS);
    }
    await giveBack();
    return false;
  }
}
