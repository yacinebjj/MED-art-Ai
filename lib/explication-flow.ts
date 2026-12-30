/**
 * A lesson's flowchart (a ```mermaid block) read as a tree, so that the reader
 * can draw it with the page's own HTML — there with the text, on any phone —
 * instead of downloading the Mermaid library for it.
 *
 * Only what is understood to the last character: a box that two arrows reach,
 * a loop, a subgraph or an unknown sign gives null, and Mermaid draws the
 * diagram as before (components/reader/MermaidDiagram.tsx).
 */

export interface FlowNode {
  text: string;
  /** A choice to make: a diamond, or a question. */
  question: boolean;
  branches: { label: string; node: FlowNode }[];
}

const HEADER_RE = /^(?:graph|flowchart)(?:\s+(?:TD|TB|BT|LR|RL))?$/i;
/** Colours and classes: the reader has its own. */
const STYLE_RE = /^(?:%%|style\s|classDef\s|class\s|linkStyle\s)/;
const SHAPES: readonly (readonly [string, string])[] = [
  ["[[", "]]"],
  ["[(", ")]"],
  ["([", "])"],
  ["((", "))"],
  ["{{", "}}"],
  ["[", "]"],
  ["(", ")"],
  ["{", "}"],
];
const ID_RE = /^\s*([A-Za-zÀ-ÿ0-9_]+)/;
const LABELLED_EDGE_RE = /^\s*(?:--|==|-\.)\s+("[^"]*"|[^"|<>]*?[^"|<>\s])\s+(?:-{2,}>|={2,}>|\.-+>)\s*/;
const EDGE_RE = /^\s*(?:-{2,}>|={2,}>|-\.+->|-{3,}|={3,}|-\.+-)\s*(?:\|([^|]*)\|\s*)?/;

const MAX_BOXES = 30;
const MAX_LABEL_CHARS = 180;

/** A label's words, or null when it holds something this reader does not draw. */
function words(raw: string): string | null {
  const label = raw
    .trim()
    .replace(/^"([\s\S]*)"$/, "$1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/#quot;/g, '"')
    .replace(/#(\d{2,5});/g, (_whole, code: string) => String.fromCharCode(Number(code)))
    .replace(/\*\*/g, "")
    .trim();
  return /[<>]\s*\w+[^<>]*>/.test(label) || label.length > MAX_LABEL_CHARS ? null : label;
}

export function flowTrees(code: string): FlowNode[] | null {
  const boxes = new Map<string, FlowNode>();
  const reached = new Set<string>();
  let rest = "";

  /** Reads « A », « A[Texte] » or « A{Question ?} » at the start of `rest`. */
  const readBox = (): string | null => {
    const id = ID_RE.exec(rest);
    if (!id) return null;
    rest = rest.slice(id[0].length);
    const box = boxes.get(id[1]) ?? { text: id[1], question: false, branches: [] };
    boxes.set(id[1], box);
    const shape = SHAPES.find(([open]) => rest.startsWith(open));
    if (shape) {
      const [open, close] = shape;
      const quoted = /^\s*"[^"]*"\s*/.exec(rest.slice(open.length));
      const end = quoted ? open.length + quoted[0].length : rest.indexOf(close, open.length);
      if (end < 0 || !rest.startsWith(close, end)) return null;
      const label = words(rest.slice(open.length, end));
      if (!label) return null;
      box.text = label;
      box.question = open === "{" || open === "{{" || /\?\s*$/.test(label);
      rest = rest.slice(end + close.length);
    }
    rest = rest.replace(/^:::\w+/, "");
    return id[1];
  };

  const statements = code.replace(/\r\n?/g, "\n").split("\n").map((line) => line.trim().replace(/;$/, "")).filter(Boolean);
  if (!HEADER_RE.test(statements[0] ?? "")) return null;
  for (const statement of statements.slice(1)) {
    if (STYLE_RE.test(statement)) continue;
    rest = statement;
    let from = readBox();
    if (from === null) return null;
    while (rest.trim()) {
      const edge = LABELLED_EDGE_RE.exec(rest) ?? EDGE_RE.exec(rest);
      if (!edge) return null;
      rest = rest.slice(edge[0].length);
      const label = words(edge[1] ?? "");
      const to = readBox();
      // One arrow in at most: anything else is not a tree.
      if (label === null || to === null || reached.has(to)) return null;
      reached.add(to);
      boxes.get(from)!.branches.push({ label, node: boxes.get(to)! });
      from = to;
    }
  }

  if (boxes.size < 2 || boxes.size > MAX_BOXES) return null;
  const roots = Array.from(boxes).filter(([id]) => !reached.has(id)).map(([, box]) => box);
  // A loop is reached by no root.
  const count = (box: FlowNode): number => 1 + box.branches.reduce((sum, { node }) => sum + count(node), 0);
  return roots.length > 0 && roots.reduce((sum, root) => sum + count(root), 0) === boxes.size ? roots : null;
}
