import { createHash } from "node:crypto";
import { IMAGE_MODEL } from "@/lib/ai/openrouter";
import type { DeckLanguage } from "@/lib/slides/constants";

/**
 * Studio « Slides » — which decks are one and the same. A deck is made from
 * the text of a course and the language it is asked in, and from nothing
 * else: two students who bring the same course receive the same deck, and two
 * courses that differ by one word, one digit or one sign never do.
 */

/**
 * The generation of the decks. To renew them all (new instructions, a new
 * look), add 1 and deploy: the slides created from then on are written and
 * drawn again, and nobody loses the deck they already have. This line is the
 * only way to make a deck again: no button, no route and no environment
 * variable does it.
 */
export const SLIDES_CACHE_VERSION = 1;

const LIGATURES: Record<string, string> = { "\ufb00": "ff", "\ufb01": "fi", "\ufb02": "fl", "\ufb03": "ffi", "\ufb04": "ffl", "\ufb05": "st", "\ufb06": "st" };
/** Signs that nobody sees: soft hyphens, zero-width and direction marks, tags, variation selectors, blank letters, control characters. */
const INVISIBLE = /[\p{Cf}\u034f\u115f\u1160\u17b4\u17b5\u3164\uffa0\ufe00-\ufe0f\u{e0100}-\u{e01ef}]|(?!\n)\p{Cc}/gu;

/**
 * The course as the models read it: what a student reads on the page. The
 * same file saved twice can differ by its line ends, its spaces, its curly
 * quotes or its hidden signs; none of them is the course, and nothing hidden
 * may reach a deck that others receive. Case, accents, digits, exponents and
 * operators all stay: « < 40 % » is not « > 40 % ».
 */
export function courseContent(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[\ufb00-\ufb06]/g, (ligature) => LIGATURES[ligature])
    .replace(/\r\n?|[\u0085\u2028\u2029]/g, "\n")
    .replace(/[\t\v\f\u00a0\u1680\u2000-\u200a\u202f\u205f\u2800\u3000]/g, " ")
    .replace(INVISIBLE, "")
    .replace(/[\u2018-\u201b\u02bc]/g, "'")
    .replace(/[\u201c-\u201f]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/ +/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/** One writing of a course: the version above, then a new start each time the contract refused what was written (`round`, from 1). */
export const editionOf = (round = 1): string => `v${SLIDES_CACHE_VERSION}${round > 1 ? `-${round}` : ""}`;

/** The shared deck of a course (its `courseContent`) in one language, 64 hexadecimal characters. Where its lines break does not count. */
export function deckKey(content: string, language: DeckLanguage, edition = editionOf()): string {
  return sha256(["studio-slides", edition, language, IMAGE_MODEL, sha256(content.replace(/\s+/g, " "))].join("|"));
}

/** The deck's own id (DECK_ID_RE), the same for every student who has it. */
export const deckIdOf = (key: string): string => `d${key.slice(0, 8)}-${key.slice(8, 20)}`;
