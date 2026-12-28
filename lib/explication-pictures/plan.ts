/**
 * The twenty illustrations of an Explication — which ones, where, and the
 * exact order given to the artist.
 *
 * WHY ITS OWN CALL. A long lesson is written by several calls at the same
 * time, none of which sees the others: they could neither count to twenty nor
 * avoid ordering the same drawing twice. This one reads the finished lesson,
 * cut into numbered blocks, and answers with the structured JSON alone: for
 * each marker [IMG_01] … [IMG_20], the block it stands after, the very words
 * it illustrates and its visual description. The lesson itself is not
 * rewritten by a single character.
 *
 * WHAT IS CHECKED BY THE CODE, not only asked of the model: the block exists,
 * the quoted words are really in it, one picture per block, twenty in all, in
 * the order of the lesson. What is missing is asked for again; without twenty,
 * there is no sheet and the lesson stays text.
 */

import { callDeepSeek, EXPLICATION_MODEL } from "@/lib/ai/deepseek";
import type { ChatMessageInput } from "@/lib/ai/openrouter";
import { parseJsonResponse } from "@/lib/course-generation-shared";
import { isOpeningStoryHeading } from "@/lib/explication-sections";
import { PICTURE_COUNT, markerOf, type PicturePlace } from "@/lib/explication-pictures/markers";

/** One ordered illustration. `marqueur` is `n` as it stands in the text. */
export interface PictureOrder extends PicturePlace {
  marqueur: string;
  /** What it shows, in the lesson's language (the picture's alternative text). */
  legende: string;
  /** The order given to the artist, in English. */
  description: string;
}

// ─── the lesson, block by block ────────────────────────────────────────────

interface Block {
  /** Offset just after its last character. */
  end: number;
  text: string;
  /** "visual": a diagram, a picture tag, a rule: nothing to illustrate, and nothing comes between it and the text it goes with. */
  kind: "heading" | "text" | "quote" | "visual";
}

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING_RE = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const UNDERLINE_RE = /^ {0,3}(?:=+|-+)[ \t]*$/;
const RULE_RE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const LIST_RE = /^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]/;
const INDENTED_RE = /^(?: {2,}|\t)/;

interface OpenBlock {
  start: number;
  end: number;
  kind: Block["kind"];
  list: boolean;
}

/**
 * The top-level blocks of a Markdown text: what stands between two blank
 * lines, a list being one block even when its items are spaced out. A marker
 * put at the end of a block is therefore always a paragraph of its own.
 */
export function lessonBlocks(lesson: string): Block[] {
  const blocks: Block[] = [];
  let open: OpenBlock | null = null;
  let fence: { char: string; length: number; inList: boolean } | null = null;
  let gap = false;
  let start = 0;
  let end = 0;
  const close = () => {
    if (open) blocks.push({ end: open.end, text: lesson.slice(open.start, open.end), kind: open.kind });
    open = null;
  };
  const begin = (kind: Block["kind"], list = false) => {
    close();
    open = { start, end, kind, list };
  };

  for (const line of lesson.split("\n")) {
    end = start + line.length;
    const current = open as OpenBlock | null;
    const goesOn = current !== null && (!gap || LIST_RE.test(line) || INDENTED_RE.test(line));
    const mark = FENCE_RE.exec(line)?.[1];

    if (fence) {
      if (current && line.trim()) current.end = end;
      if (mark && mark[0] === fence.char && mark.length >= fence.length && line.trim() === mark) {
        if (!fence.inList) close();
        fence = null;
      }
    } else if (!line.trim()) {
      if (current?.list) gap = true;
      else close();
    } else if (mark) {
      const inList = current !== null && current.list && INDENTED_RE.test(line);
      if (inList) current.end = end;
      else begin("visual");
      fence = { char: mark[0], length: mark.length, inList };
    } else if (HEADING_RE.test(line)) {
      begin("heading");
      close();
    } else if (current?.kind === "text" && !current.list && UNDERLINE_RE.test(line)) {
      current.end = end;
      current.kind = "heading";
      close();
    } else if (RULE_RE.test(line)) {
      begin("visual");
      close();
    } else if (goesOn) {
      // The same block: no blank line, or a list whose items are spaced out.
      current.end = end;
      if (LIST_RE.test(line)) current.list = true;
    } else {
      begin(/^ {0,3}</.test(line) ? "visual" : /^ {0,3}>/.test(line) ? "quote" : "text", LIST_RE.test(line));
    }
    if (line.trim()) gap = false;
    start = end + 1;
  }
  close();
  return blocks;
}

/** A block a picture may stand after. */
interface Anchor {
  end: number;
  text: string;
  chapter: number;
}

interface Lesson {
  chapters: string[];
  /** Headings and anchors, in the order of the text. */
  outline: ({ heading: string } | { anchor: number })[];
  anchors: Anchor[];
}

/** Sections that tell the lesson again: their pictures would be the same ones, drawn twice. */
const REPEATS_RE = /^(?:sommaire|contents|table of contents|r[ée]capitulatif|recap|summary)\b|60[\s-]*sec/i;
const ARABIC_RE = /[\u0600-\u06FF]/;
/** A word taken apart, an everyday comparison: nothing medical to draw there. */
const ASIDE_RE = /^\s*(?:🔤|💡|✦)/u;
const CHAPTER_RE = /^ {0,3}##[ \t]/;
/** With this many good places to choose from, the second-best ones are not offered. */
const ENOUGH_ANCHORS = PICTURE_COUNT * 2;
const MIN_ANCHORS = 5;

const words = (text: string) => text.replace(/[*_`#>|]+/g, " ").replace(/\s+/g, " ").trim();
const headingText = (text: string) => words(text.replace(/^\s*#+/, ""));

/** 2: a good place for a picture. 1: only in a short lesson. 0: never. */
function rankOf(block: Block, next: Block | undefined): 0 | 1 | 2 {
  const text = words(block.text);
  // A diagram or a photograph, the Arabic line, the words that announce the list or the table right below.
  if (block.kind === "heading" || block.kind === "visual" || /<FreeMedImage\b/i.test(block.text) || text.length < 25 || ARABIC_RE.test(text) || /[:：]$/.test(text)) return 0;
  // A box, an aside, a short line, the words that a diagram or a photograph goes with.
  return block.kind === "quote" || ASIDE_RE.test(block.text) || text.length < 60 || next?.kind === "visual" ? 1 : 2;
}

function readLesson(lesson: string): Lesson {
  const blocks = lessonBlocks(lesson);
  const hasChapters = blocks.some(({ kind, text }) => kind === "heading" && CHAPTER_RE.test(text));
  const chapters: string[] = [];
  // Before the first chapter: a title and its subtitle.
  let inside = !hasChapters;
  const kept: { block: Block; chapter: number; rank: 0 | 1 | 2 }[] = [];
  blocks.forEach((block, i) => {
    if (block.kind === "heading" && CHAPTER_RE.test(block.text)) {
      const title = headingText(block.text);
      inside = !isOpeningStoryHeading(title) && !REPEATS_RE.test(title);
      if (inside) chapters.push(title);
    }
    if (inside) kept.push({ block, chapter: chapters.length - 1, rank: rankOf(block, blocks[i + 1]) });
  });

  const least = kept.filter(({ rank }) => rank === 2).length >= ENOUGH_ANCHORS ? 2 : 1;
  const outline: Lesson["outline"] = [];
  const anchors: Anchor[] = [];
  for (const { block, chapter, rank } of kept) {
    if (block.kind === "heading") outline.push({ heading: headingText(block.text) });
    else if (rank >= least) {
      outline.push({ anchor: anchors.length });
      anchors.push({ end: block.end, text: words(block.text), chapter });
    }
  }
  return { chapters, outline, anchors };
}

/** How many of the pictures each chapter gets, from the length of what can be illustrated there: at least one each while there are enough. */
export function shareOut(lengths: readonly number[], count: number): number[] {
  const shares = lengths.map((length) => (length > 0 ? 1 : 0));
  const order = lengths.map((_, i) => i).filter((i) => lengths[i] > 0);
  if (order.length === 0) return shares;
  if (order.length > count) {
    const largest = new Set([...order].sort((a, b) => lengths[b] - lengths[a]).slice(0, count));
    return lengths.map((_, i) => (largest.has(i) ? 1 : 0));
  }
  for (let left = count - order.length; left > 0; left -= 1) {
    const neediest = order.reduce((best, i) => (lengths[i] / (shares[i] + 1) > lengths[best] / (shares[best] + 1) ? i : best));
    shares[neediest] += 1;
  }
  return shares;
}

// ─── the request ───────────────────────────────────────────────────────────

/** What the model reads of a very long lesson: every block, each one shortened as much as it takes. */
const MAX_LESSON_CHARS = 90_000;
const BLOCK_CHARS = [1_200, 800, 560, 400, 300, 220, 150];

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max).replace(/\s+\S*$/, "")} […]`);

function lessonForModel({ outline, anchors }: Lesson): string {
  const size = BLOCK_CHARS.find((max) => anchors.reduce((sum, { text }) => sum + Math.min(text.length, max) + 8, 0) <= MAX_LESSON_CHARS) ?? BLOCK_CHARS[BLOCK_CHARS.length - 1];
  return outline.map((entry) => ("heading" in entry ? `\n### ${entry.heading}` : `[${entry.anchor + 1}] ${cut(anchors[entry.anchor].text, size)}`)).join("\n");
}

const systemPrompt = (count: number, perBlock: number) => `You are a physician and the medical illustrator of a reference university textbook. You receive a finished lesson, cut into numbered blocks. You choose the ${count} illustrations that make a student who knows nothing understand it, you say where each one goes, and you write the exact order for the artist.

Each illustration is shown alone, right after its block, without any caption: the student has just read the block, looks at the drawing, and understands at once.

WHERE
- Exactly ${count} illustrations, ${perBlock === 1 ? `on ${count} different blocks` : `never more than ${perBlock} on the same block`}. Only the blocks that begin with a number in square brackets can be chosen: "bloc" is that number.
- The block is the one that states the precise information drawn: a structure, a step of a mechanism, a lesion, a sign, an imaging or laboratory finding, an instrument, a gesture, a treatment at work. "extrait" copies 4 to 15 consecutive words of that block, letter for letter: the passage that the drawing shows.
- Follow the distribution over the chapters given with the lesson, as closely as the content allows.
- Leave out the blocks that only explain a word, make an everyday comparison, or give a date, a statistic or a classification.
- ${count} different scenes. When a structure comes back, show another step, another scale or another view of it, never the same picture twice.

"description": THE ORDER FOR THE ARTIST, in ENGLISH, 30 to 50 words
- One scene that can be drawn without having read the lesson: the exact structure (organ, side, level, layer, cell), the view (anterior view, coronal section, microscopic view, endoscopic view, frontal chest radiograph, axial CT slice…), the precise change that the block explains, made visible (colour, size, position, swelling, narrowing, leak, deposit, where what flows goes), and just enough around it to recognise the place.
- Medically exact and faithful to the block: right organ, right side, right layer, right direction of every change. Check it against the mechanism before you write it. Example, the accelerated ESR of an inflammatory syndrome: two identical vertical Westergren glass tubes side by side after one hour; in the left healthy tube the dark red cell column has barely sunk under a thin band of yellow plasma; in the right inflammatory tube it has sunk far lower, under a tall column of clear yellow plasma.
- What the eye cannot see is shown where it acts, by what it does to the tissue, never by a symbol. When a comparison is what explains (healthy and diseased, before and after), both states stand side by side in the same scene.
- Never an icon, a pictogram, a symbol, a metaphor, an everyday object standing for an organ, a flow chart, a graph, a curve, an ECG or any other tracing, a table, a form, a screen of figures, an arrow, a letter, a word, a number, a label or a logo.
- Sober: no nudity (genital, breast and pelvic subjects are internal anatomical sections), no gore; patients are ordinary dressed people, shown only as far as the sign requires.
- One line of plain text: no line break, no quotation mark, no vertical bar, no final full stop.

"legende": what the drawing shows, in the language of the lesson, 5 to 14 words, for a student who cannot see it.

Answer with ONE JSON object and nothing else, the illustrations in the order of the lesson:
{"illustrations":[{"marqueur":"${markerOf(1)}","bloc":12,"extrait":"…","legende":"…","description":"…"}, … up to "${markerOf(count)}"]}`;

function requestFor(lesson: Lesson, count: number, taken: readonly Draft[], perBlock: number): ChatMessageInput[] {
  const lengths = lesson.chapters.map((_, chapter) => lesson.anchors.filter((anchor) => anchor.chapter === chapter).reduce((sum, { text }) => sum + text.length, 0));
  const shares = shareOut(lengths, count);
  const guide = lesson.chapters.flatMap((title, i) => (shares[i] > 0 ? [`- ${title}: ${shares[i]}`] : []));
  const full = lesson.anchors.flatMap((_, anchor) => (taken.filter((draft) => draft.anchor === anchor).length >= perBlock ? [anchor + 1] : []));
  const already =
    taken.length > 0
      ? `\n\nALREADY ORDERED, not to be drawn again:\n${taken.map(({ anchor, legende }) => `- [${anchor + 1}] ${legende}`).join("\n")}\nOnly ${count} new ones are missing${full.length > 0 ? `, on other blocks than ${full.join(", ")}` : ""}.`
      : guide.length > 1
        ? `\n\nDISTRIBUTION of the ${count} illustrations over the chapters:\n${guide.join("\n")}`
        : "";
  return [
    { role: "system", content: systemPrompt(count, perBlock) },
    { role: "user", content: `THE LESSON:\n${lessonForModel(lesson)}${already}\n\nAnswer now with the JSON object of the ${count} illustrations.` },
  ];
}

// ─── the answer ────────────────────────────────────────────────────────────

/** Letters and digits alone: how a quote is compared with its block. */
const letters = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The quote is in the block, or nearly all its words are (a model that corrects an accent or skips an article). */
function quotes(block: string, quote: string): "exact" | "close" | null {
  const text = letters(block);
  const asked = letters(quote.replace(/\[…\]|…/g, " "));
  const asWords = asked.split(" ").filter(Boolean);
  if (asWords.length < 2) return null;
  if (` ${text} `.includes(` ${asked} `)) return "exact";
  const known = new Set(text.split(" "));
  const long = asWords.filter((word) => word.length > 3);
  return long.length >= 2 && long.filter((word) => known.has(word)).length >= long.length * 0.75 ? "close" : null;
}

const MIN_DESCRIPTION_CHARS = 60;
/** Twenty of them, with the instructions, stay within the length the image model already takes for the Slides. */
export const MAX_DESCRIPTION_CHARS = 340;
const MAX_CAPTION_CHARS = 160;

const oneLine = (value: unknown) => (typeof value === "string" ? value.replace(/[\s|]+/g, " ").trim() : "");

/** One line that fits between two bars of the sheet's order. */
function cleanDescription(value: unknown): string {
  const text = oneLine(value)
    .replace(/["“”«»]/g, "")
    .replace(/\[?IMG_\d+\]?[\s:.–-]*/gi, "")
    .replace(/ {2,}/g, " ")
    .trim();
  const short = text.length <= MAX_DESCRIPTION_CHARS ? text : text.slice(0, MAX_DESCRIPTION_CHARS).replace(/[\s,;:.]+\S*$/, "");
  return short.replace(/[\s,;:.]+$/, "");
}

interface Draft {
  anchor: number;
  legende: string;
  description: string;
}

/** The usable illustrations of an answer, on blocks still free, in the order of the lesson. */
function readAnswer(answer: Record<string, unknown>, { anchors }: Lesson, taken: readonly Draft[], perBlock: number): Draft[] {
  const drafts: Draft[] = [];
  const free = (anchor: number) => [...taken, ...drafts].filter((draft) => draft.anchor === anchor).length < perBlock;
  for (const item of Array.isArray(answer.illustrations) ? (answer.illustrations as Record<string, unknown>[]) : []) {
    const description = cleanDescription(item?.description);
    const legende = cut(oneLine(item?.legende).replace(/[*_`]+/g, ""), MAX_CAPTION_CHARS);
    const quote = oneLine(item?.extrait);
    if (description.length < MIN_DESCRIPTION_CHARS || !legende) continue;
    const named = Number(item.bloc) - 1;
    let anchor = anchors[named] && quotes(anchors[named].text, quote) ? named : -1;
    if (anchor < 0) {
      // A wrong number: the only block where the quoted words really stand.
      const found = anchors.flatMap(({ text }, i) => (quotes(text, quote) === "exact" ? [i] : []));
      if (found.length === 1) anchor = found[0];
    }
    if (anchor < 0 || !free(anchor) || [...taken, ...drafts].some((draft) => draft.description === description)) continue;
    drafts.push({ anchor, legende, description });
  }
  return drafts;
}

/** One too many goes where the pictures stand closest together. */
function trimTo(count: number, drafts: Draft[]): Draft[] {
  const kept = [...drafts].sort((a, b) => a.anchor - b.anchor);
  while (kept.length > count) {
    let crowded = 0;
    for (let i = 1; i < kept.length; i += 1) {
      const room = (at: number) => (kept[at + 1]?.anchor ?? Infinity) - (kept[at - 1]?.anchor ?? -Infinity);
      if (room(i) < room(crowded)) crowded = i;
    }
    kept.splice(crowded, 1);
  }
  return kept;
}

const PLAN_ATTEMPTS = 3;
const PLAN_ATTEMPT_MS = 90_000;
const PLAN_MIN_ATTEMPT_MS = 15_000;
const PLAN_MAX_TOKENS = 8_000;

/** The twenty orders of a lesson (withoutMarkers). Throws when it cannot have exactly twenty. */
export async function planPictures(text: string, deadlineAt: number): Promise<PictureOrder[]> {
  const lesson = readLesson(text);
  if (lesson.anchors.length < MIN_ANCHORS) throw new Error(`Leçon trop courte pour ${PICTURE_COUNT} illustrations (${lesson.anchors.length} emplacements).`);
  const perBlock = Math.ceil(PICTURE_COUNT / lesson.anchors.length);

  let drafts: Draft[] = [];
  let failure: unknown = null;
  for (let attempt = 1; attempt <= PLAN_ATTEMPTS && drafts.length < PICTURE_COUNT; attempt += 1) {
    const timeoutMs = Math.min(PLAN_ATTEMPT_MS, deadlineAt - Date.now());
    if (timeoutMs < PLAN_MIN_ATTEMPT_MS) break;
    try {
      const messages = requestFor(lesson, PICTURE_COUNT - drafts.length, drafts, perBlock);
      const answer = parseJsonResponse(await callDeepSeek(messages, { model: EXPLICATION_MODEL, maxTokens: PLAN_MAX_TOKENS, thinking: false, temperature: 0.3, jsonOutput: true, timeoutMs }));
      drafts = trimTo(PICTURE_COUNT, [...drafts, ...readAnswer(answer, lesson, drafts, perBlock)]);
    } catch (error) {
      failure = error;
    }
  }
  if (drafts.length < PICTURE_COUNT) throw failure ?? new Error(`${drafts.length} illustrations exploitables sur ${PICTURE_COUNT}.`);
  return numbered(drafts, lesson);
}

/** In reading order: the first picture of the lesson is [IMG_01], and the first cell of the sheet. */
const numbered = (drafts: readonly Draft[], { anchors }: Lesson): PictureOrder[] =>
  drafts.map(({ anchor, legende, description }, i) => ({ n: i + 1, marqueur: markerOf(i + 1), at: anchors[anchor].end, legende, description }));

/** A plan read back from the storage, or null when it is not one of this lesson. */
export function storedPlan(value: unknown, lesson: string): PictureOrder[] | null {
  const orders = (value as { illustrations?: unknown } | null | undefined)?.illustrations;
  if (!Array.isArray(orders) || orders.length !== PICTURE_COUNT) return null;
  let from = 0;
  for (const [i, order] of (orders as Partial<PictureOrder>[]).entries()) {
    if (order?.n !== i + 1 || typeof order.at !== "number" || order.at < from || order.at > lesson.length || !order.description || typeof order.legende !== "string") return null;
    from = order.at;
  }
  return orders as PictureOrder[];
}

// ─── the order of the sheet ────────────────────────────────────────────────

const SHEET_ORDER_START =
  "Generate a single ultra-sharp, professional medical textbook illustration sheet arranged strictly in a symmetrical 4 columns by 5 rows grid (20 equal rectangular cells, edge-to-edge layout). STRICT VISUAL RULES: NO main title, NO header, NO footer, NO captions, NO text labels, NO arrows with words anywhere. Only a tiny subtle number (1 to 20) in the top-left corner of each cell. Uniform pure white background (#FFFFFF) inside all 20 cells, separated by thin, clean light-gray dividing lines. Style: ultra-realistic, publication-grade medical atlas illustration (Frank Netter / Sobotta / photorealistic 3D anatomical rendering quality). Rich realistic textures, accurate tissue shading, glossy wet membranes, authentic radiological/histological/microscopic realism (X-ray, MRI, ultrasound, blood tubes, cells), consistent studio lighting and cohesive medical color palette across all 20 panels. STRICT NEGATIVE RULES: NO flat vector art, NO minimalist icons, NO clip art, NO cartoon, NO doodle, NO children's book style, NO oversimplified diagrams. Pedagogical clarity: each drawing must depict the EXACT medical mechanism, sign, imaging finding, or procedure described—no vague icons, no decorative clutter—so a medical student instantly understands the concept just by looking at the image alongside the text. Scale: maximize every drawing so it cleanly fills 85–90% of its cell. Panels (strictly match the exact course content): ";

/** The product owner's order for the sheet, word for word, with the twenty descriptions of this lesson. */
export function sheetOrder(descriptions: readonly string[]): string {
  if (descriptions.length !== PICTURE_COUNT) throw new Error(`${descriptions.length} descriptions au lieu de ${PICTURE_COUNT}.`);
  return `${SHEET_ORDER_START}${descriptions.map((description, i) => `${i + 1}. ${description}`).join(" | ")}.`;
}
