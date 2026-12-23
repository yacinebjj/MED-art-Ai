/**
 * Display formulas ($$…$$) as real mathematics: a small LaTeX reader for what
 * a medical answer writes (fractions, roots, indices, powers, Greek letters,
 * units), drawn with no library and no font to load
 * (components/assistant/calm/Formula.tsx). Anything it doesn't know gives
 * null, and the formula stays the readable text lib/assistant-markdown.ts
 * already makes.
 */
export interface MathNode {
  tag: "mrow" | "mi" | "mn" | "mo" | "mtext" | "mfrac" | "msqrt" | "mroot" | "msub" | "msup" | "msubsup" | "mspace";
  text?: string;
  children?: MathNode[];
  width?: string;
}

const SYMBOLS: Record<string, string> = {
  times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", ast: "∗",
  le: "≤", leq: "≤", leqslant: "≤", ge: "≥", geq: "≥", geqslant: "≥", lt: "<", gt: ">", ne: "≠", neq: "≠", approx: "≈", sim: "∼", simeq: "≃", equiv: "≡", propto: "∝",
  to: "→", rightarrow: "→", longrightarrow: "→", leftarrow: "←", leftrightarrow: "↔", rightleftharpoons: "⇌", Rightarrow: "⇒", uparrow: "↑", downarrow: "↓",
  sum: "∑", prod: "∏", int: "∫", infty: "∞", partial: "∂", degree: "°", circ: "°", prime: "′", ldots: "…", dots: "…", cdots: "⋯",
};
const LETTERS: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};
const FUNCTIONS = new Set(["log", "ln", "exp", "sin", "cos", "tan", "max", "min", "lim"]);
const TEXT_COMMANDS = new Set(["text", "textrm", "textbf", "textit", "mathrm", "mathbf", "mathit", "mathsf", "operatorname", "mbox"]);
const SPACES: Record<string, string> = { ",": "0.17em", ":": "0.22em", ";": "0.28em", " ": "0.28em", quad: "1em", qquad: "2em", "!": "0" };

class Unreadable extends Error {}

function row(children: MathNode[]): MathNode {
  return children.length === 1 ? children[0] : { tag: "mrow", children };
}

const OPENING: Record<string, string> = { ")": "(", "]": "[", "}": "{", "|": "|" };

/** « [K⁺]ᵢ », « (Cr/88,4)² »: what is raised or lowered is the whole bracket, not the sign that closes it. */
function withItsBracket(closing: MathNode, before: MathNode[]): MathNode {
  const opening = closing.tag === "mo" ? OPENING[closing.text ?? ""] : undefined;
  if (!opening) return closing;
  let inside = 0;
  for (let k = before.length - 1; k >= 0; k--) {
    if (before[k].tag !== "mo") continue;
    if (before[k].text === opening && inside-- === 0) return { tag: "mrow", children: [...before.splice(k), closing] };
    if (before[k].text === closing.text) inside++;
  }
  return closing;
}

function read(source: string): MathNode[] {
  let i = 0;
  const end = source.length;

  function command(): string {
    // source[i] is the backslash.
    i++;
    const word = /^[a-zA-Z]+/.exec(source.slice(i))?.[0];
    if (word) {
      i += word.length;
      return word;
    }
    return source[i++] ?? "";
  }

  function skipSpaces() {
    while (i < end && /\s/.test(source[i])) i++;
  }

  function rawGroup(): string {
    skipSpaces();
    if (source[i] !== "{") throw new Unreadable();
    let depth = 0;
    const from = i + 1;
    for (; i < end; i++) {
      if (source[i] === "{") depth++;
      else if (source[i] === "}" && --depth === 0) {
        i++;
        return source.slice(from, i - 1);
      }
    }
    throw new Unreadable();
  }

  function argument(): MathNode {
    skipSpaces();
    if (source[i] === "{") {
      i++;
      const inner = expression("}");
      i++;
      return row(inner);
    }
    const one = atom();
    if (!one) throw new Unreadable();
    return one;
  }

  function atom(): MathNode | null {
    skipSpaces();
    if (i >= end) return null;
    const char = source[i];
    if (char === "{") {
      i++;
      const inner = expression("}");
      i++;
      return row(inner);
    }
    if (char === "\\") {
      const name = command();
      if (name === "frac" || name === "dfrac" || name === "tfrac") return { tag: "mfrac", children: [argument(), argument()] };
      if (name === "sqrt") {
        skipSpaces();
        if (source[i] === "[") {
          const close = source.indexOf("]", i);
          if (close < 0) throw new Unreadable();
          const index = row(read(source.slice(i + 1, close)));
          i = close + 1;
          return { tag: "mroot", children: [argument(), index] };
        }
        return { tag: "msqrt", children: [argument()] };
      }
      if (TEXT_COMMANDS.has(name)) return { tag: "mtext", text: rawGroup().replace(/\\([%$&_#])/g, "$1").replace(/^ | $/g, "\u00a0") };
      if (name === "left" || name === "right" || /^(big|Big|bigg|Bigg)[lr]?$/.test(name)) {
        skipSpaces();
        const sign = source[i] === "\\" ? command() : source[i++];
        if (sign === ".") return { tag: "mrow", children: [] };
        return { tag: "mo", text: sign === "{" || sign === "lbrace" ? "{" : sign === "}" || sign === "rbrace" ? "}" : sign };
      }
      if (name in SPACES) return { tag: "mspace", width: SPACES[name] };
      if (name in SYMBOLS) return { tag: "mo", text: SYMBOLS[name] };
      if (name in LETTERS) return { tag: "mi", text: LETTERS[name] };
      if (FUNCTIONS.has(name)) return { tag: "mi", text: name };
      if (name === "%" || name === "$" || name === "&" || name === "#") return { tag: "mo", text: name };
      if (name === "{" || name === "}") return { tag: "mo", text: name };
      if (name === "\\" || name === "displaystyle" || name === "textstyle" || name === "limits") return { tag: "mrow", children: [] };
      throw new Unreadable();
    }
    const number = /^\d+(?:[.,]\d+)*/.exec(source.slice(i))?.[0];
    if (number) {
      i += number.length;
      return { tag: "mn", text: number };
    }
    // Several letters in a row are one name (QT, RR, FC): set upright, as a clinician writes them.
    const word = /^[A-Za-z\u00c0-\u024f]+/.exec(source.slice(i))?.[0];
    if (word) {
      i += word.length;
      return { tag: "mi", text: word };
    }
    if (/[+\-=<>()[\]|/*,.;:!%°≤≥≈±×÷·√→]/.test(char)) {
      i++;
      return { tag: "mo", text: char === "-" ? "−" : char === "*" ? "×" : char };
    }
    throw new Unreadable();
  }

  function expression(stop: "}" | null): MathNode[] {
    const nodes: MathNode[] = [];
    while (true) {
      skipSpaces();
      if (i >= end) {
        if (stop) throw new Unreadable();
        return nodes;
      }
      if (stop && source[i] === stop) return nodes;
      if (source[i] === "}") throw new Unreadable();
      let base = atom();
      if (!base) return nodes;
      let below: MathNode | null = null;
      let above: MathNode | null = null;
      for (;;) {
        skipSpaces();
        if (source[i] === "_" && !below) {
          i++;
          below = argument();
        } else if (source[i] === "^" && !above) {
          i++;
          above = argument();
        } else break;
      }
      if (below || above) base = withItsBracket(base, nodes);
      if (below && above) nodes.push({ tag: "msubsup", children: [base, below, above] });
      else if (below) nodes.push({ tag: "msub", children: [base, below] });
      else if (above) nodes.push({ tag: "msup", children: [base, above] });
      else if (base.tag !== "mrow" || base.children?.length) nodes.push(base);
    }
  }

  return expression(null);
}

export function readFormula(latex: string): MathNode | null {
  try {
    const nodes = read(latex.trim());
    return nodes.length > 0 ? { tag: "mrow", children: nodes } : null;
  } catch {
    return null;
  }
}

export const LATEX_FENCE = "medart-latex";

/**
 * Display formulas set apart before the reply is cleaned: each one that can be
 * drawn becomes a ```medart-latex block, the others keep today's readable text.
 * While the reply is arriving, a formula that isn't closed yet is held back.
 */
export function setFormulasApart(markdown: string, streaming: boolean): string {
  if (!/\$\$|\\\[/.test(markdown)) return markdown;
  const parts = markdown.split(/(^ {0,3}(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}(?:`{3,}|~{3,})[ \t]*$|$(?![\s\S])))/m);
  const text = parts
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (whole, dollars?: string, brackets?: string) => {
            const latex = (dollars ?? brackets ?? "").trim();
            return latex && !/[\u0600-\u06ff]/.test(latex) && readFormula(latex) ? `\n\n\`\`\`${LATEX_FENCE}\n${latex.replace(/\s*\n\s*/g, " ")}\n\`\`\`\n\n` : whole;
          })
    )
    .join("");
  if (!streaming) return text;
  const open = Math.max((text.match(/\$\$/g)?.length ?? 0) % 2 === 1 ? text.lastIndexOf("$$") : -1, text.lastIndexOf("\\[") > text.lastIndexOf("\\]") ? text.lastIndexOf("\\[") : -1);
  return open >= 0 ? text.slice(0, open) : text;
}

/** The formulas a student can try with their own values, right under them. */
export function calculatorFor(latex: string): "bazett" | null {
  return /QT/.test(latex) && /\\sqrt/.test(latex) && /RR|60/.test(latex) ? "bazett" : null;
}
