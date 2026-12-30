/**
 * Which template each passage of an Explication gets.
 *
 * A lesson is plain Markdown (lib/ai/studio-prompts.ts): a passage says what it
 * is with the label that opens it (« ⚙️ Étape par étape : », « 🩺 Chez le
 * patient : », « 💊 Le maillon visé : »…). This rehype step reads the lesson's
 * tree and regroups each of these passages with the list under it, so the
 * reader (components/reader/ExplicationTemplates.tsx) can draw it as what it
 * is: a cascade, the pieces of a word, a treatment… No model, no image, no
 * library: only tree work, on the few thousand characters of one chunk
 * (lib/markdown-chunks.ts), which always ends at a heading — and so do all the
 * groups made here.
 *
 * THREE GUARANTEES (tests/explication/blocks.test.ts)
 *  - The text of the lesson does not move by one character. What a template
 *    shows its own way (a number, an arrow, an emoji, a colon) stays in the
 *    page, out of sight (`lesson-quiet`): a student's highlights are positions
 *    in that text (lib/reading/text-index.ts). The one touch is a space that
 *    becomes unbreakable, which highlights read as a space.
 *  - Every paragraph a reading position can be anchored on still is one, with
 *    the same text (`anchor`, lib/reading/scroll-memory.ts): a lesson opens
 *    where the student left it.
 *  - Whatever is not recognised keeps its usual look: lessons saved before
 *    these labels existed simply get the templates of the ones they have.
 *
 * No lookbehind in these expressions: iPhones on iOS 15/16 reject the file.
 */

import { CALLOUT_MARKER_RE, calloutKind, calloutLabel } from "@/lib/medical-callouts";
import { isOpeningStoryHeading } from "@/lib/explication-sections";

/** An HTML tree node, as far as this step needs it. */
export interface HtmlNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HtmlNode[];
}

export type BlockKind = "word" | "image" | "chain" | "loop" | "patient" | "place" | "figures" | "time" | "reason" | "drug" | "film" | "plan";
export type NoteTone = "tip" | "danger" | "caution" | "key" | "note" | "closing";

const KIND_BY_MARKER: Record<string, BlockKind> = {
  "🔤": "word",
  "💡": "image",
  "⚙": "chain",
  "🔁": "loop",
  "🩺": "patient",
  "🧭": "place",
  "📏": "figures",
  "⏳": "time",
  "🔎": "reason",
  "💊": "drug",
};
const MARKERS = Object.keys(KIND_BY_MARKER).join("|");
const BLOCK_MARKER_RE = new RegExp(`^\\s*(${MARKERS})\\uFE0F?\\s*`, "u");
/** The same, in the middle of a paragraph: after a full stop, a colon or a line break, just before its bold label. */
const INNER_MARKER_RE = new RegExp(`(^\\s*|[.!?…»):]\\s+|\\n\\s*)(?:${MARKERS})\\uFE0F?\\s*$`, "u");

// ─── small tree helpers ────────────────────────────────────────────────────

const element = (tagName: string, properties: Record<string, unknown>, children: HtmlNode[]): HtmlNode => ({ type: "element", tagName, properties, children });
const text = (value: string): HtmlNode => ({ type: "text", value });
/** Text of the lesson that its template shows another way: still in the page, out of sight. */
const quiet = (value: string): HtmlNode => element("lesson-quiet", {}, [text(value)]);

const isElement = (node: HtmlNode | undefined, ...names: string[]): node is HtmlNode & { type: "element" } => node?.type === "element" && names.includes(node.tagName ?? "");
const isText = (node: HtmlNode | undefined): node is HtmlNode & { type: "text"; value: string } => node?.type === "text" && typeof node.value === "string";
const isBlank = (node: HtmlNode) => isText(node) && !node.value.trim();

export function textOf(node: HtmlNode | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(textOf).join("");
}

/** `nodes` without the first `length` characters of its first text node. */
function dropStart(nodes: HtmlNode[], length: number): HtmlNode[] {
  const [first, ...rest] = nodes;
  const value = (first.value ?? "").slice(length);
  return value ? [text(value), ...rest] : rest;
}

const push = (list: HtmlNode[], value: string, as: (value: string) => HtmlNode = text) => {
  if (value) list.push(as(value));
};

const hasWords = (nodes: HtmlNode[]) => nodes.some((node) => !isBlank(node));

/** An ordinary word in lower case (or « l'… ») — not « pH », « p53 », « mRNA » or « mmol ». */
const PLAIN_WORD_RE = /^\s*[«"(]?\s*(?:(?!(?:m?mol|min|bpm|kcal)\b)[a-zà-öø-ÿœæ]{3,}(?![\wÀ-ÖØ-ÞŒÆ²³½])|(?:le|la|un|en|il|on|ce|de|du|au|si|et|ou|sa|se|tu|ne|ni|by|it|in|is|an|as|at|be|to|of|or|no|so|we)(?!\w)|(?:[cdjlmnst]|qu|jusqu|lorsqu|puisqu)['’]|à\s)/;
/** Words written after a colon that now open a line of their own: the page draws their capital letter (the lesson's own letter does not change). */
const opening = (nodes: HtmlNode[]) => (PLAIN_WORD_RE.test(nodes.map(textOf).join("")) ? { cap: 1 } : {});

// ─── the label that opens a passage ────────────────────────────────────────

const MAX_LABEL_CHARS = 60;
const COLON_AFTER_RE = /^\s*[:：]\s*/;
const COLON_END_RE = /\s*[:：]\s*$/;

/** The bold words that name a passage, their colon out of sight; null when `nodes` opens with something else (« **hypo-** = en dessous »). */
function readLabel(nodes: HtmlNode[]): { name: string; label: HtmlNode[]; rest: HtmlNode[] } | null {
  const [first, second] = nodes;
  if (!isElement(first, "strong")) return null;
  const bold = textOf(first);
  if (!bold.trim() || bold.length > MAX_LABEL_CHARS) return null;
  const inside = COLON_END_RE.exec(bold);
  const after = !inside && isText(second) ? COLON_AFTER_RE.exec(second.value) : null;
  if (!inside && !after) return null;
  const colon = inside ? inside[0] : after![0];
  const name = inside ? bold.slice(0, inside.index) : bold;
  let rest = nodes.slice(1);
  if (after) rest = dropStart(rest, colon.length);
  const label = [element("lesson-name", {}, [text(name)]), quiet(colon)];
  // The space between the label and what follows it.
  if (inside && isText(rest[0])) {
    const space = /^\s*/.exec(rest[0].value)![0];
    if (space) {
      label.push(quiet(space));
      rest = dropStart(rest, space.length);
    }
  }
  return { name, label, rest };
}

/** « **Grossesse : ni IEC, ni ARA2.** Le rein du fœtus… »: the bold sentence that opens a box is its title. */
function readTitle(nodes: HtmlNode[]): { name: string; label: HtmlNode[]; rest: HtmlNode[] } | null {
  const [first, ...rest] = nodes;
  const bold = isElement(first, "strong") ? textOf(first) : "";
  const stop = /[.!?…]\s*$/.exec(bold);
  if (!stop || bold.length > MAX_LABEL_CHARS + 20 || !hasWords(rest)) return null;
  // A title takes no full stop; the lesson's stays, out of sight.
  const shown = stop[0].startsWith(".") ? bold.slice(0, stop.index) : bold;
  const label = [element("lesson-name", {}, [text(shown)])];
  push(label, bold.slice(shown.length), quiet);
  return { name: shown, label, rest };
}

interface Passage {
  kind: BlockKind;
  label: HtmlNode[];
  rest: HtmlNode[];
  named: boolean;
}

/** « ⚙️ **Étape par étape :** … »: the passage these words open, or null for ordinary words. */
function readMarker(children: HtmlNode[]): Passage | null {
  let [first] = children;
  let nodes = children.slice(1);
  // « **⚙️ Étape par étape :** … »: the emoji inside the bold label.
  const inBold = isElement(first, "strong") && isText(first.children?.[0]) ? first : null;
  if (inBold) first = inBold.children![0];
  if (!isText(first)) return null;
  const marker = BLOCK_MARKER_RE.exec(first.value);
  if (!marker) return null;
  const after = first.value.slice(marker[0].length);
  if (inBold) nodes = [element("strong", {}, [...(after ? [text(after)] : []), ...inBold.children!.slice(1)]), ...nodes];
  else if (after) nodes = [text(after), ...nodes];
  const named = readLabel(nodes);
  return { kind: KIND_BY_MARKER[marker[1]], label: [quiet(marker[0]), ...(named?.label ?? [])], rest: named?.rest ?? nodes, named: named !== null };
}

/** « …chez le sujet âgé. 🔤 **hypo-** = en dessous… »: a passage opened on the way starts a piece of its own. */
function splitPassages(nodes: HtmlNode[]): HtmlNode[][] {
  const pieces: HtmlNode[][] = [[]];
  nodes.forEach((node, index) => {
    const inner = isText(node) && isElement(nodes[index + 1], "strong") ? INNER_MARKER_RE.exec(node.value) : null;
    if (!isText(node) || !inner) return void pieces[pieces.length - 1].push(node);
    const at = inner.index + inner[1].length;
    push(pieces[pieces.length - 1], node.value.slice(0, at));
    if (hasWords(pieces[pieces.length - 1])) pieces.push([]);
    pieces[pieces.length - 1].push(text(node.value.slice(at)));
  });
  return pieces;
}

/** `nodes` cut after their first sentence. */
function firstSentence(nodes: HtmlNode[]): [HtmlNode[], HtmlNode[]] {
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    if (!isText(node)) continue;
    for (const stop of Array.from(node.value.matchAll(/[.!?…]\s*»?\s+/g))) {
      const end = stop.index! + stop[0].length;
      const next = node.value.slice(end);
      if (ABBREVIATION_RE.test(node.value.slice(0, stop.index)) || !/^[\s«"(]*[A-ZÀ-ÖØ-ÞŒ]/.test(next || textOf(nodes[index + 1]))) continue;
      return [[...nodes.slice(0, index), text(node.value.slice(0, end))], [...(next ? [text(next)] : []), ...nodes.slice(index + 1)]];
    }
  }
  return [nodes, []];
}

// ─── 🔤 a word taken apart ─────────────────────────────────────────────────

const MEANING_RE = /^\s*(?:[=:]|(?=\())\s*/;
const isPiece = (nodes: HtmlNode[], at: number) => isElement(nodes[at], "strong") && isText(nodes[at + 1]) && MEANING_RE.test(nodes[at + 1].value!);
/** The end of a meaning inside a sentence: a full stop, a semicolon, a colon, or « donc … ». */
const MEANING_STOP_RE = /\s*[;.:]\s+(?=\S)|,?\s+(?=(?:donc|so)\s)/g;
/** The end of a meaning just before the next piece. */
const BEFORE_PIECE_RE = /(?:\s*[;.,+]\s*|\s+(?:et|puis|and|then)\s+|\s+)$/;
/** « ex. », « lat. »: a full stop that ends nothing. */
const ABBREVIATION_RE = /(?:^|[\s(])(?:ex|lat|gr|cf|env|vs|fig|c\.-à-d|e\.g|i\.e)$/i;

/** Where the meaning that `nodes` starts with stops (outside brackets), and whether another piece comes right after; null when it takes everything. */
function endOfMeaning(nodes: HtmlNode[]): { node: number; start: number; end: number; next: boolean } | null {
  let depth = 0;
  for (let node = 0; node < nodes.length; node++) {
    const current = nodes[node];
    if (!isText(current)) continue;
    const { value } = current;
    let read = 0;
    const readTo = (limit: number) => {
      for (; read < limit; read++) depth += value[read] === "(" ? 1 : value[read] === ")" ? -1 : 0;
    };
    for (const stop of Array.from(value.matchAll(MEANING_STOP_RE))) {
      readTo(stop.index!);
      if (depth > 0 || ABBREVIATION_RE.test(value.slice(0, stop.index))) continue;
      return { node, start: stop.index!, end: stop.index! + stop[0].length, next: false };
    }
    readTo(value.length);
    const tail = depth <= 0 && isPiece(nodes, node + 1) ? BEFORE_PIECE_RE.exec(value) : null;
    if (tail) return { node, start: tail.index, end: value.length, next: true };
  }
  return null;
}

const CONCLUSION_RE = /^(?:donc|so|soit|d['’]où|autrement dit|therefore|hence)\s/i;
/** A few more words stay in the box; longer, they are the lesson going on. */
const MAX_WORD_NOTE_CHARS = 180;

/** « **hypo-** = en dessous, **-émie** = dans le sang ; donc … »: one tile per piece, what they mean together, and what the paragraph goes on to say (`after`). */
function wordBody(nodes: HtmlNode[]): { inside: HtmlNode[]; after: HtmlNode[] } {
  const tiles: HtmlNode[] = [];
  let rest = nodes;
  let stop = "";
  while (isPiece(rest, 0)) {
    const equals = MEANING_RE.exec(rest[1].value!)![0];
    const opened = dropStart(rest.slice(1), equals.length);
    const end = endOfMeaning(opened);
    const tile = [element("lesson-name", {}, rest[0].children ?? [])];
    push(tile, equals, quiet);
    tiles.push(element("lesson-tile", {}, tile));
    if (!end) {
      tile.push(element("lesson-meaning", {}, opened));
      rest = [];
      break;
    }
    const { value } = opened[end.node] as HtmlNode & { value: string };
    const last = value.slice(0, end.start);
    stop = value.slice(end.start, end.end);
    tile.push(element("lesson-meaning", {}, [...opened.slice(0, end.node), ...(last ? [text(last)] : [])]));
    push(tile, stop, quiet);
    rest = [...(value.slice(end.end) ? [text(value.slice(end.end))] : []), ...opened.slice(end.node + 1)];
    if (!end.next) break;
  }
  const inside = tiles.length > 0 ? [element("lesson-tiles", {}, tiles)] : [];
  if (tiles.length > 0 && hasWords(rest) && (stop.includes(":") || CONCLUSION_RE.test(textOf(rest[0])))) {
    const [meaning, others] = firstSentence(rest);
    inside.push(element("lesson-result", opening(meaning), meaning));
    rest = others;
  }
  if (!hasWords(rest)) return { inside: [...inside, ...rest], after: [] };
  const room = tiles.length > 0 ? MAX_WORD_NOTE_CHARS : MAX_WORD_NOTE_CHARS * 2;
  if (rest.map(textOf).join("").length <= room) return { inside: [...inside, element("lesson-text", opening(rest), rest)], after: [] };
  if (tiles.length > 0) return { inside, after: rest };
  const [first, others] = firstSentence(rest);
  return { inside: [element("lesson-text", opening(first), first)], after: others };
}

// ─── ⚙️ steps written in one paragraph ─────────────────────────────────────

const ARROW = "(?:➔|➜|➝|➞|→|⟶|⇒)";
const ARROW_RE = new RegExp(`\\s*${ARROW}\\s*`, "g");

/** Cuts inline `nodes` at the given places of their text nodes; each cut's own characters go out of sight, at the head of the piece they open. */
function cutAt(nodes: HtmlNode[], cuts: { node: number; start: number; end: number }[]): { mark: string; nodes: HtmlNode[] }[] {
  const pieces: { mark: string; nodes: HtmlNode[] }[] = [{ mark: "", nodes: [] }];
  let next = 0;
  nodes.forEach((current, index) => {
    let from = 0;
    for (; next < cuts.length && cuts[next].node === index; next++) {
      const { start, end } = cuts[next];
      push(pieces[pieces.length - 1].nodes, current.value!.slice(from, start));
      pieces.push({ mark: current.value!.slice(start, end), nodes: [] });
      from = end;
    }
    if (from === 0) pieces[pieces.length - 1].nodes.push(current);
    else push(pieces[pieces.length - 1].nodes, current.value!.slice(from));
  });
  return pieces;
}

/** « 1. … ➔ 2. … ➔ 3. … »: the places where each numbered step begins, in order from 1. After an arrow when the chain has some (« un diabète de type 2. Puis… » opens no step). */
function numberedCuts(nodes: HtmlNode[]) {
  const cuts: { node: number; start: number; end: number }[] = [];
  const arrowed = new RegExp(ARROW).test(nodes.map((node) => (isText(node) ? node.value : "")).join(""));
  nodes.forEach((node, index) => {
    if (!isText(node)) return;
    let from = 0;
    for (;;) {
      const n = cuts.length + 1;
      // The sign before the number stays with the step it ends.
      const before = n === 1 ? "(^|[\\s:])" : arrowed ? "()" : "([.;,:]|^)";
      const match = new RegExp(`${before}(${n > 1 && arrowed ? `\\s*${ARROW}` : ""}\\s*${n}[.)]\\s+)`).exec(node.value.slice(from));
      if (!match) return;
      const start = from + match.index + match[1].length;
      cuts.push({ node: index, start, end: start + match[2].length });
      from = start + match[2].length;
    }
  });
  return cuts;
}

/** « A ➔ B ➔ C »: every arrow. */
function arrowCuts(nodes: HtmlNode[]) {
  return nodes.flatMap((node, index) => (isText(node) ? Array.from(node.value.matchAll(ARROW_RE)).map((match) => ({ node: index, start: match.index!, end: match.index! + match[0].length })) : []));
}

/** Longer than this between two arrows, it is a paragraph with arrows in it, not a chain. */
const MAX_LINK_CHARS = 260;

/** The steps of a chain written as one paragraph, and what comes before them; null when it is only prose. */
function inlineSteps(nodes: HtmlNode[]): { intro: HtmlNode[]; steps: HtmlNode } | null {
  const steps = (pieces: { mark: string; nodes: HtmlNode[] }[]) => element("lesson-list", { steps: 1 }, pieces.map(({ mark, nodes: step }) => line(step, "chain", mark)));
  const numbered = numberedCuts(nodes);
  if (numbered.length >= 2) {
    const [intro, ...links] = cutAt(nodes, numbered);
    return { intro: intro.nodes, steps: steps(links) };
  }
  const arrows = arrowCuts(nodes);
  if (arrows.length < 2) return null;
  const links = cutAt(nodes, arrows);
  return links.slice(0, -1).some((link) => link.nodes.map(textOf).join("").length > MAX_LINK_CHARS) ? null : { intro: [], steps: steps(links) };
}

// ─── the lines of a list ───────────────────────────────────────────────────

/** The five levels of the zoom, from the molecule to the patient. */
const ZOOM_LEVELS: readonly RegExp[] = [
  /^(?:mol[ée]cul(?:e|es|aire)|ions?|ionique|g[èe]nes?|molecular|genes?)$/i,
  /^(?:cellul(?:e|es|aire)|cells?|cellular)$/i,
  /^(?:tissus?|tissulaire|tissues?)$/i,
  /^(?:organes?|vaisseaux?|organs?|vessels?)$/i,
  /^(?:patiente?s?|corps|corps entier|organisme|body|whole body)$/i,
];
const AFTER_ZOOM_RE = /^\s*(?:—|–|-|:|,)?\s*/;
const REFERENCE_RE = /^\s*\((?:étapes?|etapes?|steps?)\s+\d[^()]{0,24}\)/i;
const AFTER_TERM_RE = /^\s*(?::|：|=|—|–|-(?=\s)|➔|→)\s*/;
/** « **MAPA** (mesure ambulatoire de la pression artérielle) : … »: what a short name stands for. */
const GLOSS_RE = /^\s*\([^()]{2,90}\)(?=\s*(?::|：|=|—|–))/;
const MAX_TERM_CHARS = 110;

/** The bold words a line opens with when they stand apart from its text (« **Créatinine** : … », « **La rénine coupe l'angiotensinogène.** … »), with the step they refer to. */
function readTerm(nodes: HtmlNode[]): { head: HtmlNode[]; body: HtmlNode[] } | null {
  const [first, ...rest] = nodes;
  if (!isElement(first, "strong")) return null;
  const bold = textOf(first);
  if (bold.length > MAX_TERM_CHARS) return null;
  const inside = COLON_END_RE.exec(bold);
  const following = isText(rest[0]) ? rest[0].value : "";
  const reference = REFERENCE_RE.exec(following)?.[0] ?? "";
  const gloss = reference ? "" : GLOSS_RE.exec(following)?.[0] ?? "";
  const separator = AFTER_TERM_RE.exec(following.slice(reference.length + gloss.length))?.[0] ?? "";
  // « **Un sujet jeune** dont la tension… »: bold words of a sentence, not a term.
  if (!inside && !reference && !separator && !/[.?!]\s*$/.test(bold) && !rest.every(isBlank)) return null;
  const head = [element("lesson-term", reference ? { inline: 1 } : {}, inside && first.children?.length === 1 ? [text(bold.slice(0, inside.index)), quiet(inside[0])] : first.children ?? [])];
  push(head, reference, (value) => element("lesson-step", {}, [text(value)]));
  push(head, gloss, (value) => element("lesson-gloss", {}, [text(value)]));
  push(head, separator, quiet);
  const cut = reference.length + gloss.length + separator.length;
  return { head, body: cut > 0 ? dropStart(rest, cut) : rest };
}

/** « la cible ➔ l'action ➔ l'effet »: one line of a treatment, link by link. */
function hops(nodes: HtmlNode[]): HtmlNode[] {
  const cuts = arrowCuts(nodes);
  if (cuts.length === 0) return nodes;
  return [element("lesson-hops", {}, cutAt(nodes, cuts).map(({ mark, nodes: hop }) => element("lesson-hop", {}, [...(mark ? [quiet(mark)] : []), ...hop])))];
}

/** What a line says after its term, with the words it takes apart on the way. */
function lineBody(nodes: HtmlNode[], kind: BlockKind | "rows"): HtmlNode[] {
  const say = (words: HtmlNode[]) => (hasWords(words) ? [element("lesson-body", opening(words), kind === "drug" || kind === "loop" ? hops(words) : words)] : words);
  return splitPassages(nodes).flatMap((piece) => {
    const passage = readMarker(piece);
    if (!passage) return say(piece);
    const { block, after } = blockOf(passage);
    return [block, ...say(after)];
  });
}

/** One line of a passage: its zoom level (a chain), its term, its text. `mark` is what separated it from the line before, in a chain written as a paragraph. */
function line(nodes: HtmlNode[], kind: BlockKind | "rows", mark = ""): HtmlNode {
  const lead = Math.max(0, nodes.findIndex((node) => !isBlank(node)));
  const head: HtmlNode[] = [...(mark ? [quiet(mark)] : []), ...nodes.slice(0, lead)];
  let body = nodes.slice(lead);
  let level = 0;
  if (kind === "chain" && isElement(body[0], "em", "strong")) {
    const word = textOf(body[0]).replace(COLON_END_RE, "").trim();
    level = ZOOM_LEVELS.findIndex((names) => names.test(word)) + 1;
    if (level > 0) {
      head.push(element("lesson-zoom", { level }, body[0].children ?? []));
      body = body.slice(1);
      const separator = isText(body[0]) ? AFTER_ZOOM_RE.exec(body[0].value)![0] : "";
      push(head, separator, quiet);
      if (separator) body = dropStart(body, separator.length);
    }
  }
  const term = readTerm(body);
  if (term) {
    head.push(...term.head);
    body = term.body;
  }
  return element("lesson-item", level ? { level } : {}, [...head, ...lineBody(body, kind)]);
}

/** A list, each of its lines read as its passage asks. */
function lines(list: HtmlNode, kind: BlockKind | "rows"): HtmlNode {
  const steps = kind === "chain" || kind === "reason" || (kind === "rows" && list.tagName === "ol");
  const properties = { ...(steps ? { steps: 1 } : {}), ...(kind === "rows" ? { rows: 1 } : {}), ...(typeof list.properties?.start === "number" ? { start: list.properties.start } : {}) };
  return element(
    "lesson-list",
    properties,
    (list.children ?? []).map((entry) => {
      if (!isElement(entry, "li")) return entry;
      const children = entry.children ?? [];
      const at = children.findIndex((node) => !isBlank(node));
      // A list with blank lines between its lines: each one is a paragraph of its own.
      const loose = isElement(children[at], "p");
      const inner = loose ? at + 1 : children.findIndex((node) => isElement(node, "ul", "ol", "p", "pre", "blockquote", "table"));
      const whole = line(loose ? children[at].children ?? [] : inner < 0 ? children : children.slice(0, inner), kind);
      return element("lesson-item", whole.properties ?? {}, [...(loose ? children.slice(0, at) : []), ...(whole.children ?? []), ...(inner < 0 ? [] : children.slice(inner))]);
    })
  );
}

/** A plain list whose lines nearly all open with a term (« - **Créatinine** : … »). */
function opensWithTerms(list: HtmlNode): boolean {
  const items = (list.children ?? []).filter((node) => isElement(node, "li"));
  const termed = items.filter((entry) => {
    const children = (entry.children ?? []).filter((node) => !isBlank(node));
    return readTerm(isElement(children[0], "p") ? (children[0].children ?? []).filter((node) => !isBlank(node)) : children) !== null;
  });
  return items.length >= 2 && termed.length >= Math.ceil(items.length * 0.6);
}

// ─── one passage ───────────────────────────────────────────────────────────

/**
 * The block a passage becomes, and the end of its paragraph when it goes on
 * about something else. Its first child holds the paragraph itself, for the
 * reading position; `apart`: the label was a paragraph of its own.
 */
function blockOf({ kind, label, rest, named }: Passage, apart = false): { block: HtmlNode; after: HtmlNode[] } {
  const children: HtmlNode[] = [element("lesson-label", apart ? { anchor: 1 } : {}, label)];
  let after: HtmlNode[] = [];
  const steps = kind === "chain" ? inlineSteps(rest) : null;
  if (!hasWords(rest)) children.push(...rest);
  else if (steps) {
    children.push(...(hasWords(steps.intro) ? [element("lesson-text", opening(steps.intro), steps.intro)] : steps.intro), steps.steps);
  } else if (kind === "word") {
    const word = wordBody(rest);
    children.push(...word.inside);
    after = word.after;
  } else {
    children.push(element("lesson-text", opening(rest), kind === "loop" || kind === "drug" ? hops(rest) : rest));
  }
  const said = apart ? children.find((child, index) => index > 0 && child.type === "element") : undefined;
  if (said) said.properties = { ...said.properties, anchor: 1 };
  const head = element("lesson-opening", { kind, ...(named ? {} : { bare: 1 }), ...(apart ? {} : { anchor: 1 }) }, children);
  return { block: element("lesson-block", { kind }, [head]), after };
}

// ─── paragraphs ────────────────────────────────────────────────────────────

const QUESTION_RE = /^\s*(?:Pourquoi|Comment|À quoi|Que se passe|Et si|D['’]où|Why|How|What)\b[^.!?;]{0,110}\?(?=\s+\S)/;
const ARABIC_LABEL_RE = /^\s*(?:✦\s*)?(?:ملخص(?:\s+بالعربية)?|الخلاصة|خلاصة)\s*[:：]\s*/;

function isArabic(value: string): boolean {
  const arabic = value.match(/[\u0600-\u06FF]/g)?.length ?? 0;
  const latin = value.match(/[A-Za-zÀ-ÿ]/g)?.length ?? 0;
  return arabic >= 12 && arabic > latin * 1.5;
}

/** « *ملخص بالعربية : …* »: the line in Arabic, its label apart. */
function arabicLine(paragraph: HtmlNode): HtmlNode {
  const nodes = paragraph.children ?? [];
  const holder = nodes.length === 1 && isElement(nodes[0], "em") ? nodes[0].children ?? [] : nodes;
  const label = isText(holder[0]) ? ARABIC_LABEL_RE.exec(holder[0].value)?.[0] : undefined;
  if (!label) return element("lesson-arabic", {}, [element("lesson-body", {}, holder)]);
  const colon = COLON_END_RE.exec(label)![0];
  return element("lesson-arabic", {}, [element("lesson-name", {}, [text(label.slice(0, label.length - colon.length))]), quiet(colon), element("lesson-body", {}, dropStart(holder, label.length))]);
}

function paragraph(node: HtmlNode): HtmlNode {
  const children = node.children ?? [];
  if (!hasWords(children)) return node;
  if (isArabic(textOf(node))) return arabicLine(node);
  const [first, ...rest] = children;
  if (isElement(first, "strong")) {
    const bold = textOf(first).trim();
    // « **1. L'activation du système rénine-angiotensine.** » alone on its line: a title in all but name.
    if (rest.every(isBlank) && bold.length <= 160) {
      const number = isText(first.children?.[0]) ? /^\s*\d{1,2}[.)]\s+/.exec(first.children![0].value!)?.[0] : undefined;
      if (!number) return element("lesson-title", {}, children);
      return element("lesson-title", { number: number.replace(/\D/g, "") }, [element("strong", {}, [quiet(number), ...dropStart(first.children!, number.length)]), ...rest]);
    }
    if (bold.length <= 160 && /[?？]$/.test(bold)) return element("lesson-ask", {}, [element("lesson-name", {}, first.children ?? []), ...rest]);
    // « **Le cœur.** Il s'épaissit… »
    if (bold.length <= 60 && /[.:]$/.test(bold) && bold.split(/\s+/).length <= 8) return element("lesson-lead", {}, [element("lesson-name", {}, first.children ?? []), ...rest]);
  }
  if (isText(first)) {
    const question = QUESTION_RE.exec(first.value)?.[0];
    if (question) return element("lesson-ask", {}, [element("lesson-name", {}, [text(question)]), ...dropStart(children, question.length)]);
    if (/^\s*✦\s/.test(first.value)) {
      const star = /^\s*✦\s+/.exec(first.value)![0];
      return element("lesson-star", {}, [quiet(star), ...dropStart(children, star.length)]);
    }
  }
  return node;
}

// ─── boxes ─────────────────────────────────────────────────────────────────

const CLOSING_LABEL_RE = /l['’]essentiel|key idea|in one sentence|en une phrase/i;
const TIP_LABEL_RE = /astuce|prof(?:essor)?['’]?s?['’]? tip/i;

/** Removes the coloured marker of a box from its first words, exactly as the plain reader does (MedicalMarkdown's stripLeadingMarker). */
function withoutMarker(nodes: HtmlNode[]): HtmlNode[] {
  let done = false;
  const walk = (node: HtmlNode): HtmlNode => {
    if (done) return node;
    if (node.type === "text") {
      if (!node.value?.trim()) return node;
      done = true;
      return text(node.value.replace(CALLOUT_MARKER_RE, ""));
    }
    if (node.type !== "element") return node;
    if (!node.children?.length) {
      done = true;
      return node;
    }
    return { ...node, children: node.children.map(walk).filter((child) => !isText(child) || child.value !== "") };
  };
  return nodes.map(walk);
}

function box(quote: HtmlNode): HtmlNode {
  const full = textOf(quote);
  const kind = calloutKind(full);
  const marker = /^\s*(🔴|🟢|🟡|🔵|💡|⚠)/u.exec(full)?.[1];
  const children = withoutMarker(quote.children ?? []).map((child) => (isElement(child, "p") && isArabic(textOf(child)) ? arabicLine(child) : child));
  const at = children.findIndex((node) => !isBlank(node));
  const words = isElement(children[at], "p") ? children[at].children ?? [] : [];
  const named = readLabel(words) ?? readTitle(words);
  const name = named?.name ?? "";
  const tone: NoteTone = CLOSING_LABEL_RE.test(name)
    ? "closing"
    : TIP_LABEL_RE.test(name)
      ? "tip"
      : marker === "🔴"
        ? "danger"
        : marker === "🟡" || marker === "⚠"
          ? "caution"
          : marker === "🔵"
            ? "key"
            : marker === "🟢" || marker === "💡"
              ? "tip"
              : kind === "exam"
                ? "caution"
                : kind === "pearl"
                  ? "tip"
                  : kind === "patho"
                    ? "key"
                    : "note";
  // The plain reader opens every box with a chip: its words stay in the text, out of sight when the box has its own label.
  const chip = calloutLabel(kind, full);
  if (!named) return element("lesson-note", { tone, chip }, children);
  const rest = hasWords(named.rest) ? [element("lesson-text", opening(named.rest), named.rest)] : named.rest;
  const head = element("lesson-opening", { tone, anchor: 1 }, [element("lesson-label", {}, named.label), ...rest]);
  return element("lesson-note", { tone, chip, named: 1 }, [...children.slice(0, at), head, ...children.slice(at + 1)]);
}

// ─── tables ────────────────────────────────────────────────────────────────

const findAll = (node: HtmlNode, name: string): HtmlNode[] => (isElement(node, name) ? [node] : (node.children ?? []).flatMap((child) => findAll(child, name)));

const MAX_SHORT_CELL_CHARS = 64;

/** Every cell carries its column's title: a phone shows a wide table as one card per row (a column of a few words keeps its title on the same line). */
function labelCells(table: HtmlNode): HtmlNode {
  const heads = findAll(table, "th").map((head) => textOf(head).trim());
  const rows = findAll(table, "tr").map((row) => findAll(row, "td"));
  const short = heads.map((_, column) => rows.every((cells) => textOf(cells[column]).trim().length <= MAX_SHORT_CELL_CHARS));
  for (const cells of rows) {
    cells.forEach((cell, column) => {
      cell.properties = { ...cell.properties, dataLabel: heads[column] || undefined, dataShort: short[column] ? "" : undefined };
    });
  }
  table.properties = { ...table.properties, columns: heads.length };
  return table;
}

// ─── unbreakable spaces ────────────────────────────────────────────────────

const NBSP = "\u00A0";
const UNIT = "(?:%|°C|mmHg|mmol|µmol|nmol|mol|mEq|mOsm|kcal|kPa|kg|mg|µg|ng|pg|g|mL|dL|cL|L|µL|cm|mm|µm|nm|m|min|ms|s|h|UI|Hz|bpm)";
const UNIT_RE = new RegExp(`(\\d) (?=${UNIT}(?![A-Za-zÀ-ÿ]))`, "g");

/** « mercure ? », « 140 mmHg » and « mot » never break before their sign or their unit. One space for another: no character moves. */
export function keepTogether(value: string): string {
  if (!value.includes(" ")) return value;
  return value.replace(/ (?=[?!:;»])/g, NBSP).replace(/« /g, `«${NBSP}`).replace(UNIT_RE, `$1${NBSP}`);
}

function glue(node: HtmlNode): void {
  if (isElement(node, "code", "pre")) return;
  if (isText(node)) node.value = keepTogether(node.value);
  node.children?.forEach(glue);
}

// ─── the whole chunk ───────────────────────────────────────────────────────

/** What a chapter's passages say of it when its title does not: a treatment, then a reasoning, a place, a mechanism. */
const TELLING: readonly (readonly [string, ChapterKind])[] = [
  ["💊", "treatment"],
  ["🔎", "diagnosis"],
  ["🧭", "anatomy"],
  ["⚙", "mechanism"],
];

function kindOfContent(nodes: HtmlNode[], from: number): ChapterKind | undefined {
  const markers = new Set<string>();
  for (let i = from; i < nodes.length && !isElement(nodes[i], "h1", "h2"); i++) {
    const marker = isElement(nodes[i], "p") ? BLOCK_MARKER_RE.exec(textOf(nodes[i]))?.[1] : undefined;
    if (marker) markers.add(marker);
  }
  return TELLING.find(([marker]) => markers.has(marker))?.[1];
}

const isHeading = (node: HtmlNode) => isElement(node, "h1", "h2", "h3", "h4", "h5", "h6");

function group(nodes: HtmlNode[]): HtmlNode[] {
  const out: HtmlNode[] = [];
  /** The next node that is not a line break, when it is one of `names`. */
  const following = (from: number, ...names: string[]) => {
    let next = from + 1;
    while (next < nodes.length && isBlank(nodes[next])) next++;
    return isElement(nodes[next], ...names) ? next : -1;
  };

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];

    const whole = isElement(node, "h2") ? chapterKind(textOf(node)) : null;
    if (whole === "film" || whole === "plan") {
      out.push(node);
      let end = i + 1;
      while (end < nodes.length && !isHeading(nodes[end])) end++;
      // The line breaks around it stay where they were.
      let first = i + 1;
      while (first < end && isBlank(nodes[first])) out.push(nodes[first++]);
      let last = end;
      while (last > first && isBlank(nodes[last - 1])) last--;
      if (last > first) out.push(element("lesson-block", { kind: whole }, nodes.slice(first, last)));
      out.push(...nodes.slice(last, end));
      i = end - 1;
      continue;
    }
    if (whole === "chapter") node.properties = { ...node.properties, dataHint: kindOfContent(nodes, i + 1) };

    if (isElement(node, "p")) {
      const pieces = splitPassages(node.children ?? []);
      pieces.forEach((piece, index) => {
        const passage = readMarker(piece);
        if (!passage) return void out.push(paragraph(pieces.length > 1 ? { ...node, children: piece } : node));
        // Its label alone on its line: what it says is the next paragraph.
        const alone = index === pieces.length - 1 && !hasWords(passage.rest) ? following(i, "p") : -1;
        if (alone >= 0 && !readMarker(nodes[alone].children ?? [])) {
          passage.rest = [...passage.rest, ...nodes.slice(i + 1, alone), ...(nodes[alone].children ?? [])];
          i = alone;
        }
        const { block, after } = blockOf(passage, i === alone);
        out.push(block);
        if (after.length > 0) out.push(paragraph(element("p", opening(after), after)));
        // The list that comes right after it is its own.
        const list = index === pieces.length - 1 && after.length === 0 && passage.kind !== "word" ? following(i, "ul", "ol") : -1;
        if (list < 0) return;
        block.children!.push(...nodes.slice(i + 1, list), lines(nodes[list], passage.kind));
        i = list;
      });
      continue;
    }

    if (isElement(node, "blockquote")) {
      const note = box(node);
      const arabic = note.properties?.tone === "closing" ? following(i, "p") : -1;
      if (arabic >= 0 && isArabic(textOf(nodes[arabic]))) {
        out.push(element("lesson-closing", {}, [note, ...nodes.slice(i + 1, arabic), arabicLine(nodes[arabic])]));
        i = arabic;
      } else {
        out.push(note.properties?.tone === "closing" ? element("lesson-closing", {}, [note]) : note);
      }
      continue;
    }

    if (isElement(node, "ul", "ol") && opensWithTerms(node)) {
      out.push(lines(node, "rows"));
      continue;
    }

    out.push(isElement(node, "table") ? labelCells(node) : node);
  }
  return out;
}

/** The rehype step itself: the lesson's tree with its passages grouped (see the top of this file). */
export function rehypeExplicationBlocks() {
  return (tree: unknown) => {
    const root = tree as HtmlNode;
    glue(root);
    root.children = group(root.children ?? []);
  };
}

// ─── chapters ──────────────────────────────────────────────────────────────

export type ChapterKind = "film" | "plan" | "recap" | "basics" | "anatomy" | "mechanism" | "causes" | "signs" | "diagnosis" | "outcome" | "treatment" | "chapter";

/** What a title says outright; the first match wins. */
const CHAPTER_WORDS: readonly (readonly [ChapterKind, RegExp])[] = [
  ["plan", /^(?:sommaire|contents)$/i],
  ["recap", /^(?:récapitulatif|recap)\b/i],
  ["basics", /définition|qu['’]est-ce|généralités|épidémiolog|definition|what (?:is|are)\b|overview|epidemiolog/i],
  ["treatment", /traite(?:r|ments?)\b(?! de l['’]information| du signal)|thérapeutique|prise en charge|médicaments?|prévention|chirurgie|treat(?:ing|ment|ments)?\b|therap(?:y|eutic)|management|prevention|surgery/i],
  ["diagnosis", /diagnosti|bilan|imagerie|examens? (?:complémentaires?|biologiques?)|explorations?|diagnos|work-?up|imaging/i],
  ["outcome", /complications?|évolution|pronostic|séquelles?|urgences?|prognosis|outcomes?|emergenc(?:y|ies)/i],
  ["causes", /causes?\b|étiologi|facteurs? de risque|(?:a?etiolog|risk factors?)/i],
  ["mechanism", /mécanismes?|physiopathologi|cascade|régulation|mechanisms?|pathophysiolog|regulation/i],
  ["signs", /signes?|symptômes?|tableau clinique|sémiologi|signs?\b|symptoms?|clinical (?:picture|features)/i],
  ["anatomy", /anatomi|rapports|vascularisation|innervation|histologi|structure|anatom|blood supply|histolog/i],
];

export function chapterKind(title: string): ChapterKind {
  if (isOpeningStoryHeading(title)) return "film";
  return CHAPTER_WORDS.find(([, words]) => words.test(title))?.[0] ?? "chapter";
}
