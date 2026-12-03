/**
 * Observation médicale — the small Markdown subset the model writes
 * (titles, paragraphs, lists, bold, italics), parsed once into blocks that
 * three renderers share: React on screen (ObservationDocument), HTML for
 * the PDF and Word exports, plain text for the clipboard. No HTML from the
 * model is ever interpreted: text is escaped by React, and by escapeHtml
 * for the exports.
 */

export interface Inline {
  text: string;
  strong?: boolean;
  em?: boolean;
  /** "[À compléter]": a gap the student must fill before handing in. */
  todo?: boolean;
}

export interface ListItem {
  inlines: Inline[];
  children?: ListBlock;
}

export interface ListBlock {
  kind: "ul" | "ol";
  start: number;
  items: ListItem[];
}

export type Block = { kind: "h1" | "h2" | "h3" | "p"; inlines: Inline[] } | ListBlock | { kind: "hr" };

const TODO = /\[\s*[ÀA]\s+compl[ée]ter[^\]]*\]/gi;
const EMPHASIS = /\*\*\*([^*]+?)\*\*\*|\*\*([^*]+?)\*\*|\*([^*\s][^*]*?)\*/g;

function pushText(out: Inline[], text: string, style: Omit<Inline, "text" | "todo">): void {
  // A bold or italic still open while the line is being written shows as text, not as stray asterisks.
  const clean = text.replace(/\*{1,3}/g, "");
  let last = 0;
  const todo = new RegExp(TODO.source, "gi");
  for (let match = todo.exec(clean); match; match = todo.exec(clean)) {
    if (match.index > last) out.push({ text: clean.slice(last, match.index), ...style });
    out.push({ text: "[À compléter]", ...style, todo: true });
    last = match.index + match[0].length;
  }
  if (last < clean.length) out.push({ text: clean.slice(last), ...style });
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  // exec loops rather than matchAll: Safari 12 has no String.prototype.matchAll.
  const emphasis = new RegExp(EMPHASIS.source, "g");
  for (let match = emphasis.exec(text); match; match = emphasis.exec(text)) {
    if (match.index > last) pushText(out, text.slice(last, match.index), {});
    if (match[1] !== undefined) pushText(out, match[1], { strong: true, em: true });
    else if (match[2] !== undefined) pushText(out, match[2], { strong: true });
    else pushText(out, match[3] ?? "", { em: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) pushText(out, text.slice(last), {});
  return out;
}

const HEADING = /^(#{1,6})\s+(.*)$/;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})\s*$/;
const BULLET = /^(\s*)[-*+•]\s+(.*)$/;
const ORDERED = /^(\s*)(\d{1,3})[.)]\s+(.*)$/;

export function parseMarkdown(markdown: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: ListBlock | null = null;

  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ kind: "p", inlines: parseInline(paragraph.join(" ")) });
    paragraph = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };

  for (const rawLine of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    const line = rawLine.replace(/\s+$/, "");
    if (!line.trim()) {
      flushParagraph();
      continue;
    }

    const heading = HEADING.exec(line.trim());
    if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1].length;
      blocks.push({ kind: level === 1 ? "h1" : level === 2 ? "h2" : "h3", inlines: parseInline(heading[2].replace(/\s*#+$/, "")) });
      continue;
    }
    if (RULE.test(line.trim())) {
      flushParagraph();
      flushList();
      blocks.push({ kind: "hr" });
      continue;
    }

    const bullet = BULLET.exec(line);
    const ordered = bullet ? null : ORDERED.exec(line);
    if (bullet || ordered) {
      flushParagraph();
      const indent = (bullet ? bullet[1] : ordered![1]).replace(/\t/g, "  ").length;
      const kind = bullet ? "ul" : "ol";
      const item: ListItem = { inlines: parseInline(bullet ? bullet[2] : ordered![3]) };
      const start = ordered ? Number(ordered[2]) : 1;
      const current = list as ListBlock | null;
      const parent = current?.items[current.items.length - 1];
      if (indent >= 2 && parent) {
        if (!parent.children || parent.children.kind !== kind) parent.children = { kind, start, items: [] };
        parent.children.items.push(item);
      } else {
        if (!current || current.kind !== kind) {
          flushList();
          list = { kind, start, items: [] };
        }
        (list as ListBlock | null)?.items.push(item);
      }
      continue;
    }

    const open = list as ListBlock | null;
    if (open && /^\s{2,}/.test(rawLine)) {
      // A wrapped list line: it belongs to the item above.
      const last = open.items[open.items.length - 1];
      const target = last.children ? last.children.items[last.children.items.length - 1] : last;
      target.inlines.push(...parseInline(` ${line.trim()}`));
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  flushParagraph();
  flushList();
  return blocks;
}

function isList(block: Block): block is ListBlock {
  return "items" in block;
}

export function countTodos(blocks: Block[]): number {
  let count = 0;
  const visitInlines = (inlines: Inline[]) => {
    for (const inline of inlines) if (inline.todo) count += 1;
  };
  const visitList = (list: ListBlock) => {
    for (const item of list.items) {
      visitInlines(item.inlines);
      if (item.children) visitList(item.children);
    }
  };
  for (const block of blocks) {
    if (isList(block)) visitList(block);
    else if (block.kind !== "hr") visitInlines(block.inlines);
  }
  return count;
}

// ── HTML (exports) ───────────────────────────────────────────────────────

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function inlinesToHtml(inlines: Inline[]): string {
  return inlines
    .map((inline) => {
      let html = escapeHtml(inline.text);
      if (inline.todo) html = `<mark>${html}</mark>`;
      if (inline.em) html = `<em>${html}</em>`;
      if (inline.strong) html = `<strong>${html}</strong>`;
      return html;
    })
    .join("");
}

function listToHtml(list: ListBlock): string {
  const items = list.items.map((item) => `<li>${inlinesToHtml(item.inlines)}${item.children ? listToHtml(item.children) : ""}</li>`).join("");
  return list.kind === "ol" ? `<ol${list.start !== 1 ? ` start="${list.start}"` : ""}>${items}</ol>` : `<ul>${items}</ul>`;
}

export function blocksToHtml(blocks: Block[]): string {
  return blocks
    .map((block, index) => {
      switch (block.kind) {
        case "h1":
          return `<h1>${inlinesToHtml(block.inlines)}</h1>`;
        case "h2":
          return `<h2>${inlinesToHtml(block.inlines)}</h2>`;
        case "h3":
          return `<h3>${inlinesToHtml(block.inlines)}</h3>`;
        case "p":
          // The line right under the title is the header (service · CHU · date).
          return `<p${index === 1 && blocks[0]?.kind === "h1" ? ' class="meta"' : ""}>${inlinesToHtml(block.inlines)}</p>`;
        case "hr":
          return "<hr>";
        default:
          return listToHtml(block);
      }
    })
    .join("\n");
}

// ── Plain text (clipboard) ───────────────────────────────────────────────

const plainInlines = (inlines: Inline[]) => inlines.map((inline) => inline.text).join("");

function listToPlain(list: ListBlock, depth: number): string[] {
  const pad = "   ".repeat(depth);
  return list.items.flatMap((item, index) => [
    `${pad}${list.kind === "ol" ? `${list.start + index}.` : "-"} ${plainInlines(item.inlines)}`,
    ...(item.children ? listToPlain(item.children, depth + 1) : []),
  ]);
}

export function blocksToPlain(blocks: Block[]): string {
  const lines: string[] = [];
  for (const block of blocks) {
    if (block.kind === "hr") lines.push("", "────────", "");
    else if (isList(block)) lines.push(...listToPlain(block, 0), "");
    else if (block.kind === "h1" || block.kind === "h2") lines.push(plainInlines(block.inlines).toUpperCase(), "");
    else if (block.kind === "h3") lines.push(plainInlines(block.inlines), "");
    else lines.push(plainInlines(block.inlines), "");
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
