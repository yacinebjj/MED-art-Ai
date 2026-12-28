/**
 * The twenty illustrations of an Explication — their markers in the text.
 *
 * [IMG_01] … [IMG_20] stand on a line of their own, right after the block
 * they illustrate. They are put in at display time only: the saved lesson is
 * never touched, so the search, the quizzes, the Copilot's citations and the
 * highlights read the same text with and without its pictures, and a picture
 * that never came leaves nothing behind.
 *
 * Pure functions, shared by the server (lib/explication-pictures/plan.ts) and
 * the reader (components/reader/MedicalMarkdown.tsx).
 */

/** One sheet, 4 columns × 5 rows: cell N is the picture of marker N and of nothing else. */
export const PICTURE_COLS = 4;
export const PICTURE_ROWS = 5;
export const PICTURE_COUNT = PICTURE_COLS * PICTURE_ROWS;

/** Where a picture goes: marker N, at the end of the block it illustrates. */
export interface PicturePlace {
  n: number;
  /** Offset in the lesson (withoutMarkers), just after the block's last character. */
  at: number;
}

/** A picture, ready to be shown. */
export interface LessonPicture extends PicturePlace {
  src: string;
  w: number;
  h: number;
  /** What it shows, in the lesson's language: read aloud, never written under the picture. */
  alt: string;
}

export const markerOf = (n: number): string => `[IMG_${String(n).padStart(2, "0")}]`;

const HAS_MARKER_RE = /\[IMG_\d{1,3}\]/i;
/** As placeMarkers writes them. */
const PLACED_RE = /\n\n\[IMG_\d{2}\]/g;
/** Any other one (written by a model): with the line it stands alone on, or the space before it. */
const STRAY_LINE_RE = /^[ \t]*(?:\[IMG_\d{1,3}\][ \t]*)+(?:\r?\n|$)/gim;
const STRAY_RE = /[ \t]?\[IMG_\d{1,3}\]/gi;

export const hasMarkers = (text: string): boolean => HAS_MARKER_RE.test(text);

/** The lesson without any marker. A text that has none comes back as it is. */
export function withoutMarkers(text: string): string {
  if (!hasMarkers(text)) return text;
  return text.replace(PLACED_RE, "").replace(STRAY_LINE_RE, "").replace(STRAY_RE, "");
}

/** The lesson (withoutMarkers) with a marker at each place. withoutMarkers gives the same lesson back, character for character. */
export function placeMarkers(lesson: string, places: readonly PicturePlace[]): string {
  let marked = "";
  let from = 0;
  for (const { n, at } of [...places].sort((a, b) => a.at - b.at || a.n - b.n)) {
    if (at < from || at > lesson.length) continue;
    marked += `${lesson.slice(from, at)}\n\n${markerOf(n)}`;
    from = at;
  }
  return marked + lesson.slice(from);
}

// ─── in the Markdown tree ──────────────────────────────────────────────────

/** A Markdown tree node, as far as the plugin below needs it. */
interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hProperties?: Record<string, unknown> } & Record<string, unknown>;
}

const isEmptyParagraph = (node: MdNode) => node.type === "paragraph" && (node.children ?? []).every((child) => child.type === "text" && !child.value?.trim());

/** The blocks whose component shows pictures under itself (components/reader/MedicalMarkdown.tsx). */
const ILLUSTRATED = new Set(["paragraph", "list", "table", "blockquote"]);

/** Takes every marker out of a block, whatever it is nested in, and returns their numbers. */
function takeMarkers(node: MdNode): number[] {
  if (node.type === "text" && node.value && hasMarkers(node.value)) {
    const numbers: number[] = [];
    node.value = node.value.replace(STRAY_RE, (marker) => {
      numbers.push(Number(marker.replace(/\D/g, "")));
      return "";
    });
    return numbers;
  }
  if (!node.children) return [];
  const numbers = node.children.flatMap(takeMarkers);
  if (numbers.length > 0) node.children = node.children.filter((child) => !isEmptyParagraph(child));
  return numbers;
}

/**
 * remark plugin: no marker is ever shown as text. Each one leaves the tree and
 * becomes a `data-pictures` property of the block before it, whose component
 * shows the picture right under it. The rest of the tree is exactly the one
 * of the same text without markers.
 */
export function remarkLessonPictures() {
  return (tree: unknown) => {
    const root = tree as MdNode;
    const kept: MdNode[] = [];
    for (const block of root.children ?? []) {
      const numbers = takeMarkers(block);
      if (numbers.length === 0 || !isEmptyParagraph(block)) kept.push(block);
      if (numbers.length === 0) continue;
      // The block that the marker follows, or that held it.
      let at = kept.length - 1;
      while (at >= 0 && !ILLUSTRATED.has(kept[at].type)) at -= 1;
      if (at < 0) continue;
      const owner = kept[at];
      const properties = ((owner.data ??= {}).hProperties ??= {});
      properties.dataPictures = [properties.dataPictures, ...numbers].filter(Boolean).join(" ");
    }
    root.children = kept;
  };
}
