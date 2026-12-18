/**
 * SVG schemas in a Copilot reply (pure, no DOM: shared by the renderer and
 * the routes).
 *
 * The models are asked for one ```svg block per schema (lib/ai/copilot-brain.ts
 * COPILOT_SVG_DIRECTIVE). What they write anyway is normalized here, outside
 * other code blocks, so that a schema is always drawn and never printed as
 * code (product order 2026-12-16):
 *  - a raw <svg>…</svg> gets its own ```svg block, whether it opens a line,
 *    follows a list or quote marker, or starts in the middle of a sentence
 *    (the text around it stays text); an <?xml…?>, <!DOCTYPE svg…>, comment
 *    or HTML wrapper (<div align="center">, <figure>, <center>, <p>) around it
 *    goes with it;
 *  - a block tagged svg in any case, or xml / html / markup / text / nothing
 *    whose first line (past such a prologue) opens an <svg>, is tagged svg,
 *    and "```svg<svg …" written on one line is split;
 *  - a drawing's block ends at the </svg> that closes it: what the model left
 *    after it inside the block (a caption, a second drawing) is taken out of
 *    it, and a fence glued to the tag ("</svg>```") closes it;
 *  - a drawing's block always starts at the margin, so the Markdown cleaner
 *    and the block splitter never take its code for prose.
 * A bare "<svg>" named in a sentence (no xmlns, viewBox or size) stays text.
 * The figure itself is drawn, sanitized, by components/assistant/SvgFigure.tsx.
 */

import { parseSchema } from "@/lib/medart-schema";

const FENCE = /^(\s*)(`{3,}|~{3,})(.*)$/;
const SVG_TAG = /<svg(?=[\s>/]|$)/i;
const SVG_AT_START = /^\s*<svg(?=[\s>/]|$)/i;
/** An attribute only a real drawing's root carries (a "<svg>" named in a sentence has none). */
const ROOT_HINT = /\b(?:xmlns|viewBox|width|height)\s*=/i;
/** First word of a fence's info string a model puts a drawing under. */
const SVG_LIKE_INFO = new Set(["", "svg", "xml", "html", "htm", "xhtml", "markup", "svg+xml", "image/svg+xml", "text", "txt", "plaintext", "plain"]);
/** What may sit around a drawing and goes with it: a prologue, a comment, an HTML wrapper's tag, a table's stray pipe. */
const JUNK_PIECE = /^\s*(?:<\?xml[^>]*>|<!DOCTYPE\s+svg[^>]*>|<!--[\s\S]*?-->|<\/?(?:div|figure|figcaption|center|p|span|section|picture)(?:\s[^<>]*)?>|\|)/i;
/** A quoted fence line ("> ```svg", "> ```") around a drawing written in a quote. */
const QUOTED_FENCE = /^\s*(?:>\s*)+(?:`{3,}|~{3,})\s*(?:svg|xml|html)?\s*$/i;
const WRAPPER_TAG = /<\/?(?:div|figure|figcaption|center|p|span|section|picture)(?:\s[^<>]*)?>/gi;
/** How many lines after a drawing still belong to its wrapper (a caption, the closing tags). */
const NEAR_LINES = 3;
/** Nothing but list or quote markers: dropped with the drawing they introduced. */
const BARE_MARKERS = /^\s*(?:(?:[-*+]|\d{1,3}[.)])\s+|>\s?)*$/;

function closesFence(line: string, fence: string): boolean {
  const match = FENCE.exec(line);
  return Boolean(match && match[2][0] === fence[0] && match[2].length >= fence.length && !match[3].trim());
}

/** Whether `text` holds nothing but what goes with a drawing (see JUNK_PIECE). Blank counts. */
function isJunk(text: string): boolean {
  if (QUOTED_FENCE.test(text)) return true;
  let rest = text;
  for (let guard = 0; guard < 40; guard += 1) {
    if (!rest.trim()) return true;
    const match = JUNK_PIECE.exec(rest);
    if (!match || !match[0]) return false;
    rest = rest.slice(match[0].length);
  }
  return !rest.trim();
}

/** `text` past its leading junk (see JUNK_PIECE). */
function skipJunk(text: string): string {
  let rest = text;
  for (let guard = 0; guard < 40; guard += 1) {
    const match = JUNK_PIECE.exec(rest);
    if (!match || !match[0]) break;
    rest = rest.slice(match[0].length);
  }
  return rest;
}

/** Drops the junk lines (a wrapper's opening tag, a prologue) the output ends with: they go with the drawing that follows. */
function dropJunkTail(out: string[]): void {
  for (let k = out.length - 1; k >= 0; k -= 1) {
    if (!out[k].trim()) continue;
    if (!isJunk(out[k])) return;
    out.splice(k, 1);
  }
}

interface DrawingBlock {
  /** The fence written around it ("```", or the model's own "~~~" / "````"). */
  marker: string;
  /** Opened here around a raw <svg>: no fence of the model's closes it. */
  raw: boolean;
  /** <svg> nesting so far. */
  depth: number;
  opened: boolean;
  /** Index of the line holding the model's closing fence (-1: none, or none yet). */
  closeAt: number;
}

/** Every SVG in `text` as a ```svg block (a block still arriving stays open). Text without "<svg" comes back as is. */
export function fenceSvgBlocks(text: string): string {
  if (!text || !/<svg/i.test(text)) return text;
  const lines = text.split("\n");
  const starts: number[] = [];
  for (let k = 0, at = 0; k < lines.length; k += 1) {
    starts.push(at);
    at += lines[k].length + 1;
  }
  let lastClose = -1;
  const closeTags = /<\/svg\s*>/gi;
  while (closeTags.exec(text)) lastClose = closeTags.lastIndex;

  /** The first line from `from` that closes a fence opened with `marker`, or -1. */
  const findClose = (from: number, marker: string) => {
    for (let k = from; k < lines.length; k += 1) if (closesFence(lines[k], marker)) return k;
    return -1;
  };
  /** The first line from `from` (before `limit`) that is neither blank nor junk, or null. */
  const firstFilled = (from: number, limit: number) => {
    const end = limit === -1 ? lines.length : limit;
    for (let k = from; k < end; k += 1) if (!isJunk(lines[k])) return lines[k];
    return null;
  };
  /** Where a drawing starts in a line of prose (outside `inline code`), or -1. */
  const drawingStart = (line: string, offset: number) => {
    const pattern = /<svg(?=[\s>/]|$)/gi;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(line))) {
      const at = match.index;
      if ((line.slice(0, at).match(/`/g)?.length ?? 0) % 2 === 1) continue;
      const from = offset + at;
      const gt = text.indexOf(">", from);
      const tag = text.slice(from, Math.min(gt === -1 ? text.length : gt + 1, from + 800));
      // A real drawing's root (or one whose tag is still arriving); at a line's start, one with its </svg> to come.
      const leading = BARE_MARKERS.test(line.slice(0, at).replace(WRAPPER_TAG, ""));
      if (ROOT_HINT.test(tag) || gt === -1 || (leading && lastClose > from)) return at;
    }
    return -1;
  };

  const out: string[] = [];
  let code: string | null = null; // inside a model's code block that is not a drawing: its fence
  let drawing: DrawingBlock | null = null;
  let swallowAt = -1; // the model's closing fence of a drawing block already closed at its </svg>
  let near = 0; // lines still close to a drawing: its wrapper's tags (and a caption's) go with it
  let carry: { text: string; offset: number } | null = null; // the rest of a line, still to read
  let i = 0;

  const closeDrawing = (block: DrawingBlock) => {
    out.push(block.marker);
    if (!block.raw && block.closeAt !== -1) swallowAt = block.closeAt;
    drawing = null;
    near = NEAR_LINES;
  };

  while (carry !== null || i < lines.length) {
    let line: string;
    let offset: number;
    let index = -1;
    if (carry !== null) {
      line = carry.text;
      offset = carry.offset;
      carry = null;
    } else {
      index = i;
      line = lines[i];
      offset = starts[i];
      i += 1;
    }

    // A model's code block (not a drawing): as written.
    if (code !== null) {
      out.push(line);
      if (closesFence(line, code)) code = null;
      continue;
    }

    // Inside a drawing's block.
    if (drawing !== null) {
      const block: DrawingBlock = drawing;
      if (index !== -1 && index === block.closeAt) {
        out.push(block.marker);
        drawing = null;
        near = NEAR_LINES;
        continue;
      }
      let scanFrom = 0;
      if (!block.opened) {
        const at = line.search(SVG_TAG);
        if (at === -1) {
          // A prologue, comment or wrapper before the drawing goes; anything else stays as written.
          if (!isJunk(line)) out.push(line);
          continue;
        }
        if (isJunk(line.slice(0, at))) {
          line = line.slice(at);
          offset += at;
        } else scanFrom = at;
      }
      const tags = /<svg(?=[\s>/]|$)|<\/svg\s*>/gi;
      tags.lastIndex = scanFrom;
      let end = -1;
      let match: RegExpExecArray | null;
      while ((match = tags.exec(line))) {
        if (match[0][1] === "/") {
          if (!block.opened) continue;
          block.depth -= 1;
          if (block.depth <= 0) {
            end = tags.lastIndex;
            break;
          }
        } else {
          block.opened = true;
          block.depth += 1;
        }
      }
      if (end === -1) {
        out.push(line);
        continue;
      }
      // The drawing is whole: its block ends here.
      out.push(line.slice(0, end));
      const tail = line.slice(end);
      const glued = /^\s*(`{3,}|~{3,})(.*)$/.exec(tail);
      if (!block.raw && glued && glued[1][0] === block.marker[0] && glued[1].length >= block.marker.length) {
        // "</svg>```": the model's closing fence, glued to the tag.
        out.push(block.marker);
        drawing = null;
        near = NEAR_LINES;
        const rest = glued[2].trimStart();
        if (rest) carry = { text: rest, offset: offset + line.length - rest.length };
        continue;
      }
      if (!isJunk(tail)) {
        // Text right after the drawing, on its line: prose again.
        closeDrawing(block);
        const rest = tail.trimStart();
        carry = { text: rest, offset: offset + line.length - rest.length };
        continue;
      }
      let next = i;
      while (next < lines.length && next !== block.closeAt && isJunk(lines[next])) next += 1;
      if (!block.raw && next === block.closeAt) {
        i = next; // its closing fence comes next (the junk in between goes)
        continue;
      }
      if (next === lines.length - 1 && /^\s*(?:`{1,2}|~{1,2})$/.test(lines[next])) next += 1; // a fence still arriving
      if (next >= lines.length) {
        // The end of the text so far: the block stays open while the rest arrives (or ends with the reply).
        i = next;
        continue;
      }
      // Something else follows (a caption, a second drawing): the drawing's block ends here.
      closeDrawing(block);
      i = next;
      continue;
    }

    // Prose.
    if (index !== -1 && index === swallowAt) {
      swallowAt = -1;
      continue;
    }
    const opening = FENCE.exec(line);
    if (opening) {
      near = 0;
      const marker = opening[2];
      let info = opening[3];
      // "```svg<svg …": the drawing glued to its fence.
      const glued = /^\s*([\w+./-]*)\s*(<[\s\S]*)$/.exec(info);
      let gluedRest: { text: string; offset: number } | null = null;
      if (glued && SVG_LIKE_INFO.has(glued[1].toLowerCase()) && SVG_AT_START.test(skipJunk(glued[2]))) {
        info = glued[1];
        gluedRest = { text: glued[2], offset: offset + line.length - glued[2].length };
      }
      const language = info.trim().split(/\s+/)[0].toLowerCase();
      const closeAt = findClose(i, marker);
      let isDrawing = language === "svg";
      if (!isDrawing && SVG_LIKE_INFO.has(language)) {
        const first = gluedRest ? gluedRest.text : firstFilled(i, closeAt);
        isDrawing = first !== null && SVG_AT_START.test(skipJunk(first));
      }
      if (isDrawing) {
        out.push(`${marker}svg`);
        drawing = { marker, raw: false, depth: 0, opened: false, closeAt };
        carry = gluedRest;
      } else {
        out.push(line);
        code = marker;
      }
      continue;
    }
    let unwrap = false;
    if (near > 0) {
      if (!line.trim()) {
        out.push(line);
        continue;
      }
      near -= 1;
      if (isJunk(line)) continue; // the wrapper's closing tags (</div>, </figure>…)
      unwrap = true; // a caption in <figcaption> or <p>: its text, without the tags
    }
    const at = drawingStart(line, offset);
    if (at === -1) {
      out.push(unwrap ? line.replace(WRAPPER_TAG, "") : line);
      continue;
    }
    const lead = line.slice(0, at).replace(WRAPPER_TAG, "");
    if (BARE_MARKERS.test(lead)) dropJunkTail(out);
    else out.push(lead.trimEnd(), "");
    out.push("```svg");
    drawing = { marker: "```", raw: true, depth: 0, opened: false, closeAt: -1 };
    carry = { text: line.slice(at), offset: offset + at };
  }
  return out.join("\n");
}

/** The drawing in an svg block: from its <svg to the </svg> that closes it, or null while it is not whole. */
export function svgMarkupOf(code: string): string | null {
  const tags = /<svg(?=[\s>/])|<\/svg\s*>/gi;
  let depth = 0;
  let start = -1;
  let match: RegExpExecArray | null;
  while ((match = tags.exec(code))) {
    if (match[0][1] === "/") {
      if (start === -1) continue;
      depth -= 1;
      if (depth === 0) return code.slice(start, tags.lastIndex);
    } else {
      if (start === -1) start = match.index;
      depth += 1;
    }
  }
  return null;
}

/** Whether an SVG block has arrived whole: it opens an <svg> and holds the </svg> that closes it. */
export function isCompleteSvg(markup: string): boolean {
  return svgMarkupOf(markup) !== null;
}

/**
 * Whether a code block is a drawing, whatever fence it came in: tagged svg
 * (any case), or tagged like markup / not at all with an <svg> first (past a
 * prologue). The renderer's net under fenceSvgBlocks.
 */
export function isSvgCodeBlock(language: string, code: string): boolean {
  const tag = language.trim().toLowerCase();
  if (tag === "svg") return true;
  return SVG_LIKE_INFO.has(tag) && SVG_AT_START.test(skipJunk(code.replace(/^\s+/, "")));
}

/** The <title> of an SVG, in plain text (empty when it has none). */
export function svgTitle(markup: string): string {
  const match = /<title[^>]*>([^<]{1,160})<\/title>/i.exec(markup);
  return match ? match[1].replace(/\s+/g, " ").trim() : "";
}

/** `text` with each drawing's block — or MedArt schema's (```medart-schema) — replaced by one line (`placeholder`, given its code). */
function replaceSvgBlocks(text: string, placeholder: (markup: string, schema: boolean) => string): string {
  const fenced = fenceSvgBlocks(text);
  if (!/^\s*(`{3,}|~{3,})svg/im.test(fenced) && !/^\s*(`{3,}|~{3,})\s*medart-schema\s*$/im.test(fenced)) return text;
  const lines = fenced.split("\n");
  const out: string[] = [];
  let fence: string | null = null;
  let svg: string[] | null = null;
  let schema = false;
  for (const line of lines) {
    if (fence === null) {
      const opening = FENCE.exec(line);
      if (opening) {
        fence = opening[2];
        const info = opening[3].trim().toLowerCase();
        schema = info === "medart-schema";
        if (info === "svg" || schema) svg = [];
        else out.push(line);
        continue;
      }
      out.push(line);
      continue;
    }
    if (closesFence(line, fence)) {
      fence = null;
      if (svg) out.push(placeholder(svg.join("\n"), schema));
      else out.push(line);
      svg = null;
      continue;
    }
    if (svg) svg.push(line);
    else out.push(line);
  }
  if (svg) out.push(placeholder(svg.join("\n"), schema));
  return out.join("\n");
}

/** The "title" written in a block's JSON: that of an ECG or a curve (lib/medart-visuals), which is no schema. */
function blockTitle(markup: string): string {
  const match = /"title"\s*:\s*"((?:[^"\\\n]|\\.)*)"/.exec(markup);
  if (!match) return "";
  try {
    return (JSON.parse(`"${match[1]}"`) as string).replace(/\s+/g, " ").trim().slice(0, 110);
  } catch {
    return "";
  }
}

/**
 * The reply as a model needs it in a later turn: each schema replaced by one
 * line naming it. The drawing code is of no use to the next answer and would
 * cost its input tokens in every later message of the conversation.
 */
export function compactSvgForHistory(text: string): string {
  return replaceSvgBlocks(text, (markup, schema) => {
    if (schema) {
      const title = parseSchema(markup)?.title || blockTitle(markup);
      return title ? `[Schéma déjà affiché : ${title}]` : "[Schéma déjà affiché]";
    }
    const title = svgTitle(markup);
    return title ? `[Schéma SVG déjà affiché : ${title}]` : "[Schéma SVG déjà affiché]";
  });
}

/** The reply as plain text (a renderer that failed to load or to draw): each schema named, never its code. */
export function plainTextWithoutSvg(text: string): string {
  return replaceSvgBlocks(text, (markup, schema) => {
    const title = schema ? parseSchema(markup)?.title || blockTitle(markup) : svgTitle(markup);
    return title ? `[Schéma : ${title}]` : "[Schéma]";
  });
}
