/**
 * Mode Tableau — the board's handwriting, measured and laid out before it is
 * written: `**key term**`, `==to remember==`, `_{sub}`, `^{sup}`, the drawn
 * symbols (→ ↑ ↓ ≤ ≥ …), lines that wrap within a width and never shrink,
 * and Arabic written from right to left in its own hand font.
 *
 * Every width comes from a canvas (cached): laying a page out never makes the
 * browser compute the page's layout.
 */

export type TokName = "arrow" | "larrow" | "up" | "down" | "le" | "ge" | "ne" | "check" | "eq" | "warn" | "approx";

const TOK: Record<string, TokName> = { "→": "arrow", "↑": "up", "↓": "down", "≤": "le", "≥": "ge", "≠": "ne", "✓": "check", "⇌": "eq", "⚠": "warn", "←": "larrow", "≈": "approx" };
/** Width of a drawn symbol, per unit of size. */
const TOKW: Record<TokName, number> = { arrow: 1.05, larrow: 1.05, up: 0.52, down: 0.52, le: 0.66, ge: 0.66, ne: 0.66, check: 0.72, eq: 1.08, warn: 0.95, approx: 0.64 };
/** Air between an index or an exponent and the sign that follows it (« C₄, », « K⁺) »). */
const INDEX_GAP = 0.08;
const SUB = 0.68;
const SUP = 0.74;

/** An Arabic text is set smaller and with more air between its lines: its hand font is taller than the Latin one. */
const RTL_SIZE = 0.76;
const RTL_LINE = 1.4;
/** Latin words and figures inside an Arabic line, brought up to its height. */
const RTL_LATIN = 1.24;

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/;
export const hasArabic = (text: string): boolean => ARABIC.test(text);
const LATIN_OR_DIGIT = /[A-Za-z0-9\u00C0-\u024F\u0370-\u03FF%°µ]/;

/** Widths of the hand font, from a canvas: text measured once at 100 px, then scaled. */
export class Type {
  private cx: CanvasRenderingContext2D | null = null;
  private font = "";
  private readonly cache = new Map<string, number>();

  constructor(
    /** The value of --hand: the hand fonts, then the fallbacks. */
    private readonly family: string
  ) {
    try {
      this.cx = document.createElement("canvas").getContext("2d");
    } catch {
      this.cx = null;
    }
  }

  /** The fonts have just loaded: what was measured before is stale. */
  forget(): void {
    this.cache.clear();
    this.font = "";
  }

  width(text: string, size: number, bold: boolean): number {
    if (!text) return 0;
    const key = (bold ? "b" : "n") + text;
    let w = this.cache.get(key);
    if (w === undefined) {
      w = this.measured(text, bold);
      this.cache.set(key, w);
    }
    return (w * size) / 100;
  }

  private measured(text: string, bold: boolean): number {
    if (!this.cx) return text.length * 38;
    const font = `${bold ? 700 : 600} 100px ${this.family}`;
    if (font !== this.font) {
      this.cx.font = font;
      this.font = font;
    }
    return this.cx.measureText(text).width;
  }
}

type PieceKind = "n" | "sub" | "sup" | "tok";
interface Piece {
  k: PieceKind;
  t: string;
  /** Key term, and highlighted words. */
  b: boolean;
  m: boolean;
  /** Latin letters or figures inside an Arabic text. */
  lat: boolean;
}

/** Consecutive characters of one style, placed on its line. */
export interface Run extends Piece {
  /** From the line's start (its right edge in Arabic), and how wide. */
  x: number;
  w: number;
  /** A space comes before it. */
  sp: boolean;
}

export interface TextLine {
  runs: Run[];
  w: number;
  /** Characters to write. */
  n: number;
}

/** A text ready to be written: its lines, their pitch, and how far its letters reach above and below a baseline. */
export interface TextLay {
  src: string;
  lines: TextLine[];
  w: number;
  /** From the top of the first line's letters to the bottom of the last one's. */
  h: number;
  size: number;
  lh: number;
  asc: number;
  desc: number;
  rtl: boolean;
  bold: boolean;
  /** Characters to write, all lines together. */
  n: number;
}

export interface LayOpts {
  bold?: boolean;
  /** Line pitch, per unit of size. */
  line?: number;
}

const SWAP: Record<string, string> = { "→": "←", "←": "→" };
const BRACKET = /[()[\]«»]/;
const STOP = /[.,;:!?…]/;

/** The words of a text, each a list of pieces of one style. */
function parse(src: string, rtl: boolean): Piece[][] {
  const words: Piece[][] = [];
  let word: Piece[] = [];
  let b = false;
  let m = false;
  const push = (k: PieceKind, t: string, own = false) => {
    const lat = rtl && LATIN_OR_DIGIT.test(t);
    const last = word[word.length - 1];
    // Inside an Arabic text, a sign follows the piece it touches (« Na+ », « DII, DIII »), unless it belongs to the Arabic around it (`own`).
    const joins = last && last.k === k && k !== "tok" && last.b === b && last.m === m && (!rtl || last.lat === lat || !(lat || own || ARABIC.test(t)));
    if (joins) last.t += t;
    else word.push({ k, t, b, m, lat });
  };
  const close = () => {
    if (word.length) words.push(word);
    word = [];
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "*" && src[i + 1] === "*") {
      b = !b;
      i += 1;
      continue;
    }
    if (c === "=" && src[i + 1] === "=") {
      m = !m;
      i += 1;
      continue;
    }
    if (c === " " || c === "\n" || c === "\t") {
      close();
      continue;
    }
    if ((c === "_" || c === "^") && src[i + 1] === "{") {
      const end = src.indexOf("}", i + 2);
      // An unclosed group is plain text.
      if (end > i + 2) {
        push(c === "_" ? "sub" : "sup", src.slice(i + 2, end));
        i = end;
        continue;
      }
    }
    if (TOK[c]) {
      // In Arabic the symbols are the font's own characters: the browser places them with the line.
      if (rtl) push("n", SWAP[c] ?? c);
      else word.push({ k: "tok", t: c, b, m, lat: false });
      continue;
    }
    // A French term in brackets, or at the end of an Arabic sentence: the bracket and the full stop run from right to left too.
    push("n", c, rtl && (BRACKET.test(c) || (STOP.test(c) && !LATIN_OR_DIGIT.test(src.slice(i + 1).replace(/^[\s.,;:!?…*=]+/, "").charAt(0)))));
  }
  close();
  return words;
}

const textOf = (word: Piece[]): string => word.map((p) => p.t).join("");
/** A letter or a Roman numeral that ends a name: « troponine C », « hépatite B », « type II ». */
const MARK = /^(?:[A-Z]|I{1,3}|IV|VI{0,3}|IX|XI{0,3})[,.;:)]*$/;
/** Two words a line never separates: « a : », « ( a », « ≥ 5 », « débit ↓ », « troponine C », a number and its unit. */
function glued(before: string, after: string): boolean {
  if (/^[:;!?»)\]%°…]/.test(after) || /[«([]$/.test(before)) return true;
  if (/^[↑↓]/.test(after) || (MARK.test(after) && /[a-zà-ÿœ]{3}$/.test(before))) return true;
  if (/^[<>≤≥≈=±×÷+–-]$/.test(before) && /^\d/.test(after)) return true;
  return /\d$/.test(before) && /^[A-Za-zµ°%/]{1,7}[,.;:)]?$/.test(after);
}

/** « SpO₂ < 92 % », « pH ≥ 7,35 », « rayon ÷ 2 »: a figure stays with the short name it is about, where the line has room for it. */
const threshold = (name: string, sign: string, value: Piece[] | undefined): boolean => name.length <= 9 && /^[<>≤≥≈=±×÷]$/.test(sign) && value !== undefined && /^\d/.test(textOf(value));

const VOWEL = /[aeiouyàâäéèêëîïôöùûüœæ]/i;
const CONSONANT = /[bcdfghjklmnpqrstvwxzçñ]/i;
/** Two letters no cut ever parts: « ch », « tr », « pl »… */
const PAIR = /^(?:[bcdfgkptv][rl]|[cpst]h|gn|qu)$/i;
/** Whether a syllable starts at letter `i`: a consonant (or such a pair), then a vowel. */
const syllableAt = (t: string, i: number): boolean =>
  CONSONANT.test(t[i]) && !PAIR.test(t.slice(i - 1, i + 1)) && (VOWEL.test(t[i + 1] ?? "") || (PAIR.test(t.slice(i, i + 2)) && VOWEL.test(t[i + 2] ?? "")));

/** Width of a piece at `size`, whatever its position on the line. */
function pieceWidth(type: Type, p: Piece, size: number, bold: boolean): number {
  if (p.k === "tok") return TOKW[TOK[p.t]] * size;
  const scale = (p.k === "sub" ? SUB : p.k === "sup" ? SUP : 1) * (p.lat ? RTL_LATIN : 1);
  return type.width(p.t, size * scale, bold || p.b);
}

/** The air between two pieces of a word. */
const between = (before: Piece | undefined, p: Piece, size: number): number => (before && (before.k === "sub" || before.k === "sup") && p.k === "n" && !/^[/)]/.test(p.t) ? INDEX_GAP * size : 0);

const wordWidth = (type: Type, word: Piece[], size: number, bold: boolean): number => word.reduce((sum, p, i) => sum + between(word[i - 1], p, size) + pieceWidth(type, p, size, bold), 0);

/** A word too long for its column: cut after its own hyphen (« Rénine- / angiotensine »), else between two syllables (« glomérulo- / néphrite »). */
function hyphenated(type: Type, word: Piece[], size: number, maxW: number, bold: boolean): Piece[][] {
  const [piece] = word;
  if (word.length !== 1 || piece.k !== "n" || piece.t.length < 9 || hasArabic(piece.t)) return [word];
  const t = piece.t;
  if (type.width(t, size, bold || piece.b) <= maxW) return [word];
  let own = 0;
  for (let i = 3; i <= t.length - 3; i++) if (/[-‑/]/.test(t[i - 1]) && type.width(t.slice(0, i), size, bold || piece.b) <= maxW) own = i;
  if (own) return [[{ ...piece, t: t.slice(0, own) }], ...hyphenated(type, [{ ...piece, t: t.slice(own) }], size, maxW, bold)];
  let cut = 0;
  for (let i = 4; i <= t.length - 4; i++) {
    if (!syllableAt(t, i) || !VOWEL.test(t.slice(0, i))) continue;
    if (type.width(`${t.slice(0, i)}-`, size, bold || piece.b) <= maxW) cut = i;
  }
  if (!cut) return [word];
  return [[{ ...piece, t: `${t.slice(0, cut)}-` }], ...hyphenated(type, [{ ...piece, t: t.slice(cut) }], size, maxW, bold)];
}

/** The runs of one line, placed one after the other. */
function placed(type: Type, words: Piece[][], size: number, bold: boolean): TextLine {
  const runs: Run[] = [];
  const space = type.width(" ", size, bold) || size * 0.22;
  let x = 0;
  let n = 0;
  const settle = (run: Run) => {
    run.w = pieceWidth(type, run, size, bold);
    x = run.x + run.w;
  };
  words.forEach((word, wi) => {
    word.forEach((p, pi) => {
      const last = runs[runs.length - 1];
      const sp = wi > 0 && pi === 0;
      n += p.t.length + (sp ? 1 : 0);
      if (last && last.k === "n" && p.k === "n" && last.b === p.b && last.m === p.m && last.lat === p.lat) {
        last.t += (sp ? " " : "") + p.t;
        settle(last);
        return;
      }
      const run: Run = { ...p, x: x + (sp ? space : between(last, p, size)), w: 0, sp };
      runs.push(run);
      settle(run);
    });
  });
  const last = runs[runs.length - 1];
  return { runs, w: last ? last.x + last.w : 0, n };
}

/** Lays `src` out within `maxW`: it wraps, it never shrinks. `size` is the Latin size; an Arabic text is set in its own. */
export function layText(type: Type, src: string, size: number, maxW = Infinity, o: LayOpts = {}): TextLay {
  const rtl = hasArabic(src);
  const s = rtl ? size * RTL_SIZE : size;
  const bold = Boolean(o.bold);
  const lh = s * (o.line ?? 1.26) * (rtl ? RTL_LINE : 1);
  const space = type.width(" ", s, bold) || s * 0.22;

  const lines: Piece[][][] = [];
  let line: Piece[][] = [];
  let used = 0;
  const flush = () => {
    if (line.length) lines.push(line);
    line = [];
    used = 0;
  };
  const words = parse(src, rtl);
  for (let i = 0; i < words.length; ) {
    // A group of words that stay together, unless they are wider than a line.
    let j = i + 1;
    let w = wordWidth(type, words[i], s, bold);
    while (j < words.length && (glued(textOf(words[j - 1]), textOf(words[j])) || threshold(textOf(words[j - 1]), textOf(words[j]), words[j + 1]))) {
      const more = w + space + wordWidth(type, words[j], s, bold);
      if (more > maxW) break;
      w = more;
      j += 1;
    }
    if (line.length && used + space + w > maxW) flush();
    if (w > maxW && j === i + 1) {
      const parts = hyphenated(type, words[i], s, maxW, bold);
      parts.forEach((part, k) => {
        if (k) flush();
        line.push(part);
        used = wordWidth(type, part, s, bold);
      });
    } else {
      used += (line.length ? space : 0) + w;
      for (let k = i; k < j; k++) line.push(words[k]);
    }
    i = j;
  }
  flush();
  const out = lines.map((ws) => placed(type, ws, s, bold));
  const asc = s * (rtl ? 1.02 : 0.82);
  const desc = s * (rtl ? 0.5 : 0.27);
  return {
    src,
    lines: out,
    w: Math.max(0, ...out.map((l) => l.w)),
    h: out.length ? asc + (out.length - 1) * lh + desc : 0,
    size: s,
    lh,
    asc,
    desc,
    rtl,
    bold,
    n: out.reduce((sum, l) => sum + l.n, 0),
  };
}

/** The same on several lines of like widths, for a text in the middle of its column: as narrow as it can be without one line more. */
export function layEvenly(type: Type, src: string, size: number, maxW: number, o: LayOpts = {}): TextLay {
  let lay = layText(type, src, size, maxW, o);
  const n = lay.lines.length;
  if (n < 2 || n > 5) return lay;
  let lo = Math.max(maxW * 0.4, widestWord(type, src, size, o.bold));
  let hi = maxW;
  for (let i = 0; i < 7 && hi - lo > 4; i++) {
    const mid = (lo + hi) / 2;
    const next = layText(type, src, size, mid, o);
    if (next.lines.length === n) {
      lay = next;
      hi = mid;
    } else lo = mid;
  }
  return lay;
}

/** The widest part of a text a line cannot cut (a word, a number and its unit): the least a column of a table can be. A compound may be cut at its hyphen (« sacubitril- / valsartan »). */
export function widestWord(type: Type, src: string, size: number, bold = false): number {
  const rtl = hasArabic(src);
  const s = rtl ? size * RTL_SIZE : size;
  const space = type.width(" ", s, bold) || s * 0.22;
  const parts = (word: Piece[]): number[] => {
    const [piece] = word;
    const cuts = word.length === 1 && piece.k === "n" && piece.t.length >= 9 ? piece.t.match(/[^-‑/]+[-‑/]*/g) ?? [] : [];
    if (cuts.length < 2 || cuts.some((cut) => cut.length < 3)) return [wordWidth(type, word, s, bold)];
    return cuts.map((cut) => type.width(cut, s, bold || piece.b));
  };
  const words = parse(src, rtl);
  let most = 0;
  let run = 0;
  words.forEach((word, i) => {
    const widths = parts(word);
    run = widths[0] + (i > 0 && glued(textOf(words[i - 1]), textOf(word)) ? run + space : 0);
    most = Math.max(most, run, ...widths);
    if (widths.length > 1) run = widths[widths.length - 1];
  });
  return most;
}

export const tokName = (ch: string): TokName => TOK[ch] ?? "arrow";
export const SUB_SHIFT = 0.24;
export const SUP_SHIFT = -0.42;
export const runScale = (run: Run): number => (run.k === "sub" ? SUB : run.k === "sup" ? SUP : 1) * (run.lat ? RTL_LATIN : 1);
