/**
 * Mode Tableau — text helpers shared by the server repairer and the client
 * layout. Board text uses the prototype's markup: `_{sub}`, `^{sup}` and the
 * drawn tokens → ↑ ↓ ≤ ≥ ≠ ✓ ⇌ ⚠ ← ≈.
 *
 * The continuous lesson's texts (./lesson) also carry `**key term**` and
 * `==to remember==`: normalizeRichText keeps them, normalizeBoardText does not.
 *
 * Kept free of Unicode property escapes and lookbehind: this file can end up
 * in a client chunk (scripts/check-browser-compat.mjs).
 */
import { plainFormula } from "./latex";

export const TABLEAU_TOKENS = ["→", "↑", "↓", "≤", "≥", "≠", "✓", "⇌", "⚠", "←", "≈"] as const;

const SUBSCRIPTS: Record<string, string> = {
  "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9", "₊": "+", "₋": "–",
};
const SUPERSCRIPTS: Record<string, string> = {
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁺": "+", "⁻": "–",
};
const TO_SUBSCRIPT: Record<string, string> = Object.fromEntries(Object.entries(SUBSCRIPTS).map(([k, v]) => [v, k]));
const TO_SUPERSCRIPT: Record<string, string> = Object.fromEntries(Object.entries(SUPERSCRIPTS).map(([k, v]) => [v, k]));

const MAX_GROUP = 12;
// C0/C1 control characters except tab/newline (replaced by spaces anyway).
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B\u2028\u2029\uFEFF]/g;

/** Calls `visit` for each markup group or plain character of `src`. */
function scan(src: string, visit: (piece: { kind: "char"; text: string } | { kind: "sub" | "sup"; text: string }) => void): void {
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if ((c === "_" || c === "^") && src[i + 1] === "{") {
      const close = src.indexOf("}", i + 2);
      const nested = src.indexOf("{", i + 2);
      if (close > i + 2 && (nested === -1 || nested > close) && close - (i + 2) <= MAX_GROUP) {
        visit({ kind: c === "_" ? "sub" : "sup", text: src.slice(i + 2, close) });
        i = close;
        continue;
      }
    }
    visit({ kind: "char", text: c });
  }
}

/** The text a reader sees: markup groups reduced to their content. */
export function visibleText(src: string): string {
  let out = "";
  scan(src, (piece) => {
    out += piece.text;
  });
  return out;
}

/** Visible length in code points (an accented letter or a token counts 1). */
export function visibleLength(src: string): number {
  return Array.from(visibleText(src)).length;
}

/** Converts Unicode sub/superscript runs into `_{…}` / `^{…}` markup. */
function unicodeScriptsToMarkup(src: string): string {
  let out = "";
  let run = "";
  let runKind: "sub" | "sup" | null = null;
  const flush = () => {
    if (runKind && run) out += `${runKind === "sub" ? "_" : "^"}{${run}}`;
    run = "";
    runKind = null;
  };
  for (const ch of Array.from(src)) {
    const sub = SUBSCRIPTS[ch];
    const sup = SUPERSCRIPTS[ch];
    const kind = sub !== undefined ? "sub" : sup !== undefined ? "sup" : null;
    if (kind) {
      if (runKind !== kind) flush();
      runKind = kind;
      run += kind === "sub" ? sub : sup;
      continue;
    }
    flush();
    out += ch;
  }
  flush();
  return out;
}

/** Keeps well-formed `_{…}` / `^{…}` groups, unwraps malformed ones, drops stray braces. */
function repairMarkup(src: string): string {
  let out = "";
  scan(src, (piece) => {
    if (piece.kind === "char") {
      if (piece.text === "{") {
        // The opening brace of a malformed group: drop its "_" / "^" marker too.
        if (out.endsWith("_") || out.endsWith("^")) out = out.slice(0, -1);
        return;
      }
      if (piece.text !== "}") out += piece.text;
      return;
    }
    const inner = piece.text.trim();
    if (inner) out += `${piece.kind === "sub" ? "_" : "^"}{${inner}}`;
  });
  return out;
}

/** Normalizes model text for the board: markup, ASCII arrows, no markdown, no LaTeX, one line. */
export function normalizeBoardText(raw: string): string {
  if (typeof raw !== "string") return "";
  let text = plainFormula(raw).replace(CONTROL_CHARS, "").replace(/[\t\r\n]+/g, " ");
  text = text.replace(/\*\*|__|`+/g, "").replace(/^#+\s*/, "");
  text = text
    .replace(/<->|<=>|⇄|↔/g, "⇌")
    .replace(/-->|->|=>|⟶|⇒/g, "→")
    .replace(/<--|<-|⟵|⇐/g, "←")
    .replace(/<=|⩽/g, "≤")
    .replace(/>=|⩾/g, "≥")
    .replace(/!=|=\/=/g, "≠")
    .replace(/✔\uFE0F|✔|☑\uFE0F|✅/g, "✓")
    .replace(/⚠\uFE0F/g, "⚠")
    .replace(/\uFE0F/g, "");
  text = unicodeScriptsToMarkup(text);
  text = repairMarkup(text);
  return text.replace(/\s{2,}/g, " ").trim();
}

/** Stand-ins for `**` and `==` while the rest of a rich text is worked on (private use characters, never in a text). */
const STRONG = "\uE000";
const MARKED = "\uE001";

const hideMarkers = (src: string) => src.replace(/\*\*/g, STRONG).replace(/==/g, MARKED);
const showMarkers = (src: string) => src.replace(/\uE000/g, "**").replace(/\uE001/g, "==");

/** Drops a marker left alone and an emphasis around nothing: a text never ends inside an emphasis. */
function pairMarkers(src: string): string {
  let out = src;
  for (const marker of [STRONG, MARKED]) {
    const parts = out.split(marker);
    // An even number of parts is an odd number of markers: the last one opens an emphasis nothing closes.
    if (parts.length % 2 === 0) out = parts.slice(0, -1).join(marker) + parts[parts.length - 1];
  }
  return out.replace(/\uE000\s*\uE000|\uE001\s*\uE001/g, " ").replace(/\s{2,}/g, " ").trim();
}

/** Normalizes a text of the continuous lesson: as normalizeBoardText, its `**key terms**` and `==highlights==` kept. */
export function normalizeRichText(raw: string): string {
  if (typeof raw !== "string") return "";
  const kept = raw
    // « a == b » is an equality, not a highlight.
    .replace(/(\s)={2,}(?=\s)/g, "$1=")
    // A list marker, and the emphasis of a single star.
    .replace(/^\s*(?:[-•*]\s+)/, "")
    .replace(/(^|[\s(«])\*([^\s*][^*\n]{0,90}?)\*(?=[\s).,;:!?»]|$)/g, "$1$2");
  return showMarkers(pairMarkers(normalizeBoardText(hideMarkers(kept))));
}

/** A rich text without its emphasis markers: board markup only. */
export function richToBoard(src: string): string {
  return src.replace(/\*\*|==/g, "");
}

/** Clips a rich text to `max` visible characters: at the end of a sentence when one is close, else at a word, its emphasis closed. */
export function clipRichText(src: string, max: number): string {
  if (visibleLength(richToBoard(src)) <= max) return src;
  let out = "";
  let used = 0;
  let stopped = false;
  scan(hideMarkers(src), (piece) => {
    if (stopped) return;
    if (piece.text === STRONG || piece.text === MARKED) {
      out += piece.text;
      return;
    }
    const length = Array.from(piece.text).length;
    if (used + length > max - 1) {
      stopped = true;
      return;
    }
    out += piece.kind === "char" ? piece.text : `${piece.kind === "sub" ? "_" : "^"}{${piece.text}}`;
    used += length;
  });
  const sentence = Math.max(out.lastIndexOf(". "), out.lastIndexOf("; "), out.lastIndexOf("؛ "));
  if (sentence >= out.length * 0.6) return showMarkers(pairMarkers(out.slice(0, out[sentence] === "." ? sentence + 1 : sentence)));
  const space = out.lastIndexOf(" ");
  if (space >= Math.floor(out.length * 0.6)) out = out.slice(0, space);
  return `${showMarkers(pairMarkers(out)).replace(TRAILING_JUNK, "")}…`;
}

/** Plain text (no markup) for UI strings: groups become Unicode scripts where possible. */
export function markupToPlain(src: string): string {
  let out = "";
  scan(src, (piece) => {
    if (piece.kind === "char") {
      if (piece.text !== "{" && piece.text !== "}") out += piece.text;
      return;
    }
    const map = piece.kind === "sub" ? TO_SUBSCRIPT : TO_SUPERSCRIPT;
    const chars = Array.from(piece.text.replace(/-/g, "–"));
    out += chars.every((ch) => map[ch] !== undefined) ? chars.map((ch) => map[ch]).join("") : piece.text;
  });
  return out;
}

const TRAILING_JUNK = /[\s,.;:·\-–—(/]+$/;

/**
 * Clips board text to `max` visible characters, at a word boundary when one
 * is close, and never inside a markup group. Adds "…" when it cut.
 */
export function clipBoardText(src: string, max: number): string {
  if (visibleLength(src) <= max) return src;
  const budget = Math.max(1, max - 1);
  let out = "";
  let used = 0;
  let stopped = false;
  scan(src, (piece) => {
    if (stopped) return;
    const len = Array.from(piece.text).length;
    if (used + len > budget) {
      stopped = true;
      return;
    }
    out += piece.kind === "char" ? piece.text : `${piece.kind === "sub" ? "_" : "^"}{${piece.text}}`;
    used += len;
  });
  const space = out.lastIndexOf(" ");
  if (space >= Math.floor(out.length * 0.6)) out = out.slice(0, space);
  return `${out.replace(TRAILING_JUNK, "")}…`;
}

/** Clips plain text (titles, menu names) to `max` characters at a word boundary. */
export function clipPlainText(src: string, max: number): string {
  const chars = Array.from(src);
  if (chars.length <= max) return src;
  let out = chars.slice(0, Math.max(1, max - 1)).join("");
  const space = out.lastIndexOf(" ");
  if (space >= Math.floor(out.length * 0.6)) out = out.slice(0, space);
  return `${out.replace(TRAILING_JUNK, "")}…`;
}

/**
 * Clips spoken text to `max` characters: at the last sentence end when it
 * keeps most of the text, else at a word boundary with "…".
 */
export function clipSpokenText(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  let cut = -1;
  for (let i = head.length - 1; i >= 0; i--) {
    const c = head[i];
    if ((c === "." || c === "!" || c === "?" || c === "…") && (i === head.length - 1 || head[i + 1] === " ")) {
      cut = i;
      break;
    }
  }
  if (cut >= Math.floor(max * 0.4)) return head.slice(0, cut + 1).trim();
  const body = head.slice(0, max - 1);
  const space = body.lastIndexOf(" ");
  return `${(space > 0 ? body.slice(0, space) : body).replace(TRAILING_JUNK, "")}…`;
}
