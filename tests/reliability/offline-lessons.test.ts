import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { offlineParts } from "@/lib/offline-lessons";
import { stripStudioVisuals } from "@/lib/studio-visuals";
import { LESSON, OLDER, PASSAGES } from "@/tests/explication/fixtures";
import type { StudioCourseFull } from "@/types/studio-course";

/**
 * public/offline.html draws lessons with a few lines of its own, written for
 * old phones. They must say exactly what the app's reader says.
 */
class Node {
  tag: string;
  className = "";
  attributes: Record<string, string> = {};
  children: (Node | string)[] = [];
  constructor(tag: string) {
    this.tag = tag;
  }
  appendChild<T extends Node | string>(child: T): T {
    this.children.push(child);
    return child;
  }
  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }
  set textContent(value: string) {
    this.children = value ? [value] : [];
  }
  get html(): string {
    return this.children.map((child) => (typeof child === "string" ? child.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") : `<${child.tag}>${child.html}</${child.tag}>`)).join("");
  }
}

const page = readFileSync(new URL("../../public/offline.html", import.meta.url), "utf8");
const script = /<script id="markdown">([\s\S]*?)<\/script>/.exec(page)?.[1];
assert.ok(script, "the drawing script is in the page");
const drawMarkdown = new Function("document", `${script}; return drawMarkdown;`)({
  createElement: (tag: string) => new Node(tag),
  createTextNode: (text: string) => text,
}) as (parent: Node, markdown: string) => void;

const decode = (text: string): string => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

/** The words and the tags that carry meaning; levels of headings, paragraphs inside list items and line breaks are a matter of look. */
function meaning(html: string): string {
  return html
    .replace(/<(br|hr)\s*\/?>(<\/\1>)?/g, " ")
    .replace(/<(\/?)h[1-6][^>]*>/g, "<$1h>")
    .replace(/<\/?(?:p|div|thead|tbody|table|span|a|code|pre|input)(?:\s[^>]*)?>/g, " ")
    .replace(/<(\w+)\s[^>]*>/g, "<$1>")
    .replace(/\s+/g, " ")
    .replace(/ ?(<\/?[a-z]+>) ?/g, "$1")
    .trim();
}
const inApp = (markdown: string): string => decode(meaning(renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, markdown))));
function offline(markdown: string): string {
  const root = new Node("article");
  drawMarkdown(root, markdown);
  return decode(meaning(root.html));
}

const CASES: Record<string, string> = {
  emphasis: "**Gras**, *italique*, ***les deux***, **gras avec *italique* dedans**, *italique avec **gras** dedans* et **fin *imbriquée***.",
  literal: "5 * 3 * 2 = 30, le gène bcl_2_x, 3*4, \\*pas en italique\\*, `a ** b`, * seul et ** aussi.",
  french: "**L'Astuce du Prof** : « **retenir** », (**entre parenthèses**), **🟢 Perle :** suite, _souligné_, mot**collé**.",
  strike: "~~barré~~ puis la suite",
  nested: "- un\n- deux\n  - deux a\n  - deux b\n    - profond\n- trois\n\n1. premier\n2. second\n   - dessous\n\n   suite du second\n3. troisième",
  mixed: "1. a\n  - b\n  - c\n2. d",
  lazy: "- un début\nqui continue\n- deux\n\nUn paragraphe",
  quote: "> **Piège d'examen** : ligne une\n> ligne deux\n>\n> - point\n> - autre\n\nAprès",
  quoteLazy: "> une phrase\nqui déborde\n\nAprès",
  table: "| Signe | Valeur |\n|:--|--:|\n| CRP | **120** mg/L |\n| VS \\| PSG | élevée |\n| seule |\n\nFin",
  setext: "Titre souligné\n---\n\nTexte\n\n---\n\nAutre",
  headings: "# Un\n## Deux ##\n### Trois *italique*\nTexte collé au titre\n#### Quatre",
  code: "```\n<b>texte</b> *brut*\n```\n\nAprès",
  link: "Voir [la **page** du cours](https://medartai.com/x_y_z) ou [ici](https://fr.wikipedia.org/wiki/Foie_(organe) \"Foie\").",
  arabic: "## الخلاصة\n\n- **CRP** ترتفع في الالتهاب\n- السبب هو *IL-6*\n\n✦ هذا هو الجزء رقم 1",
  entities: "A &amp; B &lt; C&nbsp;: 5 &gt; 3 et AT&T",
  breaks: "ligne une  \nligne deux\\\nligne trois",
  tasks: "- texte\n- autre",
  stars: "**Étiologie** (*E. coli*) : **80 %** des cas — *voir* **plus bas**…",
};

for (const [name, markdown] of Object.entries({ ...CASES, lesson: LESSON, passages: stripStudioVisuals(PASSAGES), older: OLDER })) {
  test(`offline page: same words and same structure as the app (${name})`, () => assert.equal(offline(markdown), inApp(markdown)));
}

test("offline page: HTML inside a lesson never becomes an element", () => {
  const root = new Node("article");
  drawMarkdown(root, 'avant <img src=x onerror="alert(1)"> <script>alert(2)</script> après<br>suite');
  const tags = new Set<string>();
  const walk = (node: Node): void => node.children.forEach((child) => typeof child !== "string" && (tags.add(child.tag), walk(child)));
  walk(root);
  assert.deepEqual([...tags].sort(), ["br", "p"]);
});

const COURSE: StudioCourseFull = {
  id: 7,
  title: "HTA",
  rawText: "Texte *tel quel* du polycopié",
  explication: "# HTA\n\nDébut\n\n```mermaid\nflowchart TD\n  A --> B\n```\n\n<FreeMedImage query=\"heart anatomy\" />\n\nFin",
  resume: null,
  casClinique: { titre: "Pourquoi ce cours compte", paragraphes: ["Un.", "Deux."] },
  qcms: {
    titre_section: "QCM",
    qcms: [
      {
        id: 1,
        question: "Quel organe ?",
        options: [
          { label: "A", text: "Le foie" },
          { label: "B", text: "Le rein" },
        ],
        reponsesCorrectes: ["B"],
        explication: { globale: "Le rein règle la pression.", A: "", B: "", C: "", D: "", E: "" },
      },
    ],
    qrocs: [{ id: 1, question: "Définir l'HTA", reponseOfficielle: "≥ 140/90 mmHg" }],
  },
  exemplesAnalogies: null,
  sourceFileUrl: null,
  updatedAt: null,
  infographicUrl: null,
} as StudioCourseFull;

test("kept lesson: every written part is there, without what needs the network, answers after the questions", () => {
  const parts = offlineParts(COURSE);
  assert.deepEqual(
    parts.map((part) => part.title),
    ["Explication", "Cas clinique", "QCM", "Texte du cours"]
  );
  const [explication, , quiz, source] = parts;
  assert.match(explication.text, /Début\n\n\*\(Schéma visible avec une connexion\.\)\*\n\nFin$/);
  assert.ok(quiz.text.indexOf("Définir l'HTA") < quiz.text.indexOf("## Réponses"));
  assert.ok(quiz.text.indexOf("Le rein règle") > quiz.text.indexOf("## Réponses"));
  assert.deepEqual(source, { title: "Texte du cours", text: "Texte *tel quel* du polycopié", plain: true });
});
