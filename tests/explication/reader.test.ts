import { resetCloud } from "./cloud";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { MedicalMarkdown } from "@/components/reader/MedicalMarkdown";
import { LessonPicturesContext } from "@/components/studio/ExplicationPicture";
import { hasMarkers, placeMarkers, remarkLessonPictures, withoutMarkers, type LessonPicture } from "@/lib/explication-pictures/markers";
import { planPictures } from "@/lib/explication-pictures/plan";
import { splitMarkdownChunks } from "@/lib/markdown-chunks";
import { LESSON, LONG_LESSON } from "./fixtures";

/** The lesson on screen: every picture alone, right after its own block, and the text exactly as it was without them. */

const MAC_LESSON = LESSON.replaceAll("\n\n", "\n\n\n");

async function picturesOf(lesson: string): Promise<LessonPicture[]> {
  resetCloud();
  const orders = await planPictures(lesson, Date.now() + 100_000);
  return orders.map(({ n, at, legende }) => ({ n, at, src: `https://db.test/picture-${n}.webp`, w: 720, h: 700, alt: legende }));
}

const render = (markdown: string, pictures: readonly LessonPicture[] = []) =>
  renderToStaticMarkup(createElement(LessonPicturesContext.Provider, { value: pictures }, createElement(MedicalMarkdown, { markdown })));
const letters = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, "");
const FIGURE_RE = /<figure data-reading-skip="" class="explication-picture not-prose">(.*?)<\/figure>/g;

test("les marqueurs posés s'enlèvent sans changer un caractère ; ceux d'un modèle aussi", async () => {
  for (const lesson of [LESSON, LONG_LESSON, MAC_LESSON]) {
    const places = await picturesOf(lesson);
    assert.equal(withoutMarkers(placeMarkers(lesson, places)), lesson);
    assert.equal(withoutMarkers(lesson), lesson);
  }
  assert.equal(withoutMarkers("Le foie [IMG_04] répond.\n\n[IMG_05]\n\nPuis le rein [img_6]."), "Le foie répond.\n\nPuis le rein.");
  assert.ok(!hasMarkers("Une image IMG_1234 et [IMG] ne sont pas des marqueurs."));
});

test("image N juste après son bloc, et le reste du HTML identique à celui de la leçon sans images", async () => {
  const pictures = await picturesOf(LESSON);
  const plain = render(LESSON);
  const illustrated = render(placeMarkers(LESSON, pictures), pictures);
  assert.equal(illustrated.replace(FIGURE_RE, ""), plain);
  assert.doesNotMatch(illustrated, /IMG_|data-pictures/);
  const figures = Array.from(illustrated.matchAll(FIGURE_RE));
  assert.equal(figures.length, 20);
  figures.forEach((figure, i) => {
    assert.match(figure[1], new RegExp(`^<img src="https://db\\.test/picture-${i + 1}\\.webp" width="720" height="700" alt="[^"]+" loading="lazy" decoding="async" draggable="false"/>$`));
    // Right before it on screen: the last words of the block that it illustrates.
    const above = illustrated.slice(0, figure.index).replace(FIGURE_RE, "").replace(/<[^>]+>/g, "").replaceAll("&#x27;", "'");
    assert.equal(letters(above).slice(-25), letters(LESSON.slice(0, pictures[i].at)).slice(-25));
  });
});

test("sans image, avec une partie des images, ou avec des numéros inconnus : jamais de marqueur ni de trou à l'écran", async () => {
  const pictures = await picturesOf(LESSON);
  const plain = render(LESSON);
  const marked = placeMarkers(LESSON, pictures);
  assert.equal(render(marked), plain);
  const some = pictures.filter(({ n }) => ![3, 9, 12].includes(n));
  const partial = render(marked, some);
  assert.equal(partial.replace(FIGURE_RE, ""), plain);
  assert.equal(Array.from(partial.matchAll(FIGURE_RE)).length, 17);
  assert.equal(render(`${LESSON}\n\n[IMG_77]`), plain);
  assert.equal(render("Le foie [IMG_04] répond.\n\n- un [IMG_05]\n- deux"), render("Le foie répond.\n\n- un\n- deux"));
});

test("l'arbre Markdown est celui de la leçon sans marqueurs", async () => {
  interface Node {
    type: string;
    position?: unknown;
    data?: { hProperties?: { dataPictures?: string } };
    children?: Node[];
  }
  const tree = (text: string) => {
    const parser = unified().use(remarkParse).use(remarkGfm).use(remarkLessonPictures);
    return parser.runSync(parser.parse(text)) as unknown as Node;
  };
  const bare = ({ position: _position, data, ...node }: Node): unknown => ({ ...node, ...(data && !data.hProperties?.dataPictures && { data }), children: node.children?.map(bare) });
  for (const lesson of [LESSON, LONG_LESSON, MAC_LESSON]) {
    const marked = tree(placeMarkers(lesson, await picturesOf(lesson)));
    assert.deepEqual(bare(marked), bare(tree(lesson)));
    const numbers = marked.children!.flatMap(({ data }) => data?.hProperties?.dataPictures?.split(" ") ?? []);
    assert.deepEqual(numbers, Array.from({ length: 20 }, (_, i) => String(i + 1)));
  }
});

test("une longue leçon est affichée par les mêmes morceaux avec et sans ses images", async () => {
  const marked = placeMarkers(LONG_LESSON, await picturesOf(LONG_LESSON));
  assert.ok(LONG_LESSON.length > 12_000);
  for (const target of [3_000, 6_000]) {
    const before = splitMarkdownChunks(LONG_LESSON, target);
    const after = splitMarkdownChunks(marked, target, (text) => withoutMarkers(text).length);
    assert.ok(before.length > 3);
    assert.deepEqual(after.map(withoutMarkers), before);
    assert.equal(after.join("\n"), marked);
  }
});
