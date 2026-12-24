import type { Options } from "react-markdown";
import { groupAt, showFrom, wordStep, type GivenBlock, type GivenWord, type ShowRef, type WordClock, type WordGroup } from "@/components/assistant/calm/word-fades";
import { dominantDirection } from "@/lib/text-direction";

/**
 * What happens to a reply's Markdown between its parsing and the screen, in
 * this order: French spacing, callouts, tables, reading direction, quantities
 * kept in one piece, and the order the words appear in.
 *
 * One set of steps for a reply being written and for a finished one: the page
 * is never rebuilt when a paragraph ends, so nothing pops.
 */
export interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

export type RehypePlugin = NonNullable<Options["rehypePlugins"]>[number];
export type CalloutTone = "urgent" | "trap" | "answer" | "drug" | "compare" | "note";

const isElement = (node: HastNode | undefined, tag?: string): node is HastNode & { type: "element" } => node?.type === "element" && (tag === undefined || node.tagName === tag);
const isCode = (node: HastNode) => node.type === "element" && (node.tagName === "pre" || node.tagName === "code");

export function textOf(node: HastNode): string {
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(textOf).join("");
}

// --- French spacing ---------------------------------------------------------

/** A sign never opens a line alone: the space already written before « : ; ! ? » » becomes non-breaking. An apostrophe is a real one, also before a bold word (« l’**infarctus** »). */
function spaceFrench(node: HastNode) {
  if (isCode(node)) return;
  const children = node.children ?? [];
  for (const [index, child] of children.entries()) {
    if (child.type === "text" && child.value) {
      child.value = child.value.replace(/(\p{L})'(?=\p{L})/gu, "$1\u2019");
      if (children[index + 1]?.type === "element") child.value = child.value.replace(/(\p{L})'$/u, "$1\u2019");
      child.value = child.value
        .replace(/[ \t]+:/g, "\u00a0:")
        .replace(/[ \t]+([;!?»])/g, "\u202f$1")
        .replace(/«[ \t]+/g, "«\u202f");
    } else spaceFrench(child);
  }
}

// --- Short compounds ---------------------------------------------------------

const COMPOUND = /(\p{L}+(?:-\p{L}+)+[^\s\p{L}]*)/gu;
/** « Au-dessus », « est-il », « a-t-il », « P-R »: a line never ends on their hyphen. Longer ones still may. */
const isShortCompound = (piece: string) => piece.length <= 13 && piece.split("-").some((part) => part.length <= 3);

function keepCompounds(node: HastNode) {
  if (isCode(node) || !node.children) return;
  const next: HastNode[] = [];
  for (const child of node.children) {
    if (child.type !== "text" || !child.value?.includes("-")) {
      if (child.type === "element") keepCompounds(child);
      next.push(child);
      continue;
    }
    for (const piece of child.value.split(COMPOUND)) {
      if (!piece) continue;
      if (/\p{L}-\p{L}/u.test(piece) && isShortCompound(piece)) next.push({ type: "element", tagName: "span", properties: { className: ["calm-nb"] }, children: [{ type: "text", value: piece }] });
      else next.push({ type: "text", value: piece });
    }
  }
  node.children = next;
}

// --- Callouts ---------------------------------------------------------------

const TONES: [RegExp, CalloutTone][] = [
  [/^\s*(?:🚨|⛔|🛑|🔴)\ufe0f?\s*/u, "urgent"],
  [/^\s*(?:💡|⚠|🧠|🎯|🟡)\ufe0f?\s*/u, "trap"],
  [/^\s*✅\ufe0f?\s*/u, "answer"],
  [/^\s*(?:💊|💉)\ufe0f?\s*/u, "drug"],
  [/^\s*(?:🔍|🔎|🔬)\ufe0f?\s*/u, "compare"],
  [/^\s*(?:🟢|🔵)\ufe0f?\s*/u, "note"],
];

/**
 * « > 🚨 **Red flag** — text » (the exact line the assistant is told to write):
 * the emoji becomes the block's tone, its first bold words its title. Reading
 * the emoji, not the words, keeps it true in French, English and Arabic.
 */
function readCallouts(node: HastNode) {
  for (const child of node.children ?? []) {
    if (!isElement(child, "blockquote")) {
      if (child.type === "element" && !isCode(child)) readCallouts(child);
      continue;
    }
    const first = child.children?.find((part) => isElement(part, "p"));
    const opening = first?.children?.[0];
    let tone: CalloutTone = "note";
    if (first && opening?.type === "text" && opening.value) {
      for (const [pattern, name] of TONES) {
        const match = pattern.exec(opening.value);
        if (!match) continue;
        tone = name;
        opening.value = opening.value.slice(match[0].length);
        if (!opening.value) first.children = first.children?.slice(1);
        break;
      }
      const title = first.children?.find((part) => part.type !== "text" || (part.value ?? "").trim());
      if (tone !== "note" && isElement(title, "strong")) {
        first.children = first.children?.slice(first.children.indexOf(title));
        const rest = (first.children ?? []).slice(1);
        // The title gone, what followed its dash opens a sentence: « un sus-décalage… » → « Un sus-décalage… » — never « pH », « eGFR ».
        if (rest[0]?.type === "text")
          rest[0].value = (rest[0].value ?? "")
            .replace(/^[\s\u00a0\u202f]*[—–:-][\s\u00a0\u202f]*/, "")
            .replace(/^\s+/, "")
            .replace(/^[a-zà-ÿœæ](?=[a-zà-ÿœæ'’\s])/, (letter) => letter.toUpperCase());
        first.children = rest;
        child.children = [{ type: "element", tagName: "header", properties: {}, children: title.children ?? [] }, ...(child.children ?? [])];
        if (rest.length === 0 || !textOf(first).trim()) child.children = child.children.filter((part) => part !== first);
      }
    }
    child.properties = { ...(child.properties ?? {}), dataTone: tone };
  }
}

// --- Tables -----------------------------------------------------------------

const QUESTION_HEAD = /^\s*(?:questions?|recto|front|السؤال|سؤال)\s*$/i;
const ANSWER_HEAD = /^\s*(?:r[ée]ponses?|answers?|verso|back|الجواب|الإجابة|جواب)\s*$/i;

function readTables(node: HastNode) {
  for (const child of node.children ?? []) {
    if (!isElement(child, "table")) {
      if (child.type === "element" && !isCode(child)) readTables(child);
      continue;
    }
    const rows: HastNode[] = [];
    for (const part of child.children ?? []) for (const row of part.children ?? []) if (isElement(row, "tr")) rows.push(row);
    const head = (rows[0]?.children ?? []).filter((cell) => isElement(cell));
    const cards = head.length === 2 && QUESTION_HEAD.test(textOf(head[0])) && ANSWER_HEAD.test(textOf(head[1]));
    rows.forEach((row) => (row.children ?? []).filter((cell) => isElement(cell)).forEach((cell, column) => (cell.properties = { ...(cell.properties ?? {}), dataCol: column })));
    child.properties = { ...(child.properties ?? {}), dataCols: head.length, ...(cards ? { dataCards: true } : {}) };
  }
}

/** In rem, at the table's own size (.calm-table): a letter, a cell's inner edges, and the limits of a column. */
const LETTER = 0.47;
const EDGES = 1.25;
const NARROWEST = 6.5;
const LAST_NARROWEST = 8.75;
const WIDEST = 15;
/** A cell is happy on two or three lines. */
const CELL_LINES = 2.4;

/**
 * Each column's room, from the header and the first row alone: a table is
 * shown once these two are there, so its columns never move afterwards,
 * whatever the next rows bring.
 */
/** A timetable has nothing to recall: its cells are never offered to be hidden. */
const TIMETABLE = /^(?:jours?|dates?|heures?|horaires?|days?|times?|hours?|اليوم|النهار|الساعة)$/i;

function sizeColumns(node: HastNode) {
  for (const child of node.children ?? []) {
    if (!isElement(child, "table")) {
      if (child.type === "element" && !isCode(child)) sizeColumns(child);
      continue;
    }
    const rows: HastNode[] = [];
    for (const part of child.children ?? []) for (const row of part.children ?? []) if (isElement(row, "tr")) rows.push(row);
    const [head = [], first = []] = rows.slice(0, 2).map((row) => (row.children ?? []).filter((cell) => isElement(cell)));
    const room = (cell: HastNode | undefined) => {
      const text = cell ? textOf(cell).trim() : "";
      const longest = Math.max(0, ...text.split(/[ \n]+/).map((word) => word.length));
      return Math.max(longest * LETTER * 1.12, (text.length * LETTER) / CELL_LINES) + EDGES;
    };
    const widths = head.map((cell, column) => {
      const wanted = Math.max(room(cell), room(first[column]));
      if (column === 0) return Math.min(9, Math.max(7.25, wanted));
      // From four columns the table slides anyway: its last one takes the room of a long medical word.
      return Math.min(WIDEST, Math.max(column === head.length - 1 && column > 2 ? LAST_NARROWEST : NARROWEST, wanted));
    });
    child.properties = {
      ...(child.properties ?? {}),
      dataWidths: widths.map((width) => width.toFixed(2)).join(" "),
      ...(head[0] && TIMETABLE.test(textOf(head[0]).trim()) ? { dataPlan: true } : {}),
    };
  }
}

// --- Corrections ------------------------------------------------------------

/** « - **A.** Vrai : … »: the letter is the item's own mark, a dot before it says nothing more. */
function markLetters(node: HastNode) {
  for (const child of node.children ?? []) {
    if (child.type !== "element" || isCode(child)) continue;
    if (child.tagName === "li") {
      const body = child.children?.find((part) => isElement(part, "p")) ?? child;
      const first = body.children?.find((part) => part.type === "element" || (part.value ?? "").trim());
      if (isElement(first, "strong") && /^\s*[A-H]\s*[.):]?\s*$/.test(textOf(first))) child.properties = { ...(child.properties ?? {}), dataLetter: "" };
    }
    markLetters(child);
  }
}

// --- « Relire en 30 s » -------------------------------------------------------

/** Points of a list still shown when a reply is read again in thirty seconds. */
const BRIEF_POINTS = 2;

/** The points left out of the short reading (.calm-rest in app/copilot-calm.css). */
function markRest(root: HastNode) {
  for (const list of root.children ?? []) {
    if (!isElement(list, "ul") && !isElement(list, "ol")) continue;
    (list.children ?? [])
      .filter((item) => isElement(item, "li"))
      .slice(BRIEF_POINTS)
      .forEach((item) => (item.properties = { ...(item.properties ?? {}), className: ["calm-rest"] }));
  }
}

// --- Reading direction ------------------------------------------------------

const DIRECTED = new Set(["p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "header", "th", "td"]);
const DIRECTED_WHOLE = new Set(["blockquote", "ul", "ol", "table"]);
const ARABIC_LETTER = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/;
/** Longer than this without a single Arabic letter, a paragraph of an Arabic reply is a Latin text of its own. */
const SHORT_LATIN = 60;

type Direction = "ltr" | "rtl";

function directionOf(text: string, around: Direction): Direction {
  const own = dominantDirection(text);
  if (!own || own === around) return around;
  if (around === "ltr") return own;
  return ARABIC_LETTER.test(text) || text.trim().length <= SHORT_LATIN ? "rtl" : "ltr";
}

// --- Quantities in one piece ------------------------------------------------

const UNIT =
  "(?:ms|sec|s|min|h|mmHg|kPa|mg|µg|μg|mcg|ng|kg|g|mL|ml|cL|dL|L|mmol|µmol|μmol|mol|mEq|UI|IU|mV|mm|cm|µm|μm|nm|m|°C|bpm|Hz|kcal|%|ans?|mois|jours?|semaines?|days?|weeks?|months?|years?|hours?|heures?)(?:\\/(?:min|kg|j|jour|day|h|L|mL|ml|dL|mm|m²|s|24\\s?h|mmol|mol|[A-Za-z]{1,3}))*";
const SPACE = "[ \\u00a0\\u202f]?";
const NUMBER = "\\d+(?:[.,\\u202f\\u00a0]\\d+)*";
/** A sign, a number (or a range) and its unit: « ≥ 120 ms », « 120 à 200 ms », « 30 mL/kg », « 0,64 s ». */
const QUANTITY = new RegExp(`(?:[≥≤<>≈±~=]${SPACE})?${NUMBER}(?:${SPACE}(?:à|to|–|-|÷|×|\\/)${SPACE}${NUMBER})?(?:${SPACE}${UNIT}(?![\\p{L}\\p{N}]))?`, "gu");
const WORTH_KEEPING = /[≥≤<>≈±~=÷×\u00a0\u202f ]|[a-zµμ°%/]/i;

const bdi = (children: HastNode[]): HastNode => ({ type: "element", tagName: "bdi", properties: { dir: "ltr", className: ["calm-num"] }, children });

function keepTogether(value: string): string {
  return value.replace(/ /g, "\u00a0");
}

function splitQuantities(value: string): HastNode[] {
  const parts: HastNode[] = [];
  let from = 0;
  for (const match of Array.from(value.matchAll(QUANTITY))) {
    const at = match.index ?? 0;
    const found = match[0];
    const before = value[at - 1];
    // Part of a word or of a name (V1, DII, aVF2, T12): left alone.
    if (before && /[\p{L}\p{N}]/u.test(before)) continue;
    if (!WORTH_KEEPING.test(found) || found.length > 26) continue;
    if (at > from) parts.push({ type: "text", value: value.slice(from, at) });
    parts.push(bdi([{ type: "text", value: keepTogether(found) }]));
    from = at + found.length;
  }
  if (parts.length === 0) return [{ type: "text", value }];
  if (from < value.length) parts.push({ type: "text", value: value.slice(from) });
  return parts;
}

const HAS_MATH = /[\d≥≤<>≈±=+√⁰¹²³⁴-⁹⁺⁻₀-₉%°]/;
/** What an Arabic sentence can hold in one left-to-right piece: no Arabic letter, no bracket, no Arabic punctuation, no colon or dash that ends it. */
const LATIN_RUN = /[^\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff()[\]{}«»"\n—]+/g;

/**
 * In an Arabic sentence every Latin or numeric group is isolated, left to
 * right: « QTc > 500 ms » can no longer be mirrored into its opposite.
 */
function splitLatinRuns(value: string): HastNode[] {
  const parts: HastNode[] = [];
  let from = 0;
  for (const match of Array.from(value.matchAll(LATIN_RUN))) {
    const start = match.index ?? 0;
    const lead = /^[\s\u00a0\u202f.,:;!?·،؛؟–-]*/.exec(match[0])?.[0].length ?? 0;
    const tail = /[\s\u00a0\u202f.,:;!?·–-]*$/.exec(match[0].slice(lead))?.[0].length ?? 0;
    const core = match[0].slice(lead, match[0].length - tail);
    if (!core || !HAS_MATH.test(core)) continue;
    const at = start + lead;
    if (at > from) parts.push({ type: "text", value: value.slice(from, at) });
    // Short: one unbroken piece. Longer: its own quantities stay whole, its words may still wrap.
    parts.push(
      core.length <= 22
        ? bdi([{ type: "text", value: keepTogether(core) }])
        : { type: "element", tagName: "bdi", properties: { dir: "ltr" }, children: splitQuantities(core) }
    );
    from = at + core.length;
  }
  if (parts.length === 0) return [{ type: "text", value }];
  if (from < value.length) parts.push({ type: "text", value: value.slice(from) });
  return parts;
}

function keepQuantities(node: HastNode, direction: Direction) {
  if (isCode(node) || isElement(node, "bdi") || !node.children) return;
  const next: HastNode[] = [];
  for (const child of node.children) {
    if (child.type === "text" && child.value && HAS_MATH.test(child.value)) next.push(...(direction === "rtl" ? splitLatinRuns(child.value) : splitQuantities(child.value)));
    else {
      if (child.type === "element") keepQuantities(child, direction);
      next.push(child);
    }
  }
  // « **QTc** > 500 ms » in Arabic: the bold name and its threshold are one left-to-right piece.
  if (direction === "rtl") {
    for (let i = 0; i + 2 < next.length + 1; i++) {
      const name = next[i];
      if (!isElement(name, "strong") || ARABIC_LETTER.test(textOf(name))) continue;
      const gap = next[i + 1];
      const direct = isElement(gap, "bdi");
      const quantity = direct ? gap : next[i + 2];
      if (!direct && !(gap?.type === "text" && /^[ \u00a0\u202f]+$/.test(gap.value ?? ""))) continue;
      if (!isElement(quantity, "bdi") || !/^[≥≤<>≈±=]/.test(textOf(quantity))) continue;
      next.splice(i, direct ? 2 : 3, bdi(direct ? [name, quantity] : [name, { type: "text", value: "\u00a0" }, quantity]));
    }
  }
  node.children = next;
}

/**
 * The side of a list, a callout or a table. In an Arabic reply it stays on the
 * right while only its first Latin words are in (« QTc > 450 ms : … », « Piège
 * d'examen »): it must not cross the page once the Arabic ones arrive. A table
 * goes by its header, complete before the table shows.
 */
function wholeDirection(node: HastNode, around: Direction): Direction {
  if (node.tagName === "table") {
    const head = node.children?.find((part) => isElement(part, "thead")) ?? node;
    return dominantDirection(textOf(head)) ?? around;
  }
  return around === "rtl" ? "rtl" : (dominantDirection(textOf(node)) ?? around);
}

function direct(node: HastNode, around: Direction, inTable: boolean) {
  for (const child of node.children ?? []) {
    if (child.type !== "element" || isCode(child)) continue;
    let own = around;
    if (child.tagName && DIRECTED_WHOLE.has(child.tagName)) {
      own = wholeDirection(child, around);
      child.properties = { ...(child.properties ?? {}), dir: own };
    } else if (child.tagName && DIRECTED.has(child.tagName)) {
      // A cell or an item stays on its table's or list's side: numbers in an Arabic table line up on the right.
      own = directionOf(textOf(child), around);
      child.properties = { ...(child.properties ?? {}), dir: own };
      if (child.tagName !== "li" || !(child.children ?? []).some((part) => isElement(part, "p"))) {
        keepQuantities(child, own);
      }
    }
    direct(child, own, inTable || child.tagName === "table");
  }
}

export function calmReading(base: Direction): RehypePlugin {
  return () => (tree: unknown) => {
    const root = tree as HastNode;
    spaceFrench(root);
    readCallouts(root);
    readTables(root);
    markRest(root);
    markLetters(root);
    direct(root, base, false);
    sizeColumns(root);
    keepCompounds(root);
  };
}

export const CALM_READING: Record<Direction, RehypePlugin> = { ltr: calmReading("ltr"), rtl: calmReading("rtl") };

// --- The order words appear in ------------------------------------------------

/** A row, a drawing, a formula: one beat of its own. */
const UNIT_STEP_MS = 45;

function countUnits(node: HastNode): number {
  let count = 0;
  for (const child of node.children ?? []) {
    if (child.type === "text") count += child.value?.match(/\S+/g)?.length ?? 0;
    else if (isElement(child, "bdi") || isElement(child, "tr") || isCode(child) || isElement(child, "img") || isCitation(child)) count++;
    else count += countUnits(child);
  }
  return count;
}

const styled = (node: HastNode, delay: number) => {
  node.properties = { ...(node.properties ?? {}), style: `--d:${delay}ms` };
};

/** « [1](#cite-1) »: a citation's mark (lib/chat-citations.ts), one piece with one start. */
const isCitation = (node: HastNode) => isElement(node, "a") && String(node.properties?.href ?? "").startsWith("#cite-");

/** Gives every word of the block its start, in reading order, and its element: one for the words that start together (word-fades.ts). */
export function orderWords(options: { clock: WordClock; block: number }): (tree: unknown) => void {
  const { clock, block } = options;
  return (tree: unknown) => {
    const root = tree as HastNode;
    const { words: given, shows }: GivenBlock = clock.blocks.get(block) ?? { words: [], shows: new Map() };
    clock.blocks.set(block, { words: given, shows });
    const now = performance.now();
    const step = wordStep(Math.max(0, countUnits(root) - given.length));
    let rank = 0;
    // Only words given now join one another: what is on the page is never added to.
    let together: WordGroup | null = null;
    const next = (beat: number, isWord: boolean): GivenWord => {
      const index = rank++;
      if (given[index] === undefined) {
        const at = Math.max(now, clock.last + beat);
        clock.last = at;
        if (isWord) together = groupAt(clock, at, together);
        given[index] = { at, delay: Math.round(at - now), group: isWord ? together : null };
      }
      return given[index];
    };
    /** What comes with the word or the unit of that rank: its ref, made once. */
    const showWith = (index: number, options: { easing?: string; mark?: boolean }): ShowRef => {
      const key = `${options.mark ? "mark" : "unit"}${index}`;
      const known = shows.get(key);
      if (known) return known;
      const show = showFrom(clock, { at: given[index]?.at ?? now }, options);
      shows.set(key, show);
      return show;
    };

    const walk = (node: HastNode) => {
      if (!node.children) return;
      const children: HastNode[] = [];
      let open: { group: WordGroup | null; words: HastNode[] } | null = null;
      // What stands between two words goes with them if they are together, else between their elements.
      let space = "";
      const write = (into: HastNode[], value: string) => {
        const last = into[into.length - 1];
        if (last?.type === "text") last.value = (last.value ?? "") + value;
        else if (value) into.push({ type: "text", value });
      };
      const word = (piece: HastNode) => {
        const { group } = next(step, true);
        if (!open || !group || open.group !== group) {
          if (space) children.push({ type: "text", value: space });
          open = { group, words: [] };
          children.push({ type: "element", tagName: "span", properties: { className: ["calm-w"], ...(group ? { ref: group.show } : {}) }, children: open.words });
        } else write(open.words, space);
        space = "";
        if (piece.type === "text") write(open.words, piece.value ?? "");
        else open.words.push(piece);
      };
      const close = () => {
        if (space) children.push({ type: "text", value: space });
        space = "";
        open = null;
      };
      for (const child of node.children) {
        if (child.type === "text") {
          for (const part of (child.value ?? "").split(/([ \t\n\r]+)/)) {
            if (!part) continue;
            if (/^\s+$/.test(part) && !/[\u00a0\u202f]/.test(part)) space += part;
            else word({ type: "text", value: part });
          }
          continue;
        }
        if (isElement(child, "bdi") || isCitation(child) || isElement(child, "code")) {
          word(child);
          continue;
        }
        close();
        if (isElement(child, "tr")) {
          next(UNIT_STEP_MS, false);
          child.properties = { ...(child.properties ?? {}), show: showWith(rank - 1, { easing: "ease-out" }) };
        } else if (isCode(child) || isElement(child, "img")) styled(child, next(UNIT_STEP_MS, false).delay);
        else if (child.type === "element") {
          // A list item's mark and a callout's wash come with their first word.
          const before = rank;
          walk(child);
          if (child.tagName === "blockquote") styled(child, given[before]?.delay ?? 0);
          else if (child.tagName === "li") child.properties = { ...(child.properties ?? {}), ref: showWith(before, { mark: true }) };
        }
        children.push(child);
      }
      close();
      node.children = children;
    };
    walk(root);
  };
}

/**
 * What of an arriving reply can be shown without moving a word already on the
 * page: whole words only, and never a word whose neighbour, once it arrives,
 * would pull it to the next line (« 500 » before « ms », « rythme » before « : »).
 */
export function wholeWords(text: string): string {
  const line = text.lastIndexOf("\n") + 1;
  let cut = text.length;
  // At most a few steps: the longest group held back is a sign, a number and a unit.
  for (let steps = 0; steps < 6; steps++) {
    const space = text.lastIndexOf(" ", cut - 1);
    if (space < line) return text.slice(0, line);
    const following = text.slice(space + 1, cut);
    const before = text.slice(line, space).trimEnd();
    if (following && !/^[:;!?»%…]/.test(following) && !/(?:\d|[≥≤<>≈±=÷×«])$/.test(before)) return text.slice(0, space + 1);
    cut = space;
  }
  return text.slice(0, cut);
}
