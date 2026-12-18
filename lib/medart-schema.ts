/**
 * MedArt schemas (product order 2026-12-18: "crystal-clear, accurate,
 * professional visuals"). The Copilot no longer draws: it gives a schema's
 * STRUCTURE — its elements, their kind, the real relations between them — as
 * one small JSON object in a ```medart-schema block (lib/ai/copilot-brain.ts
 * COPILOT_SVG_DIRECTIVE), and this engine draws it.
 *
 * Why: a language model is reliable at the knowledge and poor at geometry.
 * Freehand SVG gave blobby organs, labels overlapping or cut, arrows missing
 * their target, a different look in every reply. Here the model never places
 * a coordinate: the layout is computed (layered graph with crossing
 * reduction, cycle ring, timeline, outline tree on narrow screens), laid out
 * for the very width it is shown at — so its words read at their real size
 * on a phone too — in one palette, light or dark, with the notation medical
 * students know: → stimulates, ⊣ inhibits, dashed lane for feedback.
 *
 * Pure (no DOM): text widths come from the `measure` the caller passes
 * (components/assistant/SchemaFigure.tsx measures with a canvas, in the very
 * font the drawing uses). Every label is escaped; colours come from the
 * palette, never from the model.
 */

export type SchemaType = "flow" | "cycle" | "timeline";
export type SchemaKind = "trigger" | "structure" | "mediator" | "process" | "effect" | "drug" | "test" | "decision" | "key";
export type SchemaEffect = "+" | "-" | "";
export type SchemaTheme = "light" | "dark";
export type Measure = (text: string, size: number, weight: number) => number;

export interface SchemaNode {
  id: string;
  label: string;
  detail: string;
  kind: SchemaKind;
  /** Timeline only: "0–6 h", "J3", "Stade II"… */
  time: string;
  /** Several sources or leaves merged into one box (mergeSiblings): its label is their list. */
  list?: boolean;
}

export interface SchemaLink {
  from: string;
  to: string;
  effect: SchemaEffect;
  label: string;
  /** Drawn as a lane on the side (a feedback loop), whatever its direction. */
  feedback: boolean;
}

export interface SchemaSpec {
  type: SchemaType;
  title: string;
  subtitle: string;
  /** Cycle only: the word in the ring's centre. */
  center: string;
  note: string;
  lang: "fr" | "en";
  nodes: SchemaNode[];
  links: SchemaLink[];
}

export interface SchemaDrawing {
  svg: string;
  width: number;
  height: number;
}

/** The font the drawing is set in — and measured in (the canvas resolves it exactly as the image does). */
export const SCHEMA_FONT = `system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", "Noto Sans Arabic", sans-serif`;

// --- Blocks --------------------------------------------------------------------

const SCHEMA_ALIASES = new Set(["medart_schema", "medartschema", "schema", "schéma", "medart", "diagram"]);
const JSON_SCHEMA_START = /^\s*\{\s*"type"\s*:\s*"(?:flow|cycle|timeline|ecg|ekg|graph|curve)"/;

/**
 * Whether a code block is a MedArt schema: tagged medart-schema (the format
 * asked for), tagged like one with a JSON object inside, or untagged / json
 * holding a schema object. Anything else stays code.
 */
export function isSchemaCodeBlock(language: string, code: string): boolean {
  const tag = language.trim().toLowerCase();
  if (tag === "medart-schema") return true;
  if (SCHEMA_ALIASES.has(tag)) return /^\s*\{/.test(code);
  return (tag === "json" || tag === "") && JSON_SCHEMA_START.test(code);
}

// --- Parsing (lenient: a schema is drawn whenever its content can be read) ------

const KINDS: SchemaKind[] = ["trigger", "structure", "mediator", "process", "effect", "drug", "test", "decision", "key"];
const KIND_WORDS: [SchemaKind, RegExp][] = [
  ["key", /^(?:central|main|core|cl[eé]|centr|diagnos|maladie|disease|syndrom|pathologie)/],
  ["decision", /^(?:d[eé]cision|question|choi|si |if )/],
  ["trigger", /^(?:d[eé]clench|cause|[eé]tiolog|facteur|factor|risk|risque|stimul|origin|agent)/],
  ["structure", /^(?:organ|cell|tissu|r[eé]cept|anatom|gland|vaisseau|vessel|nerf|nerve|os\b|bone|muscle)/],
  ["mediator", /^(?:m[eé]diat|hormon|enzym|mol[eé]cul|substan|ion|neuro|cytokin|g[eè]ne|prot[eé]in|messag|signal|anticorps|antibod)/],
  ["effect", /^(?:effe|cons[eé]qu|sympt|sign|l[eé]sion|complic|outcome|r[eé]sult|issue|manifest|clinique|clinical)/],
  ["drug", /^(?:m[eé]dic|treat|trait|th[eé]rap|therap|pharma|chirurg|surg|geste|antibio|vaccin)/],
  ["test", /^(?:exam|bilan|lab|dosage|imag|biolog|crit[eè]r|score|analys|ecg|radio)/],
];

function kindOf(value: unknown): SchemaKind {
  const word = typeof value === "string" ? value.trim().toLowerCase() : "";
  if ((KINDS as string[]).includes(word)) return word as SchemaKind;
  for (const [kind, pattern] of KIND_WORDS) if (pattern.test(word)) return kind;
  return "process";
}

function effectOf(value: unknown): SchemaEffect {
  if (typeof value === "number") return value > 0 ? "+" : value < 0 ? "-" : "";
  const word = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (/^(?:\+|plus|pos|stim|activ|augment|increas|↑|up\b|enhanc|promot|induc|favoris)/.test(word)) return "+";
  if (/^(?:-|−|–|minus|n[eé]g|inhib|diminu|decreas|↓|down\b|block|bloqu|r[eé]du|antagon|suppress|freine)/.test(word)) return "-";
  return "";
}

/** Lone halves of a surrogate pair (a character cut in two) dropped: a drawing goes through encodeURIComponent, which throws on one. */
function wellFormed(text: string): string {
  return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (unit) => (unit.length === 2 ? unit : ""));
}

/** A model's text, made a short plain label: no Markdown marks, one line, cut at a word. */
export function clean(value: unknown, max: number): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  // French spacing kept with its word (« ST ? », « < 80 fL », « 0–6 h », « glycogenèse ↑ », « ↑ PA »): a line never starts with "?", a unit or a lone arrow.
  const text = wellFormed(
    String(value)
      .replace(/\*\*|__|`/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/ ([?!:;»%])/g, "\u00A0$1")
      .replace(/« /g, "«\u00A0")
      .replace(/([<>≤≥=]) (?=\d)/g, "$1\u00A0")
      .replace(/(\d) (?=[a-zA-Zµ°%]{1,4}(?:[\s/.,;)]|$))/g, "$1\u00A0")
      .replace(/([^\s,;:(«]) ([↑↓])(?=$|[\s,;.)])/g, "$1\u00A0$2")
      .replace(/(^| )([↑↓]) (?=\S)/g, "$1$2\u00A0")
  );
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return wellFormed(`${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`);
}

function arrayOf(value: unknown): unknown[] | null {
  return Array.isArray(value) && value.length ? value : null;
}

/** The block's JSON object (from its first "{" to its last "}"), read leniently: never a throw. */
export function looseJson(source: string): unknown {
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  const text = source.slice(start, end + 1);
  try {
    return JSON.parse(text);
  } catch {
    // The usual slips (smart quotes, a // comment, a line break inside a string, a trailing or missing comma) — read once more.
  }
  try {
    return JSON.parse(
      text
        .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
        .replace(/(^|\s)\/\/[^\n]*/gm, "$1")
        .replace(/[\r\n\t]+/g, " ")
        .replace(/,\s*([}\]])/g, "$1")
        .replace(/\}\s*\{/g, "},{")
    );
  } catch {
    return null;
  }
}

/** The schema a block holds, normalized and bounded — or null when it holds none that can be drawn. */
export function parseSchema(source: string): SchemaSpec | null {
  const value = looseJson(source);
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  let record = value as Record<string, unknown>;
  if (!record.type && record.schema && typeof record.schema === "object" && !Array.isArray(record.schema)) record = record.schema as Record<string, unknown>;

  const typeWord = String(record.type ?? "").toLowerCase();
  let type: SchemaType = /cycl|loop|boucle/.test(typeWord) ? "cycle" : /timeline|chrono/.test(typeWord) ? "timeline" : "flow";
  const limit = type === "flow" ? 16 : type === "cycle" ? 8 : 10;
  const nodes: SchemaNode[] = [];
  const seen = new Set<string>();
  for (const raw of arrayOf(record.nodes) ?? arrayOf(record.steps) ?? arrayOf(record.items) ?? arrayOf(record.etapes) ?? arrayOf(record["étapes"]) ?? []) {
    if (nodes.length >= limit) break;
    const item: Record<string, unknown> | null =
      typeof raw === "string" || typeof raw === "number" ? { label: raw } : raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
    if (!item) continue;
    const label = clean(item.label ?? item.text ?? item.name ?? item.title, 64);
    if (!label) continue;
    let id = clean(item.id, 40) || `n${nodes.length + 1}`;
    while (seen.has(id)) id = `${id}'`;
    seen.add(id);
    nodes.push({
      id,
      label,
      detail: clean(item.detail ?? item.sub ?? item.subtitle ?? item.description ?? item.desc, 90),
      kind: kindOf(item.kind ?? item.category ?? item.type),
      time: clean(item.time ?? item.when ?? item.date ?? item.t, 22),
    });
  }
  if (type === "cycle" && nodes.length < 3) type = "flow";
  if (nodes.length < 2) return null;

  const links: SchemaLink[] = [];
  if (type === "flow") {
    const ids = new Set(nodes.map((node) => node.id));
    const pairs = new Set<string>();
    for (const raw of arrayOf(record.links) ?? arrayOf(record.edges) ?? arrayOf(record.arrows) ?? arrayOf(record.liens) ?? []) {
      if (links.length >= 24) break;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const item = raw as Record<string, unknown>;
      const from = clean(item.from ?? item.source, 40);
      const to = clean(item.to ?? item.target, 40);
      if (!ids.has(from) || !ids.has(to) || from === to || pairs.has(`${from}>${to}`)) continue;
      pairs.add(`${from}>${to}`);
      links.push({
        from,
        to,
        effect: effectOf(item.effect ?? item.sign),
        label: clean(item.label ?? item.text, 34),
        feedback: item.feedback === true || /feedback|r[eé]tro|loop/i.test(String(item.kind ?? item.type ?? "")),
      });
    }
    if (!links.length) for (let i = 1; i < nodes.length; i += 1) links.push({ from: nodes[i - 1].id, to: nodes[i].id, effect: "", label: "", feedback: false });
  }
  return {
    type,
    title: clean(record.title, 110) || nodes[0].label,
    subtitle: clean(record.subtitle, 140),
    center: clean(record.center, 40),
    note: clean(record.note, 220),
    lang: /^en/i.test(String(record.lang ?? "")) ? "en" : "fr",
    nodes,
    links,
  };
}

// --- Words ------------------------------------------------------------------------

const WORDS = {
  fr: {
    plus: "stimule / augmente",
    minus: "inhibe / diminue",
    lane: "rétrocontrôle",
    yes: "oui",
    kinds: { trigger: "Cause", structure: "Structure", mediator: "Médiateur", process: "Étape", effect: "Conséquence", drug: "Traitement", test: "Examen", decision: "Décision", key: "Notion clé" },
    eyebrow: { flow: "Mécanisme", regulation: "Régulation", algorithm: "Algorithme", classification: "Classification", cycle: "Cycle", timeline: "Chronologie" },
  },
  en: {
    plus: "stimulates / increases",
    minus: "inhibits / decreases",
    lane: "feedback",
    yes: "yes",
    kinds: { trigger: "Cause", structure: "Structure", mediator: "Mediator", process: "Step", effect: "Effect", drug: "Treatment", test: "Test", decision: "Decision", key: "Key concept" },
    eyebrow: { flow: "Mechanism", regulation: "Regulation", algorithm: "Algorithm", classification: "Classification", cycle: "Cycle", timeline: "Timeline" },
  },
} as const;

/** What the schema is, in a word (the figure's eyebrow): mechanism, regulation, algorithm, classification, cycle or timeline. */
export function schemaEyebrow(spec: SchemaSpec): string {
  const words = WORDS[spec.lang].eyebrow;
  if (spec.type !== "flow") return words[spec.type];
  if (spec.nodes.some((node) => node.kind === "decision")) return words.algorithm;
  if (spec.links.some((link) => link.feedback) || hasCycle(spec)) return words.regulation;
  // A tree that branches, with neither stimulation nor inhibition: from the general to its kinds.
  const parents = new Map<string, number>();
  const children = new Map<string, number>();
  for (const link of spec.links) {
    parents.set(link.to, (parents.get(link.to) ?? 0) + 1);
    children.set(link.from, (children.get(link.from) ?? 0) + 1);
  }
  const tree =
    spec.links.every((link) => !link.effect) &&
    Array.from(parents.values()).every((count) => count === 1) &&
    Array.from(children.values()).some((count) => count >= 2);
  return tree ? words.classification : words.flow;
}

function hasCycle(spec: SchemaSpec): boolean {
  const next = new Map<string, string[]>();
  for (const link of spec.links) next.set(link.from, [...(next.get(link.from) ?? []), link.to]);
  const state = new Map<string, number>();
  const visit = (id: string): boolean => {
    state.set(id, 1);
    for (const to of next.get(id) ?? []) {
      if (state.get(to) === 1 || (!state.has(to) && visit(to))) return true;
    }
    state.set(id, 2);
    return false;
  };
  return spec.nodes.some((node) => !state.has(node.id) && visit(node.id));
}

/** The schema in words, for the image's alt text (screen readers): its steps and relations. */
export function schemaAlt(spec: SchemaSpec): string {
  const byId = new Map(spec.nodes.map((node) => [node.id, node.label]));
  const verb = spec.lang === "en" ? { "+": "stimulates", "-": "inhibits", "": "→" } : { "+": "stimule", "-": "inhibe", "": "→" };
  const parts =
    spec.type === "flow"
      ? spec.links.map((link) => `${byId.get(link.from)} ${verb[link.effect]} ${byId.get(link.to)}${link.label ? ` (${link.label})` : ""}`)
      : spec.nodes.map((node) => (node.time ? `${node.time} : ${node.label}` : node.label));
  const text = `${spec.title}. ${parts.join(spec.type === "cycle" ? " → " : " ; ")}`;
  return text.length > 700 ? `${text.slice(0, 699)}…` : text;
}

// --- Palette ------------------------------------------------------------------------

interface Tone {
  fill: string;
  fillOpacity: number;
  stroke: string;
  strokeOpacity: number;
  accent: string;
}

interface Palette {
  bg: string;
  dot: string;
  dotOpacity: number;
  ink: string;
  muted: string;
  faint: string;
  plus: string;
  minus: string;
  neutral: string;
  flow: string;
  ring: string;
  shadow: string;
  shadowOpacity: number;
  key: [string, string];
  tones: Record<Exclude<SchemaKind, "key">, Tone>;
}

const LIGHT: Palette = {
  bg: "#ffffff",
  dot: "#0f172a",
  dotOpacity: 0.07,
  ink: "#0f172a",
  muted: "#475569",
  faint: "#94a3b8",
  plus: "#059669",
  minus: "#e11d48",
  neutral: "#64748b",
  flow: "#2563eb",
  ring: "#cbd5e1",
  shadow: "#0f172a",
  shadowOpacity: 0.09,
  key: ["#2563eb", "#0891b2"],
  tones: {
    trigger: { fill: "#fffbeb", fillOpacity: 1, stroke: "#f59e0b", strokeOpacity: 0.5, accent: "#d97706" },
    structure: { fill: "#f5f3ff", fillOpacity: 1, stroke: "#8b5cf6", strokeOpacity: 0.42, accent: "#7c3aed" },
    mediator: { fill: "#f0fdfa", fillOpacity: 1, stroke: "#14b8a6", strokeOpacity: 0.5, accent: "#0d9488" },
    process: { fill: "#eff6ff", fillOpacity: 1, stroke: "#3b82f6", strokeOpacity: 0.42, accent: "#2563eb" },
    effect: { fill: "#fff1f2", fillOpacity: 1, stroke: "#f43f5e", strokeOpacity: 0.42, accent: "#e11d48" },
    drug: { fill: "#ecfdf5", fillOpacity: 1, stroke: "#10b981", strokeOpacity: 0.5, accent: "#059669" },
    test: { fill: "#eef2ff", fillOpacity: 1, stroke: "#6366f1", strokeOpacity: 0.42, accent: "#4f46e5" },
    decision: { fill: "#fff7ed", fillOpacity: 1, stroke: "#f97316", strokeOpacity: 0.5, accent: "#ea580c" },
  },
};

const DARK: Palette = {
  bg: "#14171c",
  dot: "#ffffff",
  dotOpacity: 0.06,
  ink: "#f1f5f9",
  muted: "#a3acbb",
  faint: "#64748b",
  plus: "#34d399",
  minus: "#fb7185",
  neutral: "#94a3b8",
  flow: "#60a5fa",
  ring: "#334155",
  shadow: "#000000",
  shadowOpacity: 0.55,
  key: ["#2563eb", "#0e7490"],
  tones: {
    trigger: { fill: "#f59e0b", fillOpacity: 0.13, stroke: "#fbbf24", strokeOpacity: 0.42, accent: "#d97706" },
    structure: { fill: "#8b5cf6", fillOpacity: 0.15, stroke: "#a78bfa", strokeOpacity: 0.42, accent: "#7c3aed" },
    mediator: { fill: "#14b8a6", fillOpacity: 0.13, stroke: "#2dd4bf", strokeOpacity: 0.42, accent: "#0d9488" },
    process: { fill: "#3b82f6", fillOpacity: 0.15, stroke: "#60a5fa", strokeOpacity: 0.42, accent: "#2563eb" },
    effect: { fill: "#f43f5e", fillOpacity: 0.14, stroke: "#fb7185", strokeOpacity: 0.42, accent: "#e11d48" },
    drug: { fill: "#10b981", fillOpacity: 0.13, stroke: "#34d399", strokeOpacity: 0.42, accent: "#059669" },
    test: { fill: "#6366f1", fillOpacity: 0.16, stroke: "#818cf8", strokeOpacity: 0.45, accent: "#4f46e5" },
    decision: { fill: "#f97316", fillOpacity: 0.14, stroke: "#fb923c", strokeOpacity: 0.45, accent: "#ea580c" },
  },
};

/** Each kind's sign, white on its colour disc (12 × 12 units). */
const GLYPHS: Record<SchemaKind, string> = {
  trigger: '<path d="M7 .8 2.2 7h3.5L5 11.2 9.8 5H6.3z" fill="#fff"/>',
  structure: '<circle cx="6" cy="6" r="4.3" fill="none" stroke="#fff" stroke-width="1.6"/><circle cx="6.7" cy="5.3" r="1.5" fill="#fff"/>',
  mediator: '<path d="M6 1.3 10.1 3.7v4.6L6 10.7 1.9 8.3V3.7z" fill="none" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/><circle cx="6" cy="6" r="1.3" fill="#fff"/>',
  process: '<path d="M3.6 2.2 9.6 6l-6 3.8z" fill="#fff"/>',
  effect: '<path d="M.9 6.4h2.4l1.5-3.6 2.3 6.2 1.4-2.6h2.6" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  drug: '<g transform="rotate(-45 6 6)"><rect x="1.2" y="3.7" width="9.6" height="4.6" rx="2.3" fill="none" stroke="#fff" stroke-width="1.5"/><path d="M6 3.7H3.5a2.3 2.3 0 0 0 0 4.6H6z" fill="#fff"/></g>',
  test: '<path d="M4.3 1.3h3.4M5 1.3v3.5L2.3 9.5a1 1 0 0 0 .9 1.5h5.6a1 1 0 0 0 .9-1.5L7 4.8V1.3" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  decision: '<path d="M4.1 4.4a1.95 1.95 0 1 1 2.7 1.8c-.55.25-.8.6-.8 1.15v.45" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><circle cx="6" cy="9.7" r=".95" fill="#fff"/>',
  key: '<path d="M6 .9 7.5 4.2l3.6.4-2.7 2.4.8 3.6L6 8.8l-3.2 1.8.8-3.6L.9 4.6l3.6-.4z" fill="#fff"/>',
};

// --- Text -----------------------------------------------------------------------------

const LABEL = { size: 14.5, weight: 600, line: 19 };
const DETAIL = { size: 12.5, weight: 400, line: 16.5 };
const SMALL = { size: 11.5, weight: 600 };
const EYEBROW = { size: 10.5, weight: 700, line: 15 };
const CHIP = 22;
const PAD_X = 13;
const PAD_Y = 10;
/** Measured widths are padded a little: a renderer's kerning never pushes a line past its box. */
const SLACK = 1.03;

/** A rough width where no canvas is at hand (a test, a server). */
export function estimateWidth(text: string, size: number, weight: number): number {
  let units = 0;
  for (const char of text) units += /[ilI.,:;'|!()[\]]/.test(char) ? 0.3 : /[mwMW@%]/.test(char) ? 0.86 : /[A-Z0-9#&]/.test(char) ? 0.66 : char === " " ? 0.28 : 0.55;
  return units * size * (weight >= 600 ? 1.06 : 1);
}

function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function r1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** `text` broken into lines of at most `max` units (a word too long for a line is cut), at most `maxLines` (the last one ellipsed). */
const VOWEL = /[aeiouyàâäéèêëîïôöùûüÿœæ]/i;
const CONSONANT = /[bcdfghjklmnpqrstvwxzç]/i;

/**
 * `text` broken into lines of at most `max` units, at most `maxLines` (the
 * last one ellipsed). A word up to 12 % too long keeps its line (its box
 * widens that much); a longer one is cut where a syllable ends — after a
 * vowel, before a consonant, 3 letters at least on each side — with a hyphen.
 */
export function wrap(text: string, size: number, weight: number, max: number, measure: Measure, maxLines: number): string[] {
  const fits = (value: string, room = max) => measure(value, size, weight) * SLACK <= room;
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ").filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (fits(candidate)) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    if (fits(word, max * 1.12)) {
      line = word;
      continue;
    }
    const chars = Array.from(word);
    while (chars.length) {
      let head = 1;
      while (head < chars.length && fits(`${chars.slice(0, head + 1).join("")}-`)) head += 1;
      if (head >= chars.length) break;
      let cut = Math.max(1, Math.min(head, chars.length - 2));
      for (let k = head; k >= 3; k -= 1) {
        if (chars.length - k >= 3 && VOWEL.test(chars[k - 1]) && CONSONANT.test(chars[k])) {
          cut = k;
          break;
        }
      }
      lines.push(`${chars.slice(0, cut).join("")}-`);
      chars.splice(0, cut);
    }
    line = chars.join("");
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  const last = Array.from(kept[maxLines - 1].replace(/-$/, ""));
  while (last.length > 1 && !fits(`${last.join("")}…`)) last.pop();
  kept[maxLines - 1] = `${last.join("").replace(/[\s,;:.-]+$/, "")}…`;
  return kept;
}

function fitLine(text: string, size: number, weight: number, max: number, measure: Measure): string {
  return wrap(text, size, weight, max, measure, 1)[0] ?? "";
}

function textWidth(lines: string[], size: number, weight: number, measure: Measure): number {
  return lines.reduce((widest, line) => Math.max(widest, measure(line, size, weight) * SLACK), 0);
}

// --- Nodes ----------------------------------------------------------------------------

interface Box {
  node: SchemaNode;
  lines: string[];
  details: string[];
  eyebrow: string;
  eyebrowColor: string;
  chip: boolean;
  badge: string;
  w: number;
  h: number;
  x: number;
  y: number;
}

function sizeBox(node: SchemaNode, maxW: number, measure: Measure, options: { chip: boolean; badge?: string; eyebrow?: string; eyebrowColor?: string }): Box {
  const inset = options.chip ? PAD_X + CHIP + 9 : PAD_X;
  const room = Math.max(48, maxW - inset - PAD_X);
  const lines = wrap(node.label, LABEL.size, LABEL.weight, room, measure, node.list ? 8 : 4);
  const details = node.detail ? wrap(node.detail, DETAIL.size, DETAIL.weight, room, measure, 3) : [];
  const eyebrow = options.eyebrow ? fitLine(options.eyebrow, EYEBROW.size, EYEBROW.weight, room, measure) : "";
  const text = Math.max(
    textWidth(lines, LABEL.size, LABEL.weight, measure),
    textWidth(details, DETAIL.size, DETAIL.weight, measure),
    eyebrow ? measure(eyebrow, EYEBROW.size, EYEBROW.weight) * SLACK : 0
  );
  const w = Math.max(options.chip ? 124 : 96, Math.ceil(inset + text + PAD_X));
  const h = Math.max(options.chip ? CHIP + PAD_Y * 2 : 40, Math.ceil(textBlockHeight(lines, details, eyebrow) + PAD_Y * 2));
  return { node, lines, details, eyebrow, eyebrowColor: options.eyebrowColor ?? "", chip: options.chip, badge: options.badge ?? "", w, h, x: 0, y: 0 };
}

function textBlockHeight(lines: string[], details: string[], eyebrow: string): number {
  return (eyebrow ? EYEBROW.line : 0) + lines.length * LABEL.line + (details.length ? 3 + details.length * DETAIL.line : 0);
}

function boxSvg(box: Box, palette: Palette): string {
  const key = box.node.kind === "key";
  const tone = key ? null : palette.tones[box.node.kind as Exclude<SchemaKind, "key">];
  const { x, y, w, h } = box;
  let out = `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" rx="12" fill="${key ? "url(#mk)" : palette.bg}" filter="url(#ms)"/>`;
  if (tone) {
    out += `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" rx="12" fill="${tone.fill}" fill-opacity="${tone.fillOpacity}" stroke="${tone.stroke}" stroke-opacity="${tone.strokeOpacity}" stroke-width="1.2"/>`;
  }
  if (box.chip) {
    const cx = x + PAD_X + CHIP / 2;
    const cy = y + h / 2;
    out += `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${CHIP / 2}" fill="${key ? "#ffffff" : tone?.accent}"${key ? ' fill-opacity="0.22"' : ""}/>`;
    out += box.badge
      ? `<text x="${r1(cx)}" y="${r1(cy)}" text-anchor="middle" dominant-baseline="central" font-size="11.5" font-weight="700" fill="#ffffff">${esc(box.badge)}</text>`
      : `<g transform="translate(${r1(cx - 6)} ${r1(cy - 6)})">${GLYPHS[box.node.kind]}</g>`;
  }
  const textX = r1(x + (box.chip ? PAD_X + CHIP + 9 : PAD_X));
  let cursor = y + (h - textBlockHeight(box.lines, box.details, box.eyebrow)) / 2;
  let text = "";
  if (box.eyebrow) {
    text += `<tspan x="${textX}" y="${r1(cursor + EYEBROW.line / 2)}" font-size="${EYEBROW.size}" font-weight="${EYEBROW.weight}" letter-spacing="0.5" fill="${box.eyebrowColor}">${esc(box.eyebrow)}</tspan>`;
    cursor += EYEBROW.line;
  }
  for (const line of box.lines) {
    text += `<tspan x="${textX}" y="${r1(cursor + LABEL.line / 2)}">${esc(line)}</tspan>`;
    cursor += LABEL.line;
  }
  if (box.details.length) {
    cursor += 3;
    for (const line of box.details) {
      text += `<tspan x="${textX}" y="${r1(cursor + DETAIL.line / 2)}" font-size="${DETAIL.size}" font-weight="${DETAIL.weight}" fill="${key ? "#ffffff" : palette.muted}"${key ? ' fill-opacity="0.86"' : ""}>${esc(line)}</tspan>`;
      cursor += DETAIL.line;
    }
  }
  out += `<text dominant-baseline="central" font-size="${LABEL.size}" font-weight="${LABEL.weight}" fill="${key ? "#ffffff" : palette.ink}">${text}</text>`;
  return `<g>${out}</g>`;
}

// --- Strokes ----------------------------------------------------------------------------

function edgeColor(effect: SchemaEffect, palette: Palette): string {
  return effect === "+" ? palette.plus : effect === "-" ? palette.minus : palette.neutral;
}

/** An arrowhead (or, for an inhibition, the ⊣ bar) whose tip is at x, y, pointing along `angle`. */
function tip(x: number, y: number, angle: number, color: string, inhibit: boolean): string {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  if (inhibit) {
    return `<path d="M${r1(x - sin * 7)} ${r1(y + cos * 7)}L${r1(x + sin * 7)} ${r1(y - cos * 7)}" stroke="${color}" stroke-width="2.8" stroke-linecap="round"/>`;
  }
  const bx = x - cos * 9.5;
  const by = y - sin * 9.5;
  return `<path d="M${r1(x)} ${r1(y)}L${r1(bx - sin * 5.2)} ${r1(by + cos * 5.2)}L${r1(bx + sin * 5.2)} ${r1(by - cos * 5.2)}z" fill="${color}"/>`;
}

/**
 * A link's end at a box's edge (x, y), arriving along `angle`: where its
 * stroke stops (under the arrowhead, or at the ⊣ bar, which stands 4 units
 * off the box) and the mark itself.
 */
function arrival(x: number, y: number, angle: number, color: string, inhibit: boolean): { x: number; y: number; mark: string } {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const back = inhibit ? 4 : 8.5;
  return { x: x - cos * back, y: y - sin * back, mark: inhibit ? tip(x - cos * 4, y - sin * 4, angle, color, true) : tip(x, y, angle, color, false) };
}

function signDisc(cx: number, cy: number, effect: SchemaEffect, color: string, palette: Palette, radius = 8): string {
  const arm = radius * 0.45;
  const cross = effect === "+" ? `M${r1(cx)} ${r1(cy - arm)}V${r1(cy + arm)}` : "";
  return `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${radius}" fill="${color}" stroke="${palette.bg}" stroke-width="2"/><path d="M${r1(cx - arm)} ${r1(cy)}H${r1(cx + arm)}${cross}" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>`;
}

interface Pill {
  cx: number;
  cy: number;
  w: number;
  h: number;
  text: string;
  effect: SchemaEffect;
  color: string;
  /** The gap (row) it sits in, and its link's x at a given y there. */
  gap?: number;
  along?: (y: number) => number;
}

function pillOf(label: string, effect: SchemaEffect, palette: Palette, measure: Measure, maxW: number): Pill | null {
  if (!label && !effect) return null;
  const color = edgeColor(effect, palette);
  if (!label) return { cx: 0, cy: 0, w: 16, h: 16, text: "", effect, color };
  const text = fitLine(label, SMALL.size, SMALL.weight, maxW - (effect ? 20 : 0) - 18, measure);
  return { cx: 0, cy: 0, w: Math.ceil(measure(text, SMALL.size, SMALL.weight) * SLACK + 18 + (effect ? 19 : 0)), h: 22, text, effect, color };
}

function pillSvg(pill: Pill, palette: Palette, rotate = false): string {
  if (!pill.text) return pill.effect ? signDisc(pill.cx, pill.cy, pill.effect, pill.color, palette) : "";
  const x = -pill.w / 2;
  let body = `<rect x="${r1(x)}" y="-11" width="${r1(pill.w)}" height="22" rx="11" fill="${palette.bg}" stroke="${pill.color}" stroke-opacity="0.38"/>`;
  let textX = x + 9;
  if (pill.effect) {
    body += signDisc(x + 11.5, 0, pill.effect, pill.color, palette, 7);
    textX += 19;
  }
  body += `<text x="${r1(textX)}" y="0" dominant-baseline="central" font-size="${SMALL.size}" font-weight="${SMALL.weight}" fill="${pill.effect ? pill.color : palette.muted}">${esc(pill.text)}</text>`;
  return `<g transform="translate(${r1(pill.cx)} ${r1(pill.cy)})${rotate ? " rotate(-90)" : ""}">${body}</g>`;
}

/**
 * Pills of one gap that would touch move down it together, where their links
 * have spread apart; still touching, they take turns above and below its
 * middle. Each stays on its own link.
 */
function spreadPills(pills: Pill[]): void {
  const gaps = new Map<number, Pill[]>();
  for (const pill of pills) if (pill.gap !== undefined) gaps.set(pill.gap, [...(gaps.get(pill.gap) ?? []), pill]);
  const crowded = (row: Pill[]) => {
    const sorted = [...row].sort((a, b) => a.cx - b.cx);
    return sorted.some((pill, i) => i > 0 && pill.cx - sorted[i - 1].cx < (pill.w + sorted[i - 1].w) / 2 + 6);
  };
  gaps.forEach((row) => {
    if (!crowded(row)) return;
    const home = new Map(row.map((pill) => [pill, pill.cy]));
    const place = (offset: (i: number) => number) =>
      row.forEach((pill, i) => {
        if (!pill.along) return;
        pill.cy = (home.get(pill) as number) + offset(i);
        pill.cx = pill.along(pill.cy);
      });
    place(() => 11);
    if (!crowded(row)) return;
    row.sort((a, b) => a.cx - b.cx);
    place((i) => (i % 2 ? 12 : -12));
  });
}

// --- Legend -----------------------------------------------------------------------------

type LegendSwatch = "plus" | "minus" | "lane" | SchemaKind;

function legendItems(spec: SchemaSpec, lanes: boolean): { swatch: LegendSwatch; text: string }[] {
  const words = WORDS[spec.lang];
  const items: { swatch: LegendSwatch; text: string }[] = [];
  if (spec.type === "flow") {
    if (spec.links.some((link) => link.effect === "+")) items.push({ swatch: "plus", text: words.plus });
    if (spec.links.some((link) => link.effect === "-")) items.push({ swatch: "minus", text: words.minus });
    if (lanes) items.push({ swatch: "lane", text: words.lane });
  }
  const kinds = [...new Set(spec.nodes.map((node) => node.kind))];
  if (kinds.length >= 2) for (const kind of kinds) items.push({ swatch: kind, text: words.kinds[kind] });
  return items;
}

/** The legend rows, wrapped to `maxW`, from y. Returns its markup and height. */
function legendSvg(items: { swatch: LegendSwatch; text: string }[], x0: number, y0: number, maxW: number, palette: Palette, measure: Measure): { svg: string; height: number } {
  if (!items.length) return { svg: "", height: 0 };
  let svg = `<path d="M${r1(x0)} ${r1(y0)}H${r1(x0 + maxW)}" stroke="${palette.ring}" stroke-opacity="0.7"/>`;
  let x = x0;
  let y = y0 + 22;
  for (const item of items) {
    const width = 30 + measure(item.text, SMALL.size, 500) * SLACK;
    if (x > x0 && x + width > x0 + maxW) {
      x = x0;
      y += 22;
    }
    const sx = x;
    if (item.swatch === "plus" || item.swatch === "minus" || item.swatch === "lane") {
      const color = item.swatch === "plus" ? palette.plus : item.swatch === "minus" ? palette.minus : palette.neutral;
      const inhibit = item.swatch === "minus";
      svg += `<path d="M${r1(sx)} ${r1(y)}H${r1(sx + 20 - (inhibit ? 1 : 6))}" stroke="${color}" stroke-width="2"${item.swatch === "lane" ? ' stroke-dasharray="4 3"' : ""}/>`;
      svg += tip(sx + 20, y, 0, color, inhibit).replace("stroke-width=\"2.8\"", 'stroke-width="2.4"');
    } else {
      const tone = item.swatch === "key" ? null : palette.tones[item.swatch];
      svg += `<rect x="${r1(sx + 2)}" y="${r1(y - 7)}" width="16" height="14" rx="4.5" fill="${tone ? tone.fill : "url(#mk)"}"${tone ? ` fill-opacity="${tone.fillOpacity}" stroke="${tone.stroke}" stroke-opacity="${tone.strokeOpacity}"` : ""}/>`;
      if (tone) svg += `<circle cx="${r1(sx + 10)}" cy="${r1(y)}" r="3" fill="${tone.accent}"/>`;
    }
    svg += `<text x="${r1(sx + 27)}" y="${r1(y)}" dominant-baseline="central" font-size="${SMALL.size}" font-weight="500" fill="${palette.muted}">${esc(item.text)}</text>`;
    x += width + 16;
  }
  return { svg, height: y - y0 + 12 };
}

// --- Flow: layered graph -------------------------------------------------------------

interface Layout {
  svg: string;
  width: number;
  height: number;
}

interface FlowOptions {
  numbered?: boolean;
  /** The lane closes a cycle (narrow screens): drawn solid, in the cycle's colour. */
  cycleReturn?: boolean;
}

/** Median-free optimal placement: centres as close as possible to `desired`, keeping order and spacing (pool-adjacent-violators). */
function placeRow(desired: number[], widths: number[], gaps: number[]): number[] {
  const offsets: number[] = [0];
  for (let i = 1; i < desired.length; i += 1) offsets.push(offsets[i - 1] + (widths[i - 1] + widths[i]) / 2 + gaps[i]);
  const blocks: { sum: number; count: number }[] = [];
  for (let i = 0; i < desired.length; i += 1) {
    blocks.push({ sum: desired[i] - offsets[i], count: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2].sum / blocks[blocks.length - 2].count > blocks[blocks.length - 1].sum / blocks[blocks.length - 1].count) {
      const last = blocks.pop() as { sum: number; count: number };
      blocks[blocks.length - 1].sum += last.sum;
      blocks[blocks.length - 1].count += last.count;
    }
  }
  const out: number[] = [];
  for (const block of blocks) for (let i = 0; i < block.count; i += 1) out.push(block.sum / block.count + offsets[out.length]);
  return out;
}

function cubicAt(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

/** Boxes a row holds side by side, 112 units at least each: a wider level is split or its like siblings listed in one box, its words never shrunk. */
function rowCapacity(room: number, gapX: number): number {
  return Math.max(1, Math.floor((room + gapX) / (112 + gapX)));
}

/**
 * More sources of one same node than a row holds (risk factors of a
 * disease…), or more leaves of one same node (its complications…), made one
 * box that lists them, joined to that node by one link.
 */
function mergeSiblings(spec: SchemaSpec, capacity: number): SchemaSpec {
  let nodes = spec.nodes;
  let links = spec.links;
  for (const outward of [false, true]) {
    for (const hub of spec.nodes) {
      if (!nodes.includes(hub)) continue;
      const group = nodes.filter((node) => {
        if (node === hub) return false;
        const ins = links.filter((link) => link.to === node.id);
        const outs = links.filter((link) => link.from === node.id);
        return outward
          ? !outs.length && ins.length === 1 && ins[0].from === hub.id && !ins[0].feedback
          : !ins.length && outs.length === 1 && outs[0].to === hub.id && !outs[0].feedback;
      });
      if (group.length <= capacity) continue;
      const ids = new Set(group.map((node) => node.id));
      const own = links.filter((link) => ids.has(outward ? link.to : link.from));
      const effect = own.every((link) => link.effect === own[0].effect) ? own[0].effect : "";
      const label = own.every((link) => link.label === own[0].label) ? own[0].label : "";
      const merged: SchemaNode = {
        id: `${hub.id}~${outward ? "out" : "in"}`,
        label: group.map((node) => node.label).join(" · "),
        detail: "",
        kind: group.every((node) => node.kind === group[0].kind) ? group[0].kind : "process",
        time: "",
        list: true,
      };
      const at = nodes.findIndex((node) => ids.has(node.id));
      nodes = [...nodes.slice(0, at).filter((node) => !ids.has(node.id)), merged, ...nodes.slice(at).filter((node) => !ids.has(node.id))];
      links = [...links.filter((link) => !own.includes(link)), outward ? { from: hub.id, to: merged.id, effect, label, feedback: false } : { from: merged.id, to: hub.id, effect, label, feedback: false }];
    }
  }
  return nodes === spec.nodes ? spec : { ...spec, nodes, links };
}

function layoutFlow(input: SchemaSpec, width: number, measure: Measure, palette: Palette, options: FlowOptions = {}): Layout {
  const margin = width < 480 ? 16 : 24;
  const gapX = width < 480 ? 14 : 22;
  const spec = mergeSiblings(input, rowCapacity(width - margin * 2 - (input.links.some((link) => link.feedback) ? 42 : 0), gapX));
  const nodes = spec.nodes;
  const count = nodes.length;
  const index = new Map(nodes.map((node, i) => [node.id, i]));
  const links = spec.links.map((link) => ({ link, from: index.get(link.from) as number, to: index.get(link.to) as number }));

  // Feedback lanes: the links flagged so, and every link that closes a loop.
  const outgoing: number[][] = nodes.map(() => []);
  links.forEach((entry, i) => {
    if (!entry.link.feedback) outgoing[entry.from].push(i);
  });
  const state = new Uint8Array(count);
  const back = new Set<number>();
  const visit = (u: number) => {
    state[u] = 1;
    for (const li of outgoing[u]) {
      const v = links[li].to;
      if (state[v] === 1) back.add(li);
      else if (state[v] === 0) visit(v);
    }
    state[u] = 2;
  };
  for (let i = 0; i < count; i += 1) if (!state[i]) visit(i);
  const forward = links.filter((entry, i) => !entry.link.feedback && !back.has(i));
  const lanes = links.filter((entry, i) => entry.link.feedback || back.has(i));

  const preds: number[][] = nodes.map(() => []);
  const succs: number[][] = nodes.map(() => []);
  for (const entry of forward) {
    preds[entry.to].push(entry.from);
    succs[entry.from].push(entry.to);
  }

  const laneSpan = lanes.length ? 30 + (lanes.length - 1) * 16 + 12 : 0;
  const avail = Math.max(200, width - margin * 2 - laneSpan);

  // Layers: longest path from the sources; a source then sits right above its first target.
  const layer = new Array<number>(count).fill(0);
  const indegree = preds.map((list) => list.length);
  const queue: number[] = [];
  for (let i = 0; i < count; i += 1) if (!indegree[i]) queue.push(i);
  const topo: number[] = [];
  while (queue.length) {
    const u = queue.shift() as number;
    topo.push(u);
    for (const v of succs[u]) {
      layer[v] = Math.max(layer[v], layer[u] + 1);
      indegree[v] -= 1;
      if (!indegree[v]) queue.push(v);
    }
  }
  for (const u of topo) if (!preds[u].length && succs[u].length) layer[u] = Math.max(0, Math.min(...succs[u].map((v) => layer[v])) - 1);
  const used = [...new Set(layer)].sort((a, b) => a - b);
  for (let i = 0; i < count; i += 1) layer[i] = used.indexOf(layer[i]);
  let depth = used.length;

  // Rows hold as many boxes as the width does (112 units at least each). A
  // tree too wide for its screen becomes an outline; any other wide row is
  // split over several rows, its links passing between their boxes.
  const fit = rowCapacity(avail, gapX);
  const byLayer: number[][] = Array.from({ length: depth }, () => []);
  for (let i = 0; i < count; i += 1) byLayer[layer[i]].push(i);
  const forest = !lanes.length && preds.every((list) => list.length <= 1);
  if (byLayer.some((list) => list.length > fit)) {
    if (forest && !options.numbered) return layoutOutline(spec, width, measure, palette, preds, succs, links.map((entry) => entry.link));
    let next = 0;
    for (const list of byLayer) {
      list.forEach((v, k) => (layer[v] = next + Math.floor(k / fit)));
      next += Math.ceil(list.length / fit);
    }
    depth = next;
  }
  const perLayer = new Array<number>(depth).fill(0);
  for (let i = 0; i < count; i += 1) perLayer[layer[i]] += 1;

  // Vertices: the nodes, then one dummy per layer crossed by a long link.
  const vLayer = [...layer];
  const vNode: (number | null)[] = nodes.map((_, i) => i);
  const segments: { a: number; b: number; link: number }[] = [];
  const paths: number[][] = [];
  forward.forEach((entry, li) => {
    const path = [entry.from];
    for (let l = layer[entry.from] + 1; l < layer[entry.to]; l += 1) {
      vLayer.push(l);
      vNode.push(null);
      path.push(vLayer.length - 1);
    }
    path.push(entry.to);
    for (let s = 1; s < path.length; s += 1) segments.push({ a: path[s - 1], b: path[s], link: li });
    paths.push(path);
  });
  const vCount = vLayer.length;
  const up: number[][] = Array.from({ length: vCount }, () => []);
  const down: number[][] = Array.from({ length: vCount }, () => []);
  for (const segment of segments) {
    down[segment.a].push(segment.b);
    up[segment.b].push(segment.a);
  }

  // Order: discovery order from the sources, then barycentre sweeps keeping the fewest crossings.
  const rows: number[][] = Array.from({ length: depth }, () => []);
  const placed = new Uint8Array(vCount);
  const discover = (v: number) => {
    if (placed[v]) return;
    placed[v] = 1;
    rows[vLayer[v]].push(v);
    for (const w of down[v]) discover(w);
  };
  for (let i = 0; i < count; i += 1) if (!preds[i].length) discover(i);
  for (let v = 0; v < vCount; v += 1) discover(v);
  const position = new Map<number, number>();
  const rank = () => rows.forEach((row) => row.forEach((v, i) => position.set(v, i)));
  rank();
  const crossings = () => {
    let total = 0;
    for (let l = 0; l + 1 < depth; l += 1) {
      const between = segments.filter((segment) => vLayer[segment.a] === l);
      for (let i = 0; i < between.length; i += 1)
        for (let j = i + 1; j < between.length; j += 1) {
          const da = (position.get(between[i].a) as number) - (position.get(between[j].a) as number);
          const db = (position.get(between[i].b) as number) - (position.get(between[j].b) as number);
          if (da * db < 0) total += 1;
        }
    }
    return total;
  };
  let best = rows.map((row) => [...row]);
  let fewest = crossings();
  for (let sweep = 0; sweep < 8 && fewest > 0; sweep += 1) {
    const downward = sweep % 2 === 0;
    const order = downward ? rows.map((_, l) => l).slice(1) : rows.map((_, l) => l).reverse().slice(1);
    for (const l of order) {
      const weight = (v: number) => {
        const near = downward ? up[v] : down[v];
        return near.length ? near.reduce((sum, w) => sum + (position.get(w) as number), 0) / near.length : (position.get(v) as number);
      };
      rows[l].sort((a, b) => weight(a) - weight(b) || (position.get(a) as number) - (position.get(b) as number));
      rows[l].forEach((v, i) => position.set(v, i));
    }
    const now = crossings();
    if (now < fewest) {
      fewest = now;
      best = rows.map((row) => [...row]);
    }
  }
  best.forEach((row, l) => (rows[l] = row));
  rank();

  // Sizes: each box as wide as its words need, within its share of the width.
  const rowMax = (l: number) => Math.min(perLayer[l] === 1 ? 300 : 248, Math.max(112, (avail - (perLayer[l] - 1) * gapX) / perLayer[l]));
  const chip = options.numbered === true || Math.min(...perLayer.map((_, l) => rowMax(l))) >= 168;
  const boxes: (Box | null)[] = vNode.map((n, v) =>
    n === null ? null : sizeBox(nodes[n], rowMax(vLayer[v]), measure, { chip, badge: options.numbered ? String(n + 1) : undefined })
  );
  // One width for every box (the widest one's), wherever its row's share allows it: a calm, aligned figure.
  const boxW = Math.max(...(boxes.filter(Boolean) as Box[]).map((box) => box.w));
  boxes.forEach((box, v) => {
    if (box) box.w = Math.max(box.w, Math.min(boxW, rowMax(vLayer[v])));
  });
  const vWidth = (v: number) => boxes[v]?.w ?? 10;

  // Columns: each row pulled toward its neighbours, order and spacing kept.
  const centre = new Array<number>(vCount).fill(0);
  const placeLayer = (l: number, near: (v: number) => number[]) => {
    const row = rows[l];
    if (!row.length) return;
    const desired = row.map((v) => {
      const list = near(v);
      return list.length ? list.reduce((sum, w) => sum + centre[w], 0) / list.length : centre[v];
    });
    const widths = row.map(vWidth);
    const gaps = row.map((v, i) => (i === 0 ? 0 : boxes[v] && boxes[row[i - 1]] ? gapX : 8));
    const placed = placeRow(desired, widths, gaps);
    // Kept within the width (centred when wider): a tree never drifts out of its frame.
    const left = placed[0] - widths[0] / 2;
    const right = placed[placed.length - 1] + widths[widths.length - 1] / 2;
    const shift = right - left > avail ? -(left + right) / 2 : left < -avail / 2 ? -avail / 2 - left : right > avail / 2 ? avail / 2 - right : 0;
    placed.forEach((x, i) => (centre[row[i]] = x + shift));
  };
  for (let l = 0; l < depth; l += 1) placeLayer(l, () => []);
  for (let pass = 0; pass < 6; pass += 1) {
    for (let l = 1; l < depth; l += 1) placeLayer(l, (v) => up[v]);
    for (let l = depth - 2; l >= 0; l -= 1) placeLayer(l, (v) => down[v]);
  }
  for (let l = 0; l < depth; l += 1) placeLayer(l, (v) => [...up[v], ...down[v]]);

  // Rows: each as tall as its tallest box; a wider gap where a label rides on the links.
  const bandH = rows.map((row) => Math.max(0, ...row.map((v) => boxes[v]?.h ?? 0)));
  rows.forEach((row, l) =>
    row.forEach((v) => {
      const box = boxes[v];
      if (box) box.h = bandH[l];
    })
  );
  const labelled = new Array<boolean>(depth).fill(false);
  for (const segment of segments) {
    const link = forward[segment.link].link;
    if ((link.label || link.effect) && segment.a === paths[segment.link][0]) labelled[vLayer[segment.b]] = true;
  }
  const bandTop: number[] = [];
  let cursor = margin;
  for (let l = 0; l < depth; l += 1) {
    if (l > 0) cursor += labelled[l] ? 66 : 42;
    bandTop.push(cursor);
    cursor += bandH[l];
  }
  const contentBottom = cursor;

  let minX = Infinity;
  let maxX = -Infinity;
  for (let v = 0; v < vCount; v += 1) {
    minX = Math.min(minX, centre[v] - vWidth(v) / 2);
    maxX = Math.max(maxX, centre[v] + vWidth(v) / 2);
  }
  const contentW = maxX - minX;
  const fullW = Math.max(width, Math.ceil(contentW + laneSpan + margin * 2));
  const shift = (fullW - contentW - laneSpan) / 2 - minX;
  const cx = (v: number) => centre[v] + shift;
  const cy = (v: number) => bandTop[vLayer[v]] + bandH[vLayer[v]] / 2;
  for (let v = 0; v < count; v += 1) {
    const box = boxes[v] as Box;
    box.x = cx(v) - box.w / 2;
    box.y = cy(v) - box.h / 2;
  }

  // Ports: links leave and enter a box side by side, in the order of their other ends.
  const port = (v: number, list: number[], other: number) => {
    if (!boxes[v] || list.length < 2) return cx(v);
    const sorted = [...list].sort((a, b) => cx(a) - cx(b));
    const step = Math.min(18, ((boxes[v] as Box).w - 28) / (list.length - 1));
    return cx(v) + (sorted.indexOf(other) - (list.length - 1) / 2) * step;
  };

  const pills: Pill[] = [];
  let strokes = "";
  forward.forEach((entry, li) => {
    const path = paths[li];
    const color = edgeColor(entry.link.effect, palette);
    const points = path.map((v, i) => {
      if (i === 0) return { x: port(v, down[v], path[1]), y: (boxes[v] as Box).y + (boxes[v] as Box).h };
      if (i === path.length - 1) return { x: port(v, up[v], path[i - 1]), y: (boxes[v] as Box).y };
      return { x: cx(v), y: cy(v) };
    });
    const end = points[points.length - 1];
    const arrive = arrival(end.x, end.y, Math.PI / 2, color, entry.link.effect === "-");
    let d = `M${r1(points[0].x)} ${r1(points[0].y)}`;
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1];
      const b = i === points.length - 1 ? arrive : points[i];
      const mid = (a.y + b.y) / 2;
      d += `C${r1(a.x)} ${r1(mid)} ${r1(b.x)} ${r1(mid)} ${r1(b.x)} ${r1(b.y)}`;
    }
    strokes += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/>`;
    strokes += arrive.mark;
    const pill = pillOf(entry.link.label, entry.link.effect, palette, measure, Math.min(240, avail * 0.72));
    if (pill) {
      // On the first stretch, in the middle of the gap below the source's row: clear of every box.
      const a = points[0];
      const b = points.length > 2 ? points[1] : arrive;
      const l = vLayer[path[0]];
      const mid = (a.y + b.y) / 2;
      const along = (y: number) => {
        let lo = 0;
        let hi = 1;
        for (let k = 0; k < 18; k += 1) {
          const t = (lo + hi) / 2;
          if (cubicAt(a.y, mid, mid, b.y, t) < y) lo = t;
          else hi = t;
        }
        return cubicAt(a.x, a.x, b.x, b.x, (lo + hi) / 2);
      };
      pill.cy = (bandTop[l] + bandH[l] + bandTop[l + 1]) / 2;
      pill.cx = along(pill.cy);
      pill.gap = l;
      pill.along = along;
      pills.push(pill);
    }
  });
  spreadPills(pills);

  // Lanes: out of the source's right side, along the right edge, into the target's right side.
  const rightmost = Math.max(...(boxes.filter(Boolean) as Box[]).map((box) => box.x + box.w));
  let laneMarks = "";
  lanes.forEach((entry, k) => {
    const source = boxes[entry.from] as Box;
    const target = boxes[entry.to] as Box;
    const color = options.cycleReturn ? palette.flow : edgeColor(entry.link.effect, palette);
    const laneX = rightmost + 26 + k * 16;
    const sy = source.y + source.h / 2 + (k % 2 ? 6 : 0);
    const ty = target.y + target.h / 2 - (k % 2 ? 6 : 0);
    const sx = source.x + source.w;
    const tx = target.x + target.w;
    const dir = ty < sy ? -1 : 1;
    const radius = Math.min(12, Math.abs(ty - sy) / 2);
    const arrive = arrival(tx, ty, Math.PI, color, !options.cycleReturn && entry.link.effect === "-");
    const d = `M${r1(sx)} ${r1(sy)}H${r1(laneX - radius)}Q${r1(laneX)} ${r1(sy)} ${r1(laneX)} ${r1(sy + dir * radius)}V${r1(ty - dir * radius)}Q${r1(laneX)} ${r1(ty)} ${r1(laneX - radius)} ${r1(ty)}H${r1(arrive.x)}`;
    strokes += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${options.cycleReturn ? "" : ' stroke-dasharray="6 5"'}/>`;
    strokes += arrive.mark;
    if (options.cycleReturn) return;
    const pill = pillOf(entry.link.label, entry.link.effect, palette, measure, 150);
    if (!pill) return;
    pill.cx = laneX;
    pill.cy = (sy + ty) / 2;
    const room = Math.abs(ty - sy) - radius * 2 - 12;
    if (pill.text && pill.w > room) {
      pill.text = "";
      pill.w = 16;
      pill.h = 16;
    }
    laneMarks += pillSvg(pill, palette, Boolean(pill.text));
  });

  const legend = legendSvg(legendItems(spec, lanes.length > 0 && !options.cycleReturn), margin, contentBottom + 22, fullW - margin * 2, palette, measure);
  const body = strokes + (boxes.filter(Boolean) as Box[]).map((box) => boxSvg(box, palette)).join("") + pills.map((pill) => pillSvg(pill, palette)).join("") + laneMarks + legend.svg;
  return { svg: body, width: fullW, height: Math.ceil(contentBottom + (legend.height ? 22 + legend.height : 0) + margin) };
}

// --- Flow on a narrow screen: an outline tree --------------------------------------------

/**
 * A tree too wide for its screen (a classification, a decision algorithm) is
 * shown as an outline: one box per line, indented under its parent, each link
 * an elbow and its label an eyebrow on the child ("OUI", "+ SÉCRÉTION").
 */
function layoutOutline(spec: SchemaSpec, width: number, measure: Measure, palette: Palette, preds: number[][], succs: number[][], links: SchemaLink[]): Layout {
  const margin = width < 480 ? 14 : 24;
  const indent = width < 480 ? 30 : 38;
  const nodes = spec.nodes;
  const linkTo = new Map<number, SchemaLink>();
  for (const link of links) linkTo.set(nodes.findIndex((node) => node.id === link.to), link);
  const order: { v: number; depth: number }[] = [];
  const seen = new Set<number>();
  const walk = (v: number, depth: number) => {
    if (seen.has(v)) return;
    seen.add(v);
    order.push({ v, depth });
    for (const w of succs[v]) walk(w, depth + 1);
  };
  nodes.forEach((_, i) => {
    if (!preds[i].length) walk(i, 0);
  });
  const deepest = Math.max(...order.map((entry) => entry.depth));
  const span = Math.min(width - margin * 2, 560 + deepest * indent);
  const left = Math.max(margin, (width - span) / 2);
  const boxes = new Map<number, Box>();
  let y = margin;
  let svg = "";
  for (const { v, depth } of order) {
    const link = linkTo.get(v);
    const sign = link?.effect === "+" ? "+ " : link?.effect === "-" ? "− " : "";
    const eyebrow = link && (link.label || sign) ? `${sign}${link.label}`.trim().toLocaleUpperCase(spec.lang === "en" ? "en" : "fr") : "";
    const box = sizeBox(nodes[v], Math.max(150, span - depth * indent), measure, {
      chip: true,
      eyebrow,
      eyebrowColor: link ? (link.effect ? edgeColor(link.effect, palette) : palette.muted) : "",
    });
    box.w = Math.max(150, span - depth * indent);
    box.x = left + depth * indent;
    box.y = y;
    boxes.set(v, box);
    y += box.h + 12;
  }
  for (const { v } of order) {
    const box = boxes.get(v) as Box;
    const parent = preds[v][0];
    if (parent === undefined) continue;
    const from = boxes.get(parent) as Box;
    const link = linkTo.get(v);
    const color = link?.effect ? edgeColor(link.effect, palette) : palette.neutral;
    const x = from.x + 16;
    const midY = box.y + Math.min(box.h / 2, 22);
    const arrive = arrival(box.x, midY, 0, color, link?.effect === "-");
    svg += `<path d="M${r1(x)} ${r1(from.y + from.h)}V${r1(midY - 8)}Q${r1(x)} ${r1(midY)} ${r1(x + 8)} ${r1(midY)}H${r1(arrive.x)}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
    svg += arrive.mark;
  }
  const contentBottom = y - 12;
  const legend = legendSvg(legendItems(spec, false), margin, contentBottom + 22, width - margin * 2, palette, measure);
  svg += order.map(({ v }) => boxSvg(boxes.get(v) as Box, palette)).join("") + legend.svg;
  return { svg, width, height: Math.ceil(contentBottom + (legend.height ? 22 + legend.height : 0) + margin) };
}

// --- Cycle ----------------------------------------------------------------------------------

function layoutCycle(spec: SchemaSpec, width: number, measure: Measure, palette: Palette): Layout {
  const count = spec.nodes.length;
  const margin = width < 480 ? 16 : 24;
  const nodeW = Math.min(212, Math.max(140, width * 0.27));
  const boxes = spec.nodes.map((node, i) => sizeBox(node, nodeW, measure, { chip: true, badge: String(i + 1) }));
  const boxW = Math.max(...boxes.map((box) => box.w));
  const boxH = Math.max(...boxes.map((box) => box.h));
  for (const box of boxes) {
    box.w = boxW;
    box.h = boxH;
  }
  // The ring as small as leaves a clear stretch of arc (56 units at least) between neighbours, for its arrow.
  const angles = boxes.map((_, i) => -Math.PI / 2 + (2 * Math.PI * i) / count);
  const clear = (r: number) =>
    angles.every((a, i) => {
      const b = angles[(i + 1) % count];
      return Math.abs(r * (Math.cos(a) - Math.cos(b))) - boxW >= 56 || Math.abs(r * (Math.sin(a) - Math.sin(b))) - boxH >= 56;
    });
  let radius = 110;
  while (!clear(radius) && radius < 900) radius += 4;
  const needed = 2 * radius + boxW + margin * 2;
  if (needed > width * 1.04 && width < 620) {
    // Narrow: the steps one under the other, the last one looping back to the first.
    const chain: SchemaLink[] = spec.nodes.map((node, i) => ({ from: node.id, to: spec.nodes[(i + 1) % count].id, effect: "", label: "", feedback: i === count - 1 }));
    return layoutFlow({ ...spec, type: "flow", links: chain }, width, measure, palette, { numbered: true, cycleReturn: true });
  }
  const fullW = Math.max(width, Math.ceil(needed));
  const cx = fullW / 2;
  const cy = margin + boxH / 2 + radius;
  let svg = `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(radius)}" fill="none" stroke="${palette.ring}" stroke-width="1.2" stroke-dasharray="2 6" stroke-linecap="round"/>`;
  boxes.forEach((box, i) => {
    box.x = cx + radius * Math.cos(angles[i]) - box.w / 2;
    box.y = cy + radius * Math.sin(angles[i]) - box.h / 2;
  });
  // Where the ring leaves a box (7 units clear of it), on one side or the other of its centre.
  const reach = (i: number, side: number) => {
    const box = boxes[i];
    let lo = 0;
    let hi = Math.PI / count;
    for (let k = 0; k < 24; k += 1) {
      const mid = (lo + hi) / 2;
      const x = cx + radius * Math.cos(angles[i] + side * mid);
      const y = cy + radius * Math.sin(angles[i] + side * mid);
      if (x < box.x - 7 || x > box.x + box.w + 7 || y < box.y - 7 || y > box.y + box.h + 7) hi = mid;
      else lo = mid;
    }
    return hi;
  };
  boxes.forEach((_, i) => {
    const j = (i + 1) % count;
    const start = angles[i] + reach(i, 1);
    const stop = angles[i] + (2 * Math.PI) / count - reach(j, -1);
    if (stop - start < 0.08) return;
    const head = 9 / radius;
    const sx = cx + radius * Math.cos(start);
    const sy = cy + radius * Math.sin(start);
    const ex = cx + radius * Math.cos(stop - head);
    const ey = cy + radius * Math.sin(stop - head);
    svg += `<path d="M${r1(sx)} ${r1(sy)}A${r1(radius)} ${r1(radius)} 0 ${stop - head - start > Math.PI ? 1 : 0} 1 ${r1(ex)} ${r1(ey)}" fill="none" stroke="${palette.flow}" stroke-width="2.4" stroke-linecap="round"/>`;
    svg += tip(cx + radius * Math.cos(stop), cy + radius * Math.sin(stop), stop + Math.PI / 2, palette.flow, false);
  });
  const hub = Math.min(84, ...angles.map((a) => radius - Math.abs(Math.cos(a)) * (boxW / 2) - Math.abs(Math.sin(a)) * (boxH / 2) - 16));
  if (hub >= 34) {
    const tone = palette.tones.process;
    svg += `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(hub)}" fill="${tone.fill}" fill-opacity="${tone.fillOpacity}" stroke="${tone.stroke}" stroke-opacity="${tone.strokeOpacity}"/>`;
    const lines = wrap(spec.center || spec.title, 13.5, 700, hub * 1.55, measure, 3);
    const top = cy - (lines.length * 17) / 2;
    svg += `<text text-anchor="middle" dominant-baseline="central" font-size="13.5" font-weight="700" fill="${palette.ink}">${lines.map((line, i) => `<tspan x="${r1(cx)}" y="${r1(top + i * 17 + 8.5)}">${esc(line)}</tspan>`).join("")}</text>`;
  }
  svg += boxes.map((box) => boxSvg(box, palette)).join("");
  const contentBottom = cy + radius + boxH / 2;
  const legend = legendSvg(legendItems(spec, false), margin, contentBottom + 22, fullW - margin * 2, palette, measure);
  return { svg: svg + legend.svg, width: fullW, height: Math.ceil(contentBottom + (legend.height ? 22 + legend.height : 0) + margin) };
}

// --- Timeline --------------------------------------------------------------------------------

function layoutTimeline(spec: SchemaSpec, width: number, measure: Measure, palette: Palette): Layout {
  const margin = width < 480 ? 16 : 24;
  const wide = width >= 460;
  const timeW = wide ? Math.min(132, Math.max(48, ...spec.nodes.map((node) => (node.time ? measure(node.time, 12.5, 700) * SLACK : 0)))) : 0;
  const axisX = wide ? margin + timeW + 18 : margin + 8;
  const cardX = axisX + 22;
  const cardW = Math.min(560, width - cardX - margin);
  let y = margin;
  let cards = "";
  let marks = "";
  const dots: number[] = [];
  for (const node of spec.nodes) {
    const tone = node.kind === "key" ? palette.tones.process : palette.tones[node.kind];
    const box = sizeBox(node, cardW, measure, { chip: false, eyebrow: wide ? "" : node.time, eyebrowColor: tone.accent });
    box.w = cardW;
    box.x = cardX;
    box.y = y;
    const mid = y + box.h / 2;
    dots.push(mid);
    cards += boxSvg(box, palette);
    marks += `<path d="M${r1(axisX + 7)} ${r1(mid)}H${r1(cardX)}" stroke="${tone.stroke}" stroke-opacity="0.6" stroke-width="1.5"/>`;
    marks += `<circle cx="${r1(axisX)}" cy="${r1(mid)}" r="6.5" fill="${palette.bg}" stroke="${tone.accent}" stroke-width="3"/>`;
    if (wide && node.time) {
      const lines = wrap(node.time, 12.5, 700, timeW, measure, 2);
      const top = mid - (lines.length * 16) / 2;
      marks += `<text text-anchor="end" dominant-baseline="central" font-size="12.5" font-weight="700" fill="${tone.accent}">${lines.map((line, i) => `<tspan x="${r1(axisX - 16)}" y="${r1(top + i * 16 + 8)}">${esc(line)}</tspan>`).join("")}</text>`;
    }
    y += box.h + 16;
  }
  const last = dots[dots.length - 1];
  const axis = `<path d="M${r1(axisX)} ${r1(dots[0])}V${r1(last + 21)}" stroke="${palette.ring}" stroke-width="2.5" stroke-linecap="round"/>${tip(axisX, last + 30, Math.PI / 2, palette.faint, false)}`;
  const contentBottom = Math.max(y - 16, last + 30);
  const legend = legendSvg(legendItems(spec, false), margin, contentBottom + 22, width - margin * 2, palette, measure);
  return { svg: axis + marks + cards + legend.svg, width, height: Math.ceil(contentBottom + (legend.height ? 22 + legend.height : 0) + margin) };
}

// --- The drawing ---------------------------------------------------------------------------

/**
 * The schema drawn for a box `width` units wide (the width it is shown at, so
 * one unit is one CSS pixel), in the light or dark palette. `framed` adds what
 * a saved image needs on its own: the title, the note and MedArt's signature.
 */
export function renderSchema(spec: SchemaSpec, options: { width: number; theme: SchemaTheme; measure: Measure; framed?: boolean }): SchemaDrawing {
  const palette = options.theme === "dark" ? DARK : LIGHT;
  const width = Math.max(300, Math.round(options.width));
  const { measure } = options;
  const layout =
    spec.type === "cycle" ? layoutCycle(spec, width, measure, palette) : spec.type === "timeline" ? layoutTimeline(spec, width, measure, palette) : layoutFlow(spec, width, measure, palette);
  const W = layout.width;
  let head = "";
  let foot = "";
  let top = 0;
  let bottom = 0;
  if (options.framed) {
    const margin = 28;
    const titleLines = wrap(spec.title, 20, 700, W - margin * 2, measure, 2);
    const subLines = spec.subtitle ? wrap(spec.subtitle, 13.5, 400, W - margin * 2, measure, 2) : [];
    let y = margin;
    head += `<text font-size="20" font-weight="700" fill="${palette.ink}" dominant-baseline="central">${titleLines.map((line, i) => `<tspan x="${margin}" y="${r1(y + i * 26 + 13)}">${esc(line)}</tspan>`).join("")}</text>`;
    y += titleLines.length * 26;
    if (subLines.length) {
      head += `<text font-size="13.5" fill="${palette.muted}" dominant-baseline="central">${subLines.map((line, i) => `<tspan x="${margin}" y="${r1(y + 4 + i * 18 + 9)}">${esc(line)}</tspan>`).join("")}</text>`;
      y += 4 + subLines.length * 18;
    }
    top = y + 4;
    const noteLines = spec.note ? wrap(spec.note, 13, 400, W - margin * 2, measure, 3) : [];
    let y2 = top + layout.height;
    if (noteLines.length) {
      foot += `<text font-size="13" fill="${palette.muted}" dominant-baseline="central">${noteLines.map((line, i) => `<tspan x="${margin}" y="${r1(y2 + i * 18 + 9)}">${esc(line)}</tspan>`).join("")}</text>`;
      y2 += noteLines.length * 18 + 8;
    }
    foot += `<text x="${W - margin}" y="${r1(y2 + 8)}" text-anchor="end" dominant-baseline="central" font-size="11.5" font-weight="700" letter-spacing="0.3" fill="${palette.faint}">MedArt AI</text>`;
    bottom = y2 + 16 + margin - 8 - (top + layout.height);
  }
  const H = Math.ceil(top + layout.height + bottom);
  const defs =
    `<defs><pattern id="md" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1" fill="${palette.dot}" fill-opacity="${palette.dotOpacity}"/></pattern>` +
    `<filter id="ms" x="-10%" y="-20%" width="120%" height="160%"><feGaussianBlur in="SourceAlpha" stdDeviation="2.4"/><feOffset dy="1.6" result="b"/><feFlood flood-color="${palette.shadow}" flood-opacity="${palette.shadowOpacity}"/><feComposite in2="b" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>` +
    `<linearGradient id="mk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${palette.key[0]}"/><stop offset="1" stop-color="${palette.key[1]}"/></linearGradient></defs>`;
  const radius = options.framed ? ' rx="22"' : "";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family='${SCHEMA_FONT}' role="img"><title>${esc(spec.title)}</title>${defs}` +
    `<rect width="${W}" height="${H}"${radius} fill="${palette.bg}"/><rect width="${W}" height="${H}"${radius} fill="url(#md)"/>` +
    `${head}<g transform="translate(0 ${r1(top)})">${layout.svg}</g>${foot}</svg>`;
  return { svg, width: W, height: H };
}
