import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { explicationTemplate } from "@/components/reader/ExplicationTemplates";
import { MedicalMarkdown, type MarkdownTemplate } from "@/components/reader/MedicalMarkdown";
import { englishModePrompt } from "@/lib/ai/english-guard";
import { STUDIO_PROMPT_CONFIG } from "@/lib/ai/studio-prompts";
import { chapterKind, keepTogether } from "@/lib/explication-blocks";
import { flowTrees, type FlowNode } from "@/lib/explication-flow";
import { normalizeCallouts } from "@/lib/markdown";
import { splitMarkdownChunks } from "@/lib/markdown-chunks";
import { captureQuote, locateQuote } from "@/lib/reading/anchor-match";
import { LESSON, OLDER, PASSAGES } from "./fixtures";

/** The reader's templates: every passage drawn as what it is, and not one word of the lesson moved. */

const SAMPLES = { LESSON, PASSAGES, OLDER };

const render = (markdown: string, template?: MarkdownTemplate) => renderToStaticMarkup(createElement(MedicalMarkdown, { markdown, template })).replace(/^<div dir="auto" class="medical-markdown [^>]*>([\s\S]*)<\/div>$/, "$1");
/** As the student sees it, chunk after chunk (the reader shows a long lesson that way). */
const chunksOf = (lesson: string) => splitMarkdownChunks(normalizeCallouts(lesson), 1_500);
const drawn = (markdown: string) => render(markdown, explicationTemplate(markdown));

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'" };
/** What a reading position is anchored on (lib/reading/scroll-memory.ts, BLOCK_SELECTOR). */
const ANCHOR_RE = /^(?:p|li|h[1-6]|blockquote|pre|table|tr|dt|dd|figure|img|hr)$/;

/** The page as a reading surface sees it: the text highlights are anchored in (lib/reading/text-index.ts), and the first words of each place to come back to. */
function surfaceOf(markup: string): { text: string; heads: string[] } {
  const open: { skip: boolean; anchor: { from: number } | null }[] = [];
  const anchors: { from: number; head: string }[] = [];
  let text = "";
  for (const [, slash, tag, attributes, words] of Array.from(markup.matchAll(/<(\/?)([a-z][\w-]*)((?:[^>"]|"[^"]*")*)>|([^<]+)/gi))) {
    const skipped = open.some(({ skip }) => skip);
    if (words !== undefined) {
      if (!skipped) text += words.replace(/&(?:amp|lt|gt|quot|#x27);/g, (entity) => ENTITIES[entity]);
    } else if (slash) {
      const { anchor } = open.pop()!;
      if (anchor) Object.assign(anchor, { head: text.slice(anchor.from).replace(/\s+/g, " ").trim().slice(0, 48) });
    } else if (!attributes.endsWith("/")) {
      const skip = /\bdata-reading-skip\b/.test(attributes);
      const anchor = !skip && !skipped && (ANCHOR_RE.test(tag) || /\bdata-reading-block\b/.test(attributes)) ? { from: text.length, head: "" } : null;
      if (anchor) anchors.push(anchor);
      open.push({ skip, anchor });
    }
  }
  assert.equal(open.length, 0);
  return { text, heads: anchors.map(({ head }) => head) };
}
const readable = (markup: string) => surfaceOf(markup).text;

const spaced = (value: string) => value.replace(/\u00A0/g, " ");
/** Where the words of a span begin and end, whatever blank there is around them. */
function wordsOf(text: string, span: { start: number; end: number } | null) {
  const taken = text.slice(span!.start, span!.end);
  return { start: span!.start + taken.length - taken.trimStart().length, words: spaced(taken).trim() };
}

test("pas un mot ne bouge : le même texte, caractère pour caractère, dans l'ancien et le nouveau dessin", () => {
  for (const [name, lesson] of Object.entries(SAMPLES)) {
    for (const chunk of chunksOf(lesson)) {
      const before = readable(render(chunk));
      const after = readable(drawn(chunk));
      assert.equal(after.length, before.length, name);
      // The one touch: a space that no longer breaks before « ? » or a unit.
      assert.equal(spaced(after), spaced(before), name);
    }
  }
});

test("un surlignage posé avant retrouve exactement les mêmes mots", () => {
  let checked = 0;
  for (const lesson of Object.values(SAMPLES)) {
    for (const chunk of chunksOf(lesson)) {
      const before = readable(render(chunk));
      const after = readable(drawn(chunk));
      for (const length of [10, 45, 220]) {
        for (let start = 0; start + length <= before.length; start += 5) {
          const quote = captureQuote(before, start, start + length);
          if (!quote.text.trim()) continue;
          assert.deepEqual(wordsOf(after, locateQuote(after, quote)), wordsOf(before, quote), JSON.stringify(quote.text));
          checked += 1;
        }
      }
    }
  }
  assert.ok(checked > 3_000, String(checked));
});

test("la leçon se rouvre là où l'étudiant s'était arrêté : chaque paragraphe garde sa place, dans l'ordre", () => {
  for (const [name, lesson] of Object.entries(SAMPLES)) {
    const before = chunksOf(lesson).flatMap((chunk) => surfaceOf(render(chunk)).heads);
    const after = chunksOf(lesson).flatMap((chunk) => surfaceOf(drawn(chunk)).heads);
    assert.ok(after.length >= before.length, `${name} : ${after.length} < ${before.length}`);
    let at = 0;
    for (const head of before) {
      const found = after.indexOf(head, at);
      assert.ok(found >= 0, `${name} : « ${head} »`);
      at = found + 1;
    }
  }
});

test("les autres écrans ne changent pas d'un octet", () => {
  // sha256 of what the reader drew before the templates existed (commit fbd0486).
  const before = createHash("sha256").update(Object.values(SAMPLES).flatMap(chunksOf).map((chunk) => render(chunk)).join("\n")).digest("hex");
  assert.equal(before, "22be0c56a86230f52a2bd97192388be0933e8ea2a49519650e6d01b7d95b2c53");
});

/** The labels of the prompt (« ⚙️ **Étape par étape :** »), each with its marker. */
const labelsOf = (prompt: string) => Array.from(new Set(prompt.match(/(?:🔤|💡|⚙️|🔁|🩺|📏|🧭|⏳|🔎|💊) \*\*[^*\n]{3,40}?\s?:\*\*/gu) ?? []));
const KIND_OF: Record<string, string> = { "🔤": "word", "💡": "image", "⚙": "chain", "🔁": "loop", "🩺": "patient", "🧭": "place", "📏": "figures", "⏳": "time", "🔎": "reason", "💊": "drug" };

test("chaque repère des consignes a son dessin, en français comme en anglais", () => {
  const french = labelsOf(STUDIO_PROMPT_CONFIG.explication.systemPrompt.split("\nLANGUE :")[0]);
  assert.deepEqual(new Set(french.map((label) => KIND_OF[label.match(/^\p{Extended_Pictographic}/u)![0]])), new Set(Object.values(KIND_OF)));
  // The English request names them all in English, one for one.
  const english = labelsOf(englishModePrompt(STUDIO_PROMPT_CONFIG.explication.systemPrompt).split("\nLANGUE :")[0]);
  assert.equal(english.length, french.length);
  assert.ok(english.every((label) => !french.includes(label)));
  for (const label of [...french, ...english]) {
    const markup = drawn(`${label} quelques mots.\n- **un point** : ce qu'il faut en savoir.`);
    assert.ok(markup.startsWith(`<div data-kind="${KIND_OF[label.match(/^\p{Extended_Pictographic}/u)![0]]}" class=`), label);
    assert.doesNotMatch(markup, /data-bare/, label);
    assert.match(markup, /<strong class="name">[^<]+<\/strong>/, label);
  }
});

const count = (markup: string, part: RegExp) => markup.match(new RegExp(part, "g"))?.length ?? 0;

test("chaque passage devient ce qu'il est : échelle, boucle, renvois, cible, frise, arbre…", () => {
  const markup = spaced(drawn(normalizeCallouts(PASSAGES))).replace(/&#x27;/g, "'");
  const kinds = Array.from(markup.matchAll(/<div data-kind="(\w+)"/g)).map(([, kind]) => kind);
  assert.deepEqual(kinds, ["film", "plan", "word", "place", "image", "chain", "loop", "patient", "figures", "time", "reason", "drug"]);
  // The zoom of each step, from the molecule (1) to the patient (5).
  assert.deepEqual(Array.from(markup.matchAll(/<span data-level="(\d)" class="zoom">([^<]+)</g)).map(([, level, word]) => `${level} ${word}`), ["4 organe", "2 cellule", "1 molécule"]);
  assert.equal(count(markup, /<span class="tile">/), 2);
  assert.match(markup, /<div data-cap="" class="result">donc le muscle du cœur\./);
  assert.equal(count(markup, /<span class="reference"> \(étape \d\)/), 2);
  assert.match(markup, /<span class="hop">l'enzyme des plaquettes<\/span>/);
  assert.equal(count(markup, /<ol class="list steps"/), 2);
  // A table of three columns or more turns into cards on a phone: each cell knows its column.
  assert.equal(count(markup, /<div data-wide=""/), 1);
  assert.match(markup, /<td role="cell" data-label="Artère" data-short="">Coronaire droite</);
  // The decision tree is there with the text, out of the highlights' way.
  assert.match(markup, /<div data-reading-skip="" class="not-prose flow">/);
  assert.equal(count(markup, /class="flowBox"/), 4);
  assert.deepEqual(Array.from(markup.matchAll(/<aside data-tone="(\w+)"/g)).map(([, tone]) => tone), ["tip", "danger", "caution", "key", "closing"]);
  assert.match(markup, /<strong class="name">Douleur et sueurs froides<\/strong><span aria-hidden="true" class="quiet">\.<\/span>/);
  assert.match(markup, /<div class="closing"><aside[\s\S]*<div lang="ar" dir="rtl" data-reading-block="" class="arabic">/);
  assert.match(markup, /<h2 data-toc="Chapitre I : Où se joue l'infarctus \? Les trois artères du cœur" data-kind="anatomy"/);
});

test("une leçon d'avant ces repères reçoit le dessin de ceux qu'elle a, le reste ne change pas", () => {
  const markup = spaced(drawn(normalizeCallouts(OLDER))).replace(/&#x27;/g, "'");
  // « 1. … ➔ 2. … » and « A ➔ B ➔ C » in one paragraph: real steps.
  assert.equal(count(markup, /<li class="item">/), 4 + 3 + 2);
  assert.equal(count(markup, /<ol class="list steps">/), 2);
  assert.equal(count(markup, /class="tile"/), 4);
  // A label alone on its line takes the paragraph that follows it.
  assert.match(markup, /<div data-reading-block="" class="label">[^]*?Chez le patient[^]*?<div data-reading-block="" class="text">\s*Rien, le plus souvent/);
  assert.match(markup, /<strong class="term">Kaliémie<\/strong><span class="gloss"> \(potassium dans le sang\)<\/span>/);
  assert.match(markup, /<ul class="bullets">\s*<li>une ligne simple<\/li>/);
  assert.match(markup, /<p class="p">🧪 <strong class="strong">Un repère inconnu :<\/strong> il garde sa forme de paragraphe\.<\/p>/);
  assert.match(markup, /<aside data-tone="caution"[^>]*>[\s\S]*📌 Piège d'examen/);
  // A loop is not a tree: Mermaid draws it, as before.
  assert.doesNotMatch(markup, /class="flowBox"/);
  assert.match(markup, /class="studio-mermaid/);
});

test("un paragraphe ordinaire ne devient jamais une étape, un mot ou un titre", () => {
  const plain = [
    "Le patient prend 2 comprimés. 1. Le premier matin ne change rien.",
    "La pression (PA) dépend du débit ➔ et de la résistance.",
    "**Un sujet jeune** dont la tension monte doit être exploré.",
    "Il a 45 ans : diabétique, fumeur, sans traitement.",
    "Pourquoi pas ?",
  ];
  for (const words of plain) assert.ok(drawn(words).startsWith('<p class="p">'), words);
});

test("les espaces qui ne coupent plus : devant un signe ou une unité, et rien d'autre", () => {
  assert.equal(keepTogether("À 140 mmHg ? « Oui » : 5 g de sel, 3 grammes, 2 mg/L"), "À 140\u00A0mmHg\u00A0? «\u00A0Oui\u00A0»\u00A0: 5\u00A0g de sel, 3 grammes, 2\u00A0mg/L");
  assert.equal(keepTogether("sans rien à changer"), "sans rien à changer");
});

test("l'icône d'un chapitre vient de son titre, jamais d'un hasard de mots", () => {
  const titles: [string, string][] = [
    ["Le film du cours", "film"],
    ["Contents", "plan"],
    ["Traiter l'HTA : cinq robinets", "treatment"],
    ["Comment affirmer le diagnostic ?", "diagnosis"],
    ["Les complications de l'ulcère", "outcome"],
    ["Pourquoi le cœur s'emballe-t-il ?", "chapter"],
    ["Le traitement de l'information par la rétine", "chapter"],
    ["Mechanisms of shock", "mechanism"],
  ];
  for (const [title, kind] of titles) assert.equal(chapterKind(title), kind, title);
});

// ─── diagrams ──────────────────────────────────────────────────────────────

const outline = ({ text, question, branches }: FlowNode): string => `${text}${question ? "?" : ""}${branches.length > 0 ? `(${branches.map(({ label, node }) => `${label && `${label}:`}${outline(node)}`).join(", ")})` : ""}`;
const read = (...lines: string[]) => flowTrees(["graph TD", ...lines].join("\n"))?.map(outline).join(" | ") ?? null;

test("un schéma simple est dessiné par la page elle-même, sans rien télécharger", () => {
  assert.equal(read("A[Agression] --> B[Histamine]", "B -->|stimule| C{Assez de défenses}", "C -->|non| D[Ulcère]", "C -->|oui| E[Protégée]"), "Agression(Histamine(stimule:Assez de défenses?(non:Ulcère, oui:Protégée)))");
  assert.equal(read('A["Fièvre (38 °C)"] --> B("Bilan") --> C', "style A fill:#fff", "D[Autre] -- puis --> E[Fin]"), "Fièvre (38 °C)(Bilan(C)) | Autre(puis:Fin)");
  assert.equal(read("A[Une ligne<br/>puis l'autre] --> B[Fin ?]"), "Une ligne\npuis l'autre(Fin ??)");
});

test("un schéma qui n'est pas un arbre, ou qui n'est pas compris, reste à Mermaid", () => {
  assert.equal(read("A[Un] --> C[Trois]", "B[Deux] --> C"), null);
  assert.equal(read("A[Un] --> B[Deux]", "B --> A"), null);
  assert.equal(read("subgraph Bloc", "A[Un] --> B[Deux]", "end"), null);
  assert.equal(read("A[Un] <--> B[Deux]"), null);
  assert.equal(read("A[Un] --> B[Deux", "B --> C[Trois]"), null);
  assert.equal(read("A[<b>gras</b>] --> B[Deux]"), null);
  assert.equal(read("A[Seul]"), null);
  assert.equal(flowTrees("sequenceDiagram\n  A->>B: bonjour"), null);
  assert.equal(flowTrees(""), null);
});
