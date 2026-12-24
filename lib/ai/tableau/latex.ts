/**
 * Mode Tableau — a formula written in LaTeX, as the board writes it: fractions on one line, Greek letters and
 * operators as characters, `_{…}` / `^{…}` kept (the board's own markup). The prompts ask for no LaTeX at all;
 * this catches what slips through, before the board writes it or the voice reads it.
 *
 * Client-safe: no lookbehind, no Unicode property escape (scripts/check-browser-compat.mjs).
 */

const SYMBOLS: Record<string, string> = {
  times: "×", cdot: "·", div: "÷", pm: "±", mp: "±", leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈", simeq: "≈", sim: "≈", equiv: "=", propto: "∝",
  to: "→", rightarrow: "→", longrightarrow: "→", Rightarrow: "→", implies: "→", leftarrow: "←", gets: "←", Leftarrow: "←", leftrightarrow: "⇌", rightleftharpoons: "⇌", Leftrightarrow: "⇌", iff: "⇌",
  uparrow: "↑", downarrow: "↓", nearrow: "↑", searrow: "↓", infty: "∞", partial: "∂", nabla: "∇", sum: "Σ", int: "∫", circ: "°", degree: "°", bullet: "•", ldots: "…", dots: "…", cdots: "…", prime: "′",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "µ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ",
  sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  log: "log", ln: "ln", exp: "exp", min: "min", max: "max", quad: " ", qquad: " ", left: "", right: "", displaystyle: "", textstyle: "", limits: "", nolimits: "", mathrm: "", rm: "", bf: "", it: "",
};

/** The control characters JSON makes of a LaTeX command whose backslash was not escaped (« \times » → a tab and « imes »). */
const ESCAPED: readonly (readonly [RegExp, string])[] = [
  [/\f(?=rac|orall)/g, "\\f"],
  [/\t(?=imes|ext|o\b|heta|au\b)/g, "\\t"],
  [/\r(?=ightarrow|ightleftharpoons|ho\b|ight\b)/g, "\\r"],
  [/[\b](?=eta|ullet|ar\b)/g, "\\b"],
  [/\n(?=eq\b|earrow|abla|u\b)/g, "\\n"],
];

/** The end of the group opened at `open` (a « { »), or -1. */
function closing(src: string, open: number): number {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

/** A numerator or a denominator, in brackets when it is more than one term. */
function term(src: string): string {
  const text = src.trim();
  return /[+–−×·/\s]|[^\d\s]-/.test(text) && !/^\(.*\)$/.test(text) ? `(${text})` : text;
}

/** `\name{first}{second}` → what `write` makes of its groups; anything else is left as it is. */
function groups(src: string, name: string, count: 1 | 2, write: (first: string, second: string) => string): string {
  let out = src;
  for (let from = 0, guard = 0; guard < 40; guard++) {
    const at = out.indexOf(`\\${name}`, from);
    if (at < 0) break;
    let open = at + name.length + 1;
    // « \sqrt[3]{x} »: the root's degree is dropped.
    if (out[open] === "[") open = out.indexOf("]", open) + 1;
    while (out[open] === " ") open++;
    const end = out[open] === "{" ? closing(out, open) : -1;
    if (end < 0) {
      from = at + 1;
      continue;
    }
    const first = out.slice(open + 1, end);
    let last = end;
    let second = "";
    if (count === 2) {
      let next = end + 1;
      while (out[next] === " ") next++;
      const stop = out[next] === "{" ? closing(out, next) : -1;
      if (stop < 0) {
        from = at + 1;
        continue;
      }
      second = out.slice(next + 1, stop);
      last = stop;
    }
    out = out.slice(0, at) + write(first, second) + out.slice(last + 1);
    from = at;
  }
  return out;
}

/** « 10^3 », « Ca^2+ », « x_1 »: a bare script gets the braces the board's markup needs. */
function braceScripts(src: string): string {
  return src.replace(/([A-Za-z0-9)\]µ°])\^(\d?[+–-](?!\d)|[+–-]?\d{1,3})(?![\d{])/g, "$1^{$2}").replace(/([A-Za-z)])_(\d{1,2})(?![\dA-Za-z{])/g, "$1_{$2}");
}

/** `raw` without LaTeX. A text that holds no formula comes back unchanged. */
export function plainFormula(raw: string): string {
  let text = raw;
  for (const [pattern, command] of ESCAPED) text = text.replace(pattern, command);
  if (!/[\\$]/.test(text)) return braceScripts(text);
  text = text.replace(/\\\(|\\\)|\\\[|\\\]|\$\$/g, " ");
  // « $x$ »: a pair of dollars around a formula, never a price.
  text = text.replace(/\$([^$\n]{1,160}?)\$/g, "$1");
  for (const name of ["dfrac", "tfrac", "cfrac", "frac"]) text = groups(text, name, 2, (top, bottom) => `${term(top)}/${term(bottom)}`);
  text = groups(text, "sqrt", 1, (inside) => `√${term(inside)}`);
  text = groups(text, "ce", 1, (inside) => inside.replace(/->/g, "→").replace(/([A-Za-z)])(\d+)/g, "$1_{$2}").replace(/\^(\d*[+-])/g, "^{$1}"));
  for (const name of ["text", "textbf", "textit", "textrm", "mathrm", "mathbf", "mathit", "mathsf", "operatorname", "overline", "underline", "bar", "vec", "hat", "boxed"]) text = groups(text, name, 1, (inside) => inside);
  text = text
    .replace(/\\([A-Za-z]+)/g, (command: string, name: string) => (Object.prototype.hasOwnProperty.call(SYMBOLS, name) ? SYMBOLS[name] : command.slice(1)))
    .replace(/\\[,;:! ]/g, " ")
    .replace(/\\([%$#&_{}])/g, "$1")
    .replace(/\\\\/g, " ")
    .replace(/\\/g, "");
  // « x_1 », « 10^3 »: one character does not need braces in LaTeX; the board's markup does.
  return braceScripts(text).replace(/([_^])([A-Za-z0-9+–-])(?![A-Za-z0-9{])/g, "$1{$2}").replace(/[ \t]{2,}/g, " ");
}
