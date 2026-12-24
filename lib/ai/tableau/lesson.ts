/**
 * Mode Tableau — the continuous lesson: one board, written from top to bottom
 * like a lecture, never cut into steps. Its format as asked from the model
 * (JSON Schema) and the repair of what comes back, one beat at a time in
 * stream order: trimmed, clamped or dropped, never a beat refused for one bad
 * op. Same portable JSON Schema subset as ./schema.
 *
 * Server-only (zod, the Atlas list). The client gets the ops of ./types.
 */
import { z } from "zod";
import { atlasPlate } from "./atlas";
import { boardTexts, cleanPlain, cleanSpoken, graphFieldsFor, graphProps, obj, oneOf, opName, repairBranches, str, strList, type JsonSchema } from "./schema";
import { clipPlainText, clipRichText, normalizeRichText, richToBoard, visibleLength } from "./text";
import { traceKind, tracePoint } from "./traces";
import { TABLEAU_LESSON_LIMITS as L, TABLEAU_LIMITS, TABLEAU_TRACES, type TableauBeat, type TableauColor, type TableauLanguage, type TableauOp, type TableauTextKind, type TableauTraceKind } from "./types";

const TEXT_KINDS: readonly TableauTextKind[] = ["p", "bullet", "num", "formula", "note"];

/* ───────────── what is asked from the model ───────────── */

const LESSON_OPS: JsonSchema[] = [
  obj({ op: opName("section"), text: str }),
  obj({ op: opName("text"), kind: oneOf(...TEXT_KINDS), text: str }),
  obj({ op: opName("grid"), headers: strList, rows: { type: "array", items: strList } }),
  obj({ op: opName("trap"), kind: oneOf("exam", "alert"), text: str }),
  obj({ op: opName("mnemo"), key: str, text: str }),
  obj({ op: opName("keypoint"), text: str }),
  obj({ op: opName("question"), text: str }),
  obj({ op: opName("image"), subject: str, en: str }),
  obj({ op: opName("trace"), kind: oneOf(...TABLEAU_TRACES), title: str, pins: { type: "array", items: obj({ at: str, text: str }) } }),
  obj({ op: opName("graph"), ...graphProps }),
  obj({ op: opName("tree"), root: str, branches: { type: "array", items: obj({ text: str, leaves: strList }) } }),
  obj({ op: opName("cascade"), steps: strList }),
  obj({ op: opName("cycle"), nodes: strList, center: str }),
];
const ATLAS_OP: JsonSchema = obj({ op: opName("atlas"), plate: str });

/** Property order matters: the stream yields the header before the beats. `atlas`: the plates' legends are in French. */
export function lessonJsonSchema(atlas: boolean): JsonSchema {
  return obj({
    title: str,
    subtitle: str,
    topic: str,
    beats: {
      type: "array",
      items: obj({ say: str, ops: { type: "array", items: { anyOf: atlas ? [...LESSON_OPS, ATLAS_OP] : LESSON_OPS } } }),
    },
  });
}

/* ───────────── repair ───────────── */

export type LessonHeader = { title: string; subtitle: string; topic: string };

/**
 * A numbering the lesson must not show: « Étape 2 : », « Partie 1 – », « 3. », « IV) ». Never « phase 2 »: a phase
 * of an action potential, of a clinical trial or of the sleep cycle is medicine.
 */
const NUMBERING = /^\s*(?:(?:étape|etape|partie|chapitre|step|part|chapter|المرحلة|الخطوة|الجزء)\s*(?:n[°o]\s*)?(?:\d+|[ivx]+\b)\s*(?:\/\s*\d+\s*)?[:.,–—-]?\s*|(?:\d{1,2}|[IVX]{1,4})\s*[.)/–—-]\s+)/i;

const withoutNumbering = (text: string) => text.replace(NUMBERING, "").trim() || text;
const capital = (text: string) => text.replace(/^(\*\*|==)?(.)/, (_, marker: string | undefined, first: string) => `${marker ?? ""}${first.toLocaleUpperCase()}`);

/** A title too long for the board stops at its first part (« Insuffisance cardiaque gauche : … »), never in the middle of its sentence. */
function headline(raw: unknown, max: number): string {
  const whole = cleanPlain(raw, 400);
  if (whole.length <= max) return whole;
  const part = whole.split(/\s+[:–—|]\s+|[:؛]\s+|\.\s+/)[0].trim();
  return part.length >= 6 && part.length <= max ? part : clipPlainText(whole, max);
}

export function repairLessonHeader(raw: { title?: unknown; subtitle?: unknown; topic?: unknown }, fallback: { question: string; language: TableauLanguage }): LessonHeader {
  const title = withoutNumbering(headline(raw.title, L.title)) || cleanPlain(fallback.question, L.title) || (fallback.language === "en" ? "Lesson" : "Leçon");
  return { title, subtitle: headline(raw.subtitle, L.subtitle), topic: cleanPlain(raw.topic, L.topic) || headline(title, L.topic) };
}

/** A rich text of the board, cleaned and clipped; "" when nothing is left of it. */
const rich = (raw: unknown, max: number): string => (typeof raw === "string" ? clipRichText(normalizeRichText(raw), max) : "");
const list = (raw: unknown): unknown[] => (Array.isArray(raw) ? raw : []);
const graphZ = z.object(graphFieldsFor(L.axis, L.curve));

/** Each trace in the colour medicine draws it in. */
const TRACE_COLORS: Record<TableauTraceKind, TableauColor> = { ecg: "red", ecg_st: "red", ecg_af: "red", ap_neuron: "purple", ap_cardiac: "red", ap_nodal: "orange", pressure: "red", pk: "green", spiro: "blue" };
/** The colours of the diagrams, one after the other. */
const FIGURE_COLORS: readonly TableauColor[] = ["blue", "orange", "green", "purple", "cyan", "pink"];

const folded = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Repairs the beats of one continuous lesson, in stream order. */
export class ContinuousLessonRepairer {
  private seq = 0;
  private accepted = 0;
  private figures = 0;
  private question = false;
  private readonly plates = new Set<string>();
  private readonly subjects = new Set<string>();

  /** `atlas`: whether the lesson may show Atlas plates (their legends are in French). */
  constructor(private readonly atlas: boolean) {}

  get beats(): number {
    return this.accepted;
  }

  /** The repaired beat, or null when it must be dropped (nothing said, or over the count limit). */
  repairBeat(raw: unknown): TableauBeat | null {
    if (!raw || typeof raw !== "object" || this.accepted >= L.beatsMax) return null;
    const record = raw as Record<string, unknown>;
    const say = withoutNumbering(cleanSpoken(record.say, L.say));
    if (!say) return null;
    const ops: TableauOp[] = [];
    let kept = 0;
    for (const item of list(record.ops)) {
      if (kept >= L.opsPerBeat) break;
      if (!item || typeof item !== "object") continue;
      const accepted = this.repairOp(item as Record<string, unknown>);
      if (accepted.length) kept += 1;
      ops.push(...accepted);
    }
    this.accepted += 1;
    return { say, ops };
  }

  private id(prefix: string): string {
    return `${prefix}${++this.seq}`;
  }

  private figureColor(): TableauColor {
    return FIGURE_COLORS[(this.figures - 1) % FIGURE_COLORS.length];
  }

  /** One op, ready for the board: none when it holds nothing usable, several for a trace and its legends. */
  private repairOp(op: Record<string, unknown>): TableauOp[] {
    switch (op.op) {
      case "section": {
        const text = capital(withoutNumbering(richToBoard(rich(op.text, L.section))));
        return visibleLength(text) ? [{ op: "section", id: this.id("s"), text }] : [];
      }
      case "text": {
        const kind = TEXT_KINDS.find((name) => name === op.kind) ?? "p";
        // The board draws its own bullets and numbers.
        const text = rich(op.text, kind === "formula" ? L.formula : L.text).replace(kind === "num" ? /^\s*(?:\d{1,2}\s*[.):–-]|[①-⑳])\s*/ : /^\s*[•▪►◆–-]\s+/, "");
        return text ? [{ op: "text", id: this.id("t"), kind, text }] : [];
      }
      case "grid": {
        const headers = list(op.headers).map((cell) => rich(cell, L.gridHeader)).slice(0, L.gridColumnsMax);
        if (headers.length < L.gridColumnsMin || headers.every((cell) => !cell)) return [];
        const rows = list(op.rows)
          .map((row) => {
            const cells = list(row).slice(0, headers.length).map((cell) => rich(cell, L.gridCell));
            while (cells.length < headers.length) cells.push("");
            return cells;
          })
          .filter((cells) => cells.some(Boolean))
          .slice(0, L.gridRowsMax);
        return rows.length ? [{ op: "grid", id: this.id("g"), headers, rows }] : [];
      }
      case "trap": {
        // The board writes « ⚠ » and the card's name itself.
        const text = rich(op.text, L.trap).replace(/^(?:⚠\s*)+/, "").replace(/^(?:pi[èe]ge(?: d['’]examen)?|red flag|signe d['’]alarme|exam trap|pitfall)\s*[:：–-]\s*/i, "");
        return text ? [{ op: "trap", id: this.id("w"), text: capital(text), kind: op.kind === "alert" ? "alert" : "exam" }] : [];
      }
      case "mnemo": {
        const key = richToBoard(rich(op.key, L.mnemoKey));
        const text = rich(op.text, L.mnemoText);
        return key || text ? [{ op: "mnemo", id: this.id("m"), key, text }] : [];
      }
      case "keypoint": {
        const text = rich(op.text, L.keypoint).replace(/^r[èe]gle d['’]or\s*[:：–-]\s*/i, "");
        return text ? [{ op: "keypoint", id: this.id("k"), text: capital(text) }] : [];
      }
      case "question": {
        const text = rich(op.text, L.question).replace(/^\s*(?:question|q)\s*[:：]\s*/i, "");
        if (!text || this.question) return [];
        this.question = true;
        return [{ op: "question", text }];
      }
      case "atlas": {
        const plate = this.atlas && this.plates.size < L.atlasMax ? atlasPlate(op.plate) : null;
        if (!plate || this.plates.has(plate.id)) return [];
        this.plates.add(plate.id);
        return [{ op: "atlas", id: this.id("a"), src: plate.src, w: plate.w, h: plate.h, title: plate.title, pins: plate.pins }];
      }
      case "image": {
        const subject = cleanPlain(op.subject, L.subject);
        const key = folded(subject);
        if (key.length < 3 || !/\p{L}{2}/u.test(key) || this.subjects.has(key) || this.subjects.size >= L.imagesMax) return [];
        this.subjects.add(key);
        return [{ op: "image", id: this.id("i"), subject, en: cleanPlain(op.en, L.subject) }];
      }
      case "trace": {
        const kind = traceKind(op.kind);
        if (!kind || !this.figure()) return [];
        const id = this.id("c");
        const color = TRACE_COLORS[kind];
        const ops: TableauOp[] = [{ op: "trace", id, kind, title: richToBoard(rich(op.title, L.figureTitle)), color }];
        const named = new Set<string>();
        for (const pin of list(op.pins)) {
          if (!pin || typeof pin !== "object" || named.size >= TABLEAU_LIMITS.pinsPerDrawing) continue;
          const { at, text } = pin as Record<string, unknown>;
          const point = tracePoint(kind, at);
          const label = richToBoard(rich(text, L.pin));
          if (!point || !label || named.has(point)) continue;
          named.add(point);
          ops.push({ op: "pin", ref: id, at: point, text: label, color: FIGURE_COLORS[(named.size - 1) % FIGURE_COLORS.length] });
        }
        return ops;
      }
      case "graph": {
        const graph = graphZ.safeParse(op);
        if (!graph.success || !this.figure()) return [];
        // Two curves of the same colour could not be told apart.
        const [one, two] = graph.data.curves;
        if (two && two.color === one.color) two.color = one.color === "red" ? "green" : "red";
        return [{ op: "graph", ...graph.data }];
      }
      case "tree": {
        const root = boardTexts([op.root], L.treeRoot, 1)[0];
        const branches = repairBranches(list(op.branches), { branch: L.treeBranch, leaf: L.treeLeaf });
        return root && branches.length >= TABLEAU_LIMITS.treeBranchesMin && this.figure() ? [{ op: "tree", id: this.id("d"), root, branches, color: this.figureColor() }] : [];
      }
      case "cascade": {
        const steps = boardTexts(list(op.steps), L.cascadeStep, TABLEAU_LIMITS.cascadeStepsMax);
        return steps.length >= TABLEAU_LIMITS.cascadeStepsMin && this.figure() ? [{ op: "cascade", id: this.id("d"), steps, color: this.figureColor() }] : [];
      }
      case "cycle": {
        const nodes = boardTexts(list(op.nodes), L.cycleNode, TABLEAU_LIMITS.cycleNodesMax);
        return nodes.length >= TABLEAU_LIMITS.cycleNodesMin && this.figure()
          ? [{ op: "cycle", id: this.id("d"), nodes, center: boardTexts([op.center], L.cycleCenter, 1)[0] ?? "", color: this.figureColor() }]
          : [];
      }
      default:
        return [];
    }
  }

  /** Counts one more diagram; false past the limit. */
  private figure(): boolean {
    if (this.figures >= L.figuresMax) return false;
    this.figures += 1;
    return true;
  }
}
