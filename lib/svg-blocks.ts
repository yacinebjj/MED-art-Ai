/**
 * SVG schemas in a Copilot reply (pure, no DOM: shared by the renderer and
 * the routes).
 *
 * The models are asked for one ```svg block per schema (lib/ai/copilot-brain.ts
 * COPILOT_SVG_DIRECTIVE). What they write anyway is normalized here, outside
 * other code blocks: a raw <svg>…</svg> at the start of a line is put in a
 * ```svg block (an <?xml or <!DOCTYPE line just before it is dropped), and a block
 * tagged xml, html or nothing whose first line opens an <svg> is tagged svg.
 * The figure itself is drawn, sanitized, by components/assistant/SvgFigure.tsx.
 */

const FENCE = /^(\s{0,3})(`{3,}|~{3,})(.*)$/;
const SVG_OPEN = /<svg[\s>/]/gi;
const SVG_CLOSE = /<\/svg\s*>/gi;
const SVG_START_LINE = /^\s{0,3}<svg[\s>/]/i;
const SVG_PROLOGUE_LINE = /^\s{0,3}<(\?xml\s|!DOCTYPE\s+svg)/i;
const SVG_LIKE_INFO = new Set(["", "xml", "html", "svg+xml", "image/svg+xml"]);

function count(pattern: RegExp, text: string): number {
  return text.match(pattern)?.length ?? 0;
}

function closesFence(line: string, fence: string): boolean {
  const match = FENCE.exec(line);
  return Boolean(match && match[2][0] === fence[0] && match[2].length >= fence.length && !match[3].trim());
}

/** Index of the first non-blank line after `from`, or -1. */
function nextFilled(lines: string[], from: number): number {
  for (let i = from; i < lines.length; i += 1) if (lines[i].trim()) return i;
  return -1;
}

/** Every SVG in `text` as a ```svg block (a block still arriving stays open). Text without "<svg" comes back as is. */
export function fenceSvgBlocks(text: string): string {
  if (!text || !/<svg/i.test(text)) return text;
  const lines = text.split("\n");
  const out: string[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (fence !== null) {
      out.push(line);
      if (closesFence(line, fence)) fence = null;
      continue;
    }
    const opening = FENCE.exec(line);
    if (opening) {
      fence = opening[2];
      const info = opening[3].trim().toLowerCase();
      const first = nextFilled(lines, i + 1);
      const svgInside = first !== -1 && (SVG_START_LINE.test(lines[first]) || SVG_PROLOGUE_LINE.test(lines[first]));
      out.push(info !== "svg" && SVG_LIKE_INFO.has(info) && svgInside ? `${opening[1]}${fence}svg` : line);
      continue;
    }
    const prologue = SVG_PROLOGUE_LINE.test(line);
    if (!SVG_START_LINE.test(line) && !(prologue && /^\s{0,3}(<svg[\s>/]|<!DOCTYPE\s+svg)/i.test(lines[nextFilled(lines, i + 1)] ?? ""))) {
      out.push(line);
      continue;
    }
    // A raw SVG: up to the </svg> that closes it (nested <svg> elements counted).
    const block: string[] = [];
    let depth = 0;
    let opened = false;
    let rest = "";
    let j = i;
    for (; j < lines.length; j += 1) {
      const current = lines[j];
      if (!opened && SVG_PROLOGUE_LINE.test(current)) continue;
      depth += count(SVG_OPEN, current);
      opened = opened || depth > 0;
      const closes = count(SVG_CLOSE, current);
      if (opened && depth - closes <= 0 && closes > 0) {
        // Cut after the last </svg> on this line: anything after it is prose again.
        const at = current.toLowerCase().lastIndexOf("</svg");
        const end = current.indexOf(">", at) + 1;
        block.push(current.slice(0, end));
        rest = current.slice(end).trim();
        depth = 0;
        break;
      }
      depth -= closes;
      block.push(current);
    }
    out.push("```svg", ...block);
    if (j < lines.length) {
      out.push("```");
      if (rest) out.push("", rest);
    }
    i = j;
  }
  return out.join("\n");
}

/** Whether an SVG block has arrived whole: it opens an <svg> and ends with the </svg> that closes it. */
export function isCompleteSvg(markup: string): boolean {
  const trimmed = markup.trim();
  if (!/<svg[\s>/]/i.test(trimmed) || !/<\/svg\s*>$/i.test(trimmed)) return false;
  return count(SVG_OPEN, trimmed) <= count(SVG_CLOSE, trimmed);
}

/** The <title> of an SVG, in plain text (empty when it has none). */
export function svgTitle(markup: string): string {
  const match = /<title[^>]*>([^<]{1,160})<\/title>/i.exec(markup);
  return match ? match[1].replace(/\s+/g, " ").trim() : "";
}

/**
 * The reply as a model needs it in a later turn: each schema replaced by one
 * line naming it. The drawing code is of no use to the next answer and would
 * cost its input tokens in every later message of the conversation.
 */
export function compactSvgForHistory(text: string): string {
  const fenced = fenceSvgBlocks(text);
  if (!/^\s{0,3}(`{3,}|~{3,})svg/im.test(fenced)) return text;
  const lines = fenced.split("\n");
  const out: string[] = [];
  let fence: string | null = null;
  let svg: string[] | null = null;
  const placeholder = (markup: string) => {
    const title = svgTitle(markup);
    return title ? `[Schéma SVG déjà affiché : ${title}]` : "[Schéma SVG déjà affiché]";
  };
  for (const line of lines) {
    if (fence === null) {
      const opening = FENCE.exec(line);
      if (opening) {
        fence = opening[2];
        if (opening[3].trim().toLowerCase() === "svg") svg = [];
        else out.push(line);
        continue;
      }
      out.push(line);
      continue;
    }
    if (closesFence(line, fence)) {
      fence = null;
      if (svg) out.push(placeholder(svg.join("\n")));
      else out.push(line);
      svg = null;
      continue;
    }
    if (svg) svg.push(line);
    else out.push(line);
  }
  if (svg) out.push(placeholder(svg.join("\n")));
  return out.join("\n");
}
