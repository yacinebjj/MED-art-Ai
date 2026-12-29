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
