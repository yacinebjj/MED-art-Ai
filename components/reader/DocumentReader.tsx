"use client";

/**
 * Mode lecture: a Studio result laid out as a protected A4 document that can
 * be annotated like a notebook (pen, highlighter, eraser, pinned notes).
 *
 * - The content is the live Studio node itself, moved onto the sheet while
 *   the reader is open and put back on close: one React instance, no refetch.
 * - Nothing here produces a file: no PDF, no blob, no link. Printing is
 *   blanked by the app's print stylesheet (and by the rule below); the
 *   context menu, copy, drag, text selection and the print/save shortcuts are
 *   blocked while the reader is open, and export/share/print/save controls
 *   are hidden.
 * - Annotations are vectors in sheet units, saved per user and per document in
 *   this browser, debounced, flushed on close and when the page is hidden.
 *   The sheet is one true A4 page (794 px at 96 dpi) on every device, laid out
 *   as real sheets with a « Page X / Y » footer; phones fit it to the screen and
 *   only its scale changes, so a stroke stays where it was drawn at every zoom level.
 */

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  Eraser,
  Eye,
  EyeOff,
  GripHorizontal,
  Highlighter,
  MousePointer2,
  PenLine,
  StickyNote,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from "lucide-react";
import { useOptionalAuth } from "@/providers/AuthProvider";

type Tool = "read" | "pen" | "hl" | "eraser" | "note";
type InkTool = "pen" | "hl";

interface Stroke {
  id: string;
  tool: InkTool;
  color: string;
  size: number;
  /** Flat [x0, y0, x1, y1, …] in sheet units (CSS px of the unscaled page). */
  pts: number[];
}

interface Note {
  id: string;
  x: number;
  y: number;
  text: string;
}

interface Annotations {
  strokes: Stroke[];
  notes: Note[];
}

type Box = [number, number, number, number];

interface Sheet {
  width: number;
  padX: number;
  padTop: number;
  padBottom: number;
  eraser: number;
}

interface Actions {
  close: () => void;
  undo: () => void;
  tool: (next: Tool) => void;
  zoom: (direction: 1 | -1) => void;
  fit: () => void;
}

const EMPTY: Annotations = { strokes: [], notes: [] };
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 4;
const ZOOM_STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
const MAX_HISTORY = 60;
const MAX_STROKES = 5000;
const MAX_POINTS = 12000;
const MAX_NOTES = 200;
const MAX_NOTE_LENGTH = 2000;
const NOTE_WIDTH = 188;
const HL_OPACITY = 0.38;
const STORE_PREFIX = "medart:annot:v1";
const HEX = /^#[0-9a-f]{6}$/i;
const BLOCKED_LABEL = /t[ée]l[ée]charg|download|export|imprim|print|partag|share|enregistr|sauvegard/i;
const CONTROL_SELECTOR = 'button, a, [role="button"], [role="menuitem"]';
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"])';
const BLOCKED_KEYS = new Set(["c", "x", "a", "u"]);
const TOOL_KEYS: Record<string, Tool> = { v: "read", p: "pen", h: "hl", e: "eraser", n: "note" };

const COLORS = [
  { value: "#111827", fr: "Noir", en: "Black" },
  { value: "#2563eb", fr: "Bleu", en: "Blue" },
  { value: "#dc2626", fr: "Rouge", en: "Red" },
  { value: "#facc15", fr: "Jaune fluo", en: "Fluorescent yellow" },
  { value: "#16a34a", fr: "Vert", en: "Green" },
] as const;

const SIZES: Record<InkTool, readonly number[]> = { pen: [1.6, 2.8, 4.5], hl: [12, 18, 26] };
const DOTS: Record<InkTool, readonly number[]> = { pen: [4, 6, 9], hl: [8, 11, 15] };

const TOOLS: readonly { id: Tool; Icon: LucideIcon }[] = [
  { id: "read", Icon: MousePointer2 },
  { id: "pen", Icon: PenLine },
  { id: "hl", Icon: Highlighter },
  { id: "eraser", Icon: Eraser },
  { id: "note", Icon: StickyNote },
];

const ERASER_CURSOR =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24'%3E%3Ccircle cx='12' cy='12' r='9' fill='%23ffffff' fill-opacity='0.55' stroke='%23334155' stroke-width='1.5'/%3E%3C/svg%3E\") 12 12, cell";
const CURSORS: Record<Tool, string | undefined> = { read: undefined, pen: "crosshair", hl: "crosshair", eraser: ERASER_CURSOR, note: "copy" };

const READER_CSS = `
[data-medart-reader] .medart-paper{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
[data-medart-reader] .medart-paper img{-webkit-user-drag:none}
[data-medart-reader] .medart-paper textarea{-webkit-touch-callout:default;-webkit-user-select:text;user-select:text}
:where([data-medart-reader] .medart-paper-content) :where(p,li){line-height:1.6}
[data-medart-reader] .medart-paper-content .sticky{position:relative!important;top:auto!important}
[data-medart-reader] .medart-paper-content [data-ui]{display:none}
[data-medart-blocked]{display:none!important}
@media print{[data-medart-reader]{display:none!important}}
`;

const ICON_BUTTON =
  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-700 transition-colors hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:pointer-events-none disabled:opacity-35";
const SMALL_BUTTON =
  "flex h-8 w-8 items-center justify-center rounded-lg text-zinc-700 transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400";
const DIVIDER = "mx-1 h-6 w-px shrink-0 bg-zinc-200";

function toolClass(active: boolean): string {
  return `flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
    active ? "bg-zinc-900 text-white" : "text-zinc-700 hover:bg-zinc-100"
  }`;
}

const FR = {
  close: "Fermer la vue document",
  protectedLine: "Document protégé · copie, téléchargement et impression désactivés",
  kicker: "MedArt AI · document protégé",
  read: "Lire",
  pen: "Stylo",
  hl: "Surligneur",
  eraser: "Gomme",
  note: "Note",
  readHint: "Lire, faire défiler et utiliser le contenu (V)",
  penHint: "Stylo fin : doigt, stylet ou souris (P)",
  hlHint: "Surligneur fluo (H)",
  eraserHint: "Gomme : passe sur un trait pour l'effacer (E)",
  noteHint: "Note : touche la page pour y épingler une note (N)",
  toolbar: "Outils d'annotation",
  color: "Couleur",
  sizes: ["Trait fin", "Trait moyen", "Trait épais"],
  undo: "Annuler (Ctrl+Z)",
  hide: "Masquer les annotations",
  show: "Afficher les annotations",
  clear: "Tout effacer",
  confirm: "Confirmer ?",
  zoomIn: "Zoom avant",
  zoomOut: "Zoom arrière",
  fit: "Ajuster à la largeur",
  page: "Page",
  placeholder: "Ta note…",
  moveNote: "Déplacer la note",
  deleteNote: "Supprimer la note",
  storageFull: "Stockage du navigateur plein : annotations non conservées",
  hidden: "Annotations masquées",
};

type Labels = typeof FR;

const EN: Labels = {
  close: "Close the document view",
  protectedLine: "Protected document · copy, download and print are disabled",
  kicker: "MedArt AI · protected document",
  read: "Read",
  pen: "Pen",
  hl: "Highlighter",
  eraser: "Eraser",
  note: "Note",
  readHint: "Read, scroll and use the content (V)",
  penHint: "Fine pen: finger, stylus or mouse (P)",
  hlHint: "Fluorescent highlighter (H)",
  eraserHint: "Eraser: drag over a stroke to erase it (E)",
  noteHint: "Note: tap the page to pin a note (N)",
  toolbar: "Annotation tools",
  color: "Color",
  sizes: ["Fine stroke", "Medium stroke", "Thick stroke"],
  undo: "Undo (Ctrl+Z)",
  hide: "Hide annotations",
  show: "Show annotations",
  clear: "Clear all",
  confirm: "Confirm?",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  fit: "Fit to width",
  page: "Page",
  placeholder: "Your note…",
  moveNote: "Move the note",
  deleteNote: "Delete the note",
  storageFull: "Browser storage is full: annotations are not kept",
  hidden: "Annotations hidden",
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const r1 = (value: number) => Math.round(value * 10) / 10;

let sequence = 0;
function uid(): string {
  sequence += 1;
  return `${Date.now().toString(36)}-${sequence.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function pickSheet(): Sheet {
  const width = window.screen?.width || window.innerWidth;
  const height = window.screen?.height || window.innerHeight;
  // One true A4 sheet (794 px at 96 dpi) everywhere: phones scale it to fit, like a PDF viewer.
  return { width: 794, padX: 68, padTop: 60, padBottom: 76, eraser: Math.min(width, height) < 700 ? 22 : 9 };
}

function isEditable(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("textarea, input, select, [contenteditable='true']") !== null;
}

/** Smooth path through the points: quadratic curves between midpoints. */
function pathData(p: readonly number[]): string {
  const n = p.length >> 1;
  if (n === 0) return "";
  if (n === 1) return `M${p[0]} ${p[1]}h0.01`;
  if (n === 2) return `M${p[0]} ${p[1]}L${p[2]} ${p[3]}`;
  let d = `M${p[0]} ${p[1]}`;
  for (let i = 1; i < n - 1; i += 1) {
    const x = p[2 * i];
    const y = p[2 * i + 1];
    d += `Q${x} ${y} ${r1((x + p[2 * i + 2]) / 2)} ${r1((y + p[2 * i + 3]) / 2)}`;
  }
  return `${d}L${p[2 * n - 2]} ${p[2 * n - 1]}`;
}

function boxOf(p: readonly number[]): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i + 1 < p.length; i += 2) {
    x0 = Math.min(x0, p[i]);
    x1 = Math.max(x1, p[i]);
    y0 = Math.min(y0, p[i + 1]);
    y1 = Math.max(y1, p[i + 1]);
  }
  return [x0, y0, x1, y1];
}

function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length > 0 ? clamp(((px - ax) * dx + (py - ay) * dy) / length, 0, 1) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function strokeHit(stroke: Stroke, box: Box, x: number, y: number, radius: number): boolean {
  const pad = radius + stroke.size / 2;
  if (x < box[0] - pad || x > box[2] + pad || y < box[1] - pad || y > box[3] + pad) return false;
  const p = stroke.pts;
  if (p.length < 4) return Math.hypot(p[0] - x, p[1] - y) <= pad;
  for (let i = 0; i + 3 < p.length; i += 2) {
    if (segmentDistance(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= pad) return true;
  }
  return false;
}

function sanitize(raw: unknown): Annotations {
  if (!raw || typeof raw !== "object") return EMPTY;
  const value = raw as { strokes?: unknown; notes?: unknown };
  const strokes: Stroke[] = [];
  if (Array.isArray(value.strokes)) {
    for (const item of value.strokes.slice(0, MAX_STROKES)) {
      if (!item || typeof item !== "object") continue;
      const s = item as Partial<Stroke>;
      if (
        typeof s.id !== "string" ||
        (s.tool !== "pen" && s.tool !== "hl") ||
        typeof s.color !== "string" ||
        !HEX.test(s.color) ||
        typeof s.size !== "number" ||
        !Number.isFinite(s.size) ||
        !Array.isArray(s.pts) ||
        s.pts.length < 2 ||
        s.pts.length % 2 !== 0 ||
        !s.pts.every((n) => typeof n === "number" && Number.isFinite(n))
      ) {
        continue;
      }
      strokes.push({ id: s.id, tool: s.tool, color: s.color, size: clamp(s.size, 0.5, 40), pts: s.pts.slice(0, MAX_POINTS) });
    }
  }
  const notes: Note[] = [];
  if (Array.isArray(value.notes)) {
    for (const item of value.notes.slice(0, MAX_NOTES)) {
      if (!item || typeof item !== "object") continue;
      const n = item as Partial<Note>;
      if (typeof n.id !== "string" || typeof n.x !== "number" || typeof n.y !== "number" || typeof n.text !== "string") continue;
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      notes.push({ id: n.id, x: n.x, y: n.y, text: n.text.slice(0, MAX_NOTE_LENGTH) });
    }
  }
  return { strokes, notes };
}

function readSaved(key: string): Annotations {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? sanitize(JSON.parse(raw)) : EMPTY;
  } catch {
    return EMPTY;
  }
}

function writeSaved(key: string, value: Annotations): boolean {
  try {
    if (!value.strokes.length && !value.notes.length) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify({ v: 1, strokes: value.strokes, notes: value.notes }));
    return true;
  } catch {
    return false;
  }
}

/** Download / export / print / share / save controls, by their own label. */
function isExportControl(element: Element): boolean {
  if (element instanceof HTMLAnchorElement) {
    if (element.hasAttribute("download")) return true;
    if (/^(blob:|data:)|\.pdf($|[?#])/i.test(element.getAttribute("href") ?? "")) return true;
  }
  if (BLOCKED_LABEL.test(`${element.getAttribute("aria-label") ?? ""} ${element.getAttribute("title") ?? ""}`)) return true;
  const text = (element.textContent ?? "").trim();
  return text.length > 0 && text.length <= 48 && BLOCKED_LABEL.test(text);
}

function capturePointer(target: Element, pointerId: number): void {
  try {
    target.setPointerCapture(pointerId);
  } catch {
    // The pointer may already be gone.
  }
}

function trapFocus(event: KeyboardEvent, root: HTMLElement | null): void {
  if (!root) return;
  const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((item) => item.getClientRects().length > 0);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (!active || !root.contains(active)) {
    event.preventDefault();
    first.focus();
  } else if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

const StrokeShape = memo(function StrokeShape({ stroke }: { stroke: Stroke }) {
  const d = useMemo(() => pathData(stroke.pts), [stroke.pts]);
  return (
    <path
      d={d}
      fill="none"
      stroke={stroke.color}
      strokeWidth={stroke.size}
      strokeOpacity={stroke.tool === "hl" ? HL_OPACITY : undefined}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
});

/** Kept whole on one sheet when they fit: moved to the next sheet rather than cut. */
const KEEP_WHOLE = /^(P|H[1-6]|LI|DT|DD|TABLE|PRE|FIGURE|BLOCKQUOTE|IMG|HR|CANVAS|VIDEO|DETAILS|BUTTON)$/;

function isBlockBox(node: Element): node is HTMLElement {
  if (!(node instanceof HTMLElement)) return false;
  const style = getComputedStyle(node);
  return style.display !== "none" && style.display !== "contents" && !style.display.startsWith("inline") && style.position !== "absolute" && style.position !== "fixed";
}

/**
 * Real A4 sheets: a block that would run into a sheet's margins moves (extra margin-top) to the top of the next
 * sheet, so the gap between sheets and the « Page X / Y » footer never cover text. Plain wrappers are split block
 * by block; cards, tables, figures, paragraphs and list items move whole when they fit on one sheet. Returns the
 * undo, so the content goes back to the Studio page untouched.
 */
function paginate(root: HTMLElement | null, paper: HTMLElement | null, width: number, pageHeight: number, top: number, bottom: number): () => void {
  const moved: [HTMLElement, string][] = [];
  const restore = () => {
    for (let i = moved.length - 1; i >= 0; i -= 1) moved[i][0].style.marginTop = moved[i][1];
  };
  if (!root || !paper) return restore;
  const box = paper.getBoundingClientRect();
  if (box.width < 1) return restore;
  const scale = box.width / width;
  const room = pageHeight - top - bottom;
  const yOf = (el: Element) => (el.getBoundingClientRect().top - box.top) / scale;
  const push = (el: HTMLElement, target: number) => {
    moved.push([el, el.style.marginTop]);
    for (let pass = 0; pass < 3; pass += 1) {
      const by = target - yOf(el);
      if (!(by >= 0.5)) break;
      el.style.marginTop = `${(parseFloat(getComputedStyle(el).marginTop) || 0) + by}px`;
    }
  };
  const visit = (parent: Element, depth: number) => {
    for (const el of Array.from(parent.children)) {
      if (!isBlockBox(el)) continue;
      let y0 = yOf(el);
      let page = Math.floor(y0 / pageHeight);
      if (y0 < page * pageHeight + top - 0.5 || y0 > (page + 1) * pageHeight - bottom) {
        push(el, y0 < page * pageHeight + top - 0.5 ? page * pageHeight + top : (page + 1) * pageHeight + top);
        y0 = yOf(el);
        page = Math.floor(y0 / pageHeight);
      }
      const start = page * pageHeight + top;
      const end = (page + 1) * pageHeight - bottom;
      const height = el.getBoundingClientRect().height / scale;
      if (y0 + height <= end + 0.5) continue;
      const style = getComputedStyle(el);
      const card =
        (parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== "none") ||
        style.boxShadow !== "none" ||
        !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(style.backgroundColor);
      const stacks =
        /^(block|flow-root|list-item)$/.test(style.display) ||
        (style.display === "flex" && style.flexDirection.startsWith("column")) ||
        (style.display === "grid" && style.gridTemplateColumns.trim().split(/\s+/).length === 1);
      if (!(height <= room && (KEEP_WHOLE.test(el.tagName) || card)) && stacks && depth < 16 && Array.from(el.children).some(isBlockBox)) {
        visit(el, depth + 1);
      } else if (height <= room) {
        const prev = el.previousElementSibling;
        const head = prev instanceof HTMLElement && /^H[1-6]$/.test(prev.tagName) && yOf(prev) > start + 0.5 ? prev : el;
        push(head, (page + 1) * pageHeight + top);
      }
    }
  };
  visit(root, 0);
  return restore;
}

/** A4 sheets, painted under the content (the sheet is an isolated layer): a gap between sheets and a « Page X / Y » footer in each bottom margin. */
const PageBreaks = memo(function PageBreaks({ pages, pageHeight, label }: { pages: number; pageHeight: number; label: string }) {
  const marks: ReactElement[] = [];
  for (let page = 1; page <= pages; page += 1) {
    marks.push(
      <p
        key={`f${page}`}
        aria-hidden
        className="pointer-events-none absolute inset-x-0 text-center text-[10.5px] font-medium tabular-nums tracking-wide text-stone-400"
        style={{ top: page * pageHeight - 44, zIndex: -1 }}
      >
        {label} {page} / {pages}
      </p>
    );
    if (page < pages) {
      marks.push(
        <div
          key={`g${page}`}
          aria-hidden
          className="pointer-events-none absolute inset-x-0"
          style={{
            top: page * pageHeight - 7,
            height: 14,
            zIndex: -1,
            background: "var(--medart-gap, #e7e5e4)",
            boxShadow: "inset 0 6px 6px -6px rgba(28,25,23,0.35), inset 0 -6px 6px -6px rgba(28,25,23,0.35)",
          }}
        />
      );
    }
  }
  return <>{marks}</>;
});

const NoteCard = memo(function NoteCard({
  note,
  autoFocus,
  labels,
  onText,
  onFocus,
  onBlur,
  onRemove,
  onDragStart,
}: {
  note: Note;
  autoFocus: boolean;
  labels: Labels;
  onText: (id: string, text: string) => void;
  onFocus: () => void;
  onBlur: (id: string) => void;
  onRemove: (id: string) => void;
  onDragStart: (id: string, event: ReactPointerEvent<HTMLDivElement>) => void;
}) {
  const rows = clamp(note.text.split("\n").length + Math.floor(note.text.length / 24), 3, 14);
  return (
    <div
      className="pointer-events-auto absolute rounded-lg border border-amber-300 bg-[#fff6bf] shadow-[0_6px_18px_rgba(120,90,0,0.18)]"
      style={{ left: note.x, top: note.y, width: NOTE_WIDTH }}
    >
      <div
        className="flex h-7 cursor-grab touch-none items-center justify-between rounded-t-lg bg-amber-200/70 pl-2 pr-0.5 active:cursor-grabbing"
        onPointerDown={(event) => onDragStart(note.id, event)}
        title={labels.moveNote}
      >
        <GripHorizontal className="h-4 w-4 text-amber-700" aria-hidden />
        <button
          type="button"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onRemove(note.id)}
          aria-label={labels.deleteNote}
          title={labels.deleteNote}
          className="flex h-6 w-6 items-center justify-center rounded-md text-amber-800 hover:bg-amber-300/70"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      <textarea
        value={note.text}
        autoFocus={autoFocus}
        rows={rows}
        maxLength={MAX_NOTE_LENGTH}
        placeholder={labels.placeholder}
        aria-label={labels.note}
        onChange={(event) => onText(note.id, event.target.value)}
        onFocus={onFocus}
        onBlur={() => onBlur(note.id)}
        className="block w-full resize-none rounded-b-lg bg-transparent px-2.5 py-2 text-[16px] leading-snug text-stone-800 placeholder:text-stone-500/70 focus:outline-none"
      />
    </div>
  );
});

export interface DocumentReaderProps {
  /** The live Studio node, moved onto the sheet while the reader is open. */
  content: RefObject<HTMLDivElement>;
  /** Its home slot, where it goes back on close. */
  home: RefObject<HTMLDivElement>;
  /** Stable document id: annotations are saved under it, per user. */
  docKey: string;
  title: string;
  language: string;
  onClose: () => void;
}

export default function DocumentReader({ content, home, docKey, title, language, onClose }: DocumentReaderProps) {
  const en = language === "en";
  const t = en ? EN : FR;
  const pageWord = t.page;
  const auth = useOptionalAuth();
  const [sheet] = useState(pickSheet);
  const pageHeight = Math.round(sheet.width * Math.SQRT2);
  const storeKey = `${STORE_PREFIX}:${auth?.user?.id ?? "anon"}:${docKey}:${sheet.width}a4`;

  const rootRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const livePathRef = useRef<SVGPathElement>(null);
  const zoomLabelRef = useRef<HTMLSpanElement>(null);

  const [ann, setAnn] = useState<Annotations>(() => readSaved(storeKey));
  const [canUndo, setCanUndo] = useState(false);
  const [pages, setPages] = useState(1);
  const [tool, setTool] = useState<Tool>("read");
  const [hidden, setHidden] = useState(false);
  const [penColor, setPenColor] = useState<string>(COLORS[0].value);
  const [hlColor, setHlColor] = useState<string>(COLORS[3].value);
  const [penSize, setPenSize] = useState(0);
  const [hlSize, setHlSize] = useState(1);
  const [confirmClear, setConfirmClear] = useState(false);
  const [focusNoteId, setFocusNoteId] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);

  const annRef = useRef(ann);
  const historyRef = useRef<Annotations[]>([]);
  const keyRef = useRef(storeKey);
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<number | undefined>(undefined);
  const clearTimerRef = useRef<number | undefined>(undefined);
  const zoomRef = useRef(1);
  const scaleRef = useRef(1);
  const pagesRef = useRef(1);
  const paperHeightRef = useRef(pageHeight);
  const inkRef = useRef({ tool, hidden, penColor, hlColor, penSize, hlSize });
  const actionsRef = useRef<Actions | null>(null);
  const liveRef = useRef<{ stroke: Stroke; pointerId: number; pointerType: string } | null>(null);
  const liveFrameRef = useRef(0);
  const touchesRef = useRef(new Set<number>());
  const blockTouchRef = useRef(false);
  const penSeenRef = useRef(false);
  const panRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const eraseRef = useRef<{ pointerId: number; x: number; y: number; before: Annotations; changed: boolean } | null>(null);
  const boxesRef = useRef(new WeakMap<Stroke, Box>());
  const noteEditRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    inkRef.current = { tool, hidden, penColor, hlColor, penSize, hlSize };
  });

  /* ---------------------------------------------------------------- saving */

  const flush = useCallback(() => {
    if (saveTimerRef.current !== undefined) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = undefined;
    }
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    setSaveFailed(!writeSaved(keyRef.current, annRef.current));
  }, []);

  const scheduleSave = useCallback(() => {
    dirtyRef.current = true;
    if (saveTimerRef.current !== undefined) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(flush, 400);
  }, [flush]);

  const remember = useCallback((snapshot: Annotations) => {
    const history = historyRef.current;
    history.push(snapshot);
    if (history.length > MAX_HISTORY) history.shift();
    setCanUndo(true);
  }, []);

  const commit = useCallback(
    (next: Annotations, snapshot: Annotations | null) => {
      if (snapshot) remember(snapshot);
      annRef.current = next;
      setAnn(next);
      scheduleSave();
    },
    [remember, scheduleSave]
  );

  const undo = useCallback(() => {
    const previous = historyRef.current.pop();
    if (!previous) return;
    annRef.current = previous;
    setAnn(previous);
    setCanUndo(historyRef.current.length > 0);
    scheduleSave();
  }, [scheduleSave]);

  // The account resolves after the first paint: load that user's annotations.
  useEffect(() => {
    if (keyRef.current === storeKey) return;
    flush();
    keyRef.current = storeKey;
    const loaded = readSaved(storeKey);
    historyRef.current = [];
    annRef.current = loaded;
    setAnn(loaded);
    setCanUndo(false);
  }, [storeKey, flush]);

  useEffect(() => {
    const onPageHide = () => flush();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
      if (clearTimerRef.current !== undefined) window.clearTimeout(clearTimerRef.current);
      if (liveFrameRef.current) window.cancelAnimationFrame(liveFrameRef.current);
    };
  }, [flush]);

  /* ------------------------------------------------- content and light paper */

  // Move the live Studio node onto the sheet, and back home on close (with
  // the scroll positions of its old ancestors, which collapse meanwhile).
  useLayoutEffect(() => {
    const node = content.current;
    const back = home.current;
    const slot = slotRef.current;
    if (!node || !back || !slot) return;
    const scrolled: [Element, number][] = [];
    for (let element = back.parentElement; element; element = element.parentElement) {
      if (element.scrollTop > 0) scrolled.push([element, element.scrollTop]);
    }
    slot.appendChild(node);
    return () => {
      back.appendChild(node);
      for (const [element, top] of scrolled) element.scrollTop = top;
    };
  }, [content, home]);

  // Paper is always light: the content renders its light theme while open.
  useLayoutEffect(() => {
    const html = document.documentElement;
    const wasDark = html.classList.contains("dark");
    const hadLight = html.classList.contains("light");
    const previousScheme = html.style.colorScheme;
    const previousOverflow = html.style.overflow;
    if (wasDark) html.classList.remove("dark");
    html.style.colorScheme = "light";
    html.style.overflow = "hidden";
    return () => {
      html.style.colorScheme = previousScheme;
      html.style.overflow = previousOverflow;
      // Dark again, unless the student switched to the light theme meanwhile.
      if (wasDark && (hadLight || !html.classList.contains("light"))) html.classList.add("dark");
    };
  }, []);

  /* ------------------------------------------------------- layout and zoom */

  const layout = useCallback(() => {
    const scroller = scrollerRef.current;
    const track = trackRef.current;
    const frame = frameRef.current;
    const paper = paperRef.current;
    if (!scroller || !track || !frame || !paper) return;
    const gutter = scroller.clientWidth < 640 ? 10 : 28;
    track.style.paddingLeft = `${gutter}px`;
    track.style.paddingRight = `${gutter}px`;
    const fit = clamp((scroller.clientWidth - gutter * 2) / sheet.width, 0.25, 1);
    const k = fit * zoomRef.current;
    scaleRef.current = k;
    frame.style.width = `${sheet.width * k}px`;
    frame.style.height = `${paperHeightRef.current * k}px`;
    paper.style.transform = Math.abs(k - 1) < 0.001 ? "none" : `scale(${k})`;
    if (zoomLabelRef.current) zoomLabelRef.current.textContent = `${Math.round(zoomRef.current * 100)} %`;
  }, [sheet.width]);

  const toPaper = useCallback(
    (clientX: number, clientY: number): [number, number] => {
      const paper = paperRef.current;
      if (!paper) return [0, 0];
      const rect = paper.getBoundingClientRect();
      const k = rect.width / sheet.width || 1;
      return [(clientX - rect.left) / k, (clientY - rect.top) / k];
    },
    [sheet.width]
  );

  /** Zoom keeping a sheet point (by default the one under the given screen point) in place. */
  const zoomAround = useCallback(
    (zoom: number, clientX?: number, clientY?: number, anchor?: readonly [number, number]) => {
      const scroller = scrollerRef.current;
      const frame = frameRef.current;
      if (!scroller || !frame) return;
      const rect = scroller.getBoundingClientRect();
      const cx = clientX === undefined ? scroller.clientWidth / 2 : clientX - rect.left;
      const cy = clientY === undefined ? scroller.clientHeight / 2 : clientY - rect.top;
      const k0 = scaleRef.current;
      const ax = anchor ? anchor[0] : (scroller.scrollLeft + cx - frame.offsetLeft) / k0;
      const ay = anchor ? anchor[1] : (scroller.scrollTop + cy - frame.offsetTop) / k0;
      zoomRef.current = clamp(zoom, ZOOM_MIN, ZOOM_MAX);
      layout();
      const k = scaleRef.current;
      scroller.scrollLeft = frame.offsetLeft + ax * k - cx;
      scroller.scrollTop = frame.offsetTop + ay * k - cy;
    },
    [layout]
  );

  const stepZoom = useCallback(
    (direction: 1 | -1) => {
      const zoom = zoomRef.current;
      const next =
        direction > 0
          ? ZOOM_STEPS.find((step) => step > zoom + 0.001) ?? ZOOM_MAX
          : [...ZOOM_STEPS].reverse().find((step) => step < zoom - 0.001) ?? ZOOM_MIN;
      zoomAround(next);
    },
    [zoomAround]
  );

  const fitWidth = useCallback(() => zoomAround(1), [zoomAround]);

  // Page count follows the content height; the scale follows the window.
  useLayoutEffect(() => {
    const inner = innerRef.current;
    const scroller = scrollerRef.current;
    if (!inner || !scroller) return;
    let frameId = 0;
    let restore = () => {};
    let settled = -1;
    // The gaps between sheets take the viewer's own background colour.
    let gap = "";
    for (let node: HTMLElement | null = scroller; node && !gap; node = node.parentElement) {
      const color = getComputedStyle(node).backgroundColor;
      if (color && color !== "transparent" && color !== "rgba(0, 0, 0, 0)") gap = color;
    }
    paperRef.current?.style.setProperty("--medart-gap", gap || "#e7e5e4");
    const measure = () => {
      frameId = 0;
      // Paginate again only when the content itself changed size (never in response to our own pushes).
      if (inner.offsetHeight !== settled) {
        restore();
        restore = paginate(slotRef.current, paperRef.current, sheet.width, pageHeight, sheet.padTop, sheet.padBottom);
        settled = inner.offsetHeight;
      }
      const count = Math.max(1, Math.ceil((inner.offsetHeight + 1) / pageHeight));
      paperHeightRef.current = count * pageHeight;
      if (count !== pagesRef.current) {
        pagesRef.current = count;
        setPages(count);
      }
      layout();
    };
    const schedule = () => {
      if (!frameId) frameId = window.requestAnimationFrame(measure);
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    observer?.observe(inner);
    observer?.observe(scroller);
    window.addEventListener("resize", schedule);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      if (frameId) window.cancelAnimationFrame(frameId);
      restore();
    };
  }, [layout, pageHeight, sheet]);

  // Pinch (two fingers, every tool), Ctrl/⌘ + wheel and trackpad pinch.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let pinch: { d0: number; z0: number; anchor: [number, number] } | null = null;
    let pending: { zoom: number; x: number; y: number } | null = null;
    let frameId = 0;
    let gestureStart = 1;
    const apply = () => {
      frameId = 0;
      if (pinch && pending) zoomAround(pending.zoom, pending.x, pending.y, pinch.anchor);
    };
    const measure = (event: TouchEvent) => {
      const a = event.touches[0];
      const b = event.touches[1];
      return {
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2,
        d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      };
    };
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      const m = measure(event);
      pinch = { d0: Math.max(m.d, 1), z0: zoomRef.current, anchor: toPaper(m.x, m.y) };
      if (event.cancelable) event.preventDefault();
    };
    const onTouchMove = (event: TouchEvent) => {
      if (!pinch || event.touches.length < 2) return;
      if (event.cancelable) event.preventDefault();
      const m = measure(event);
      pending = { zoom: pinch.z0 * (m.d / pinch.d0), x: m.x, y: m.y };
      if (!frameId) frameId = window.requestAnimationFrame(apply);
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) {
        pinch = null;
        pending = null;
      }
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomAround(zoomRef.current * Math.exp(-clamp(event.deltaY, -60, 60) * 0.0075), event.clientX, event.clientY);
    };
    // Safari's own gesture events would otherwise zoom the whole page.
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      gestureStart = zoomRef.current;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      if (pinch) return;
      const gesture = event as Event & { scale?: number; clientX?: number; clientY?: number };
      if (typeof gesture.scale === "number") zoomAround(gestureStart * gesture.scale, gesture.clientX, gesture.clientY);
    };
    scroller.addEventListener("touchstart", onTouchStart, { passive: false });
    scroller.addEventListener("touchmove", onTouchMove, { passive: false });
    scroller.addEventListener("touchend", onTouchEnd);
    scroller.addEventListener("touchcancel", onTouchEnd);
    scroller.addEventListener("wheel", onWheel, { passive: false });
    scroller.addEventListener("gesturestart", onGestureStart);
    scroller.addEventListener("gesturechange", onGestureChange);
    return () => {
      scroller.removeEventListener("touchstart", onTouchStart);
      scroller.removeEventListener("touchmove", onTouchMove);
      scroller.removeEventListener("touchend", onTouchEnd);
      scroller.removeEventListener("touchcancel", onTouchEnd);
      scroller.removeEventListener("wheel", onWheel);
      scroller.removeEventListener("gesturestart", onGestureStart);
      scroller.removeEventListener("gesturechange", onGestureChange);
      if (frameId) window.cancelAnimationFrame(frameId);
    };
  }, [toPaper, zoomAround]);

  /* ------------------------------------------------------------ protection */

  useEffect(() => {
    const block = (event: Event) => {
      if (!isEditable(event.target)) event.preventDefault();
    };
    const types = ["contextmenu", "copy", "cut", "dragstart", "selectstart"];
    for (const type of types) document.addEventListener(type, block, true);
    return () => {
      for (const type of types) document.removeEventListener(type, block, true);
    };
  }, []);

  // Hide every download / export / print / share / save control while open,
  // including those a content menu renders later in a portal.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const marked: Element[] = [];
    const scan = (node: Element) => {
      const found: Element[] = node.matches(CONTROL_SELECTOR) ? [node] : [];
      node.querySelectorAll(CONTROL_SELECTOR).forEach((element) => found.push(element));
      for (const element of found) {
        if (element.hasAttribute("data-medart-blocked") || element.closest("[data-medart-reader-ui]")) continue;
        if (!isExportControl(element)) continue;
        element.setAttribute("data-medart-blocked", "");
        marked.push(element);
      }
    };
    scan(root);
    const observer =
      typeof MutationObserver === "function"
        ? new MutationObserver((records) => {
            for (const record of records) {
              record.addedNodes.forEach((node) => {
                if (node instanceof Element) scan(node);
              });
            }
          })
        : null;
    observer?.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer?.disconnect();
      for (const element of marked) element.removeAttribute("data-medart-blocked");
    };
  }, []);

  /* --------------------------------------------------------------- drawing */

  const drawLive = useCallback(() => {
    liveFrameRef.current = 0;
    const live = liveRef.current;
    livePathRef.current?.setAttribute("d", live ? pathData(live.stroke.pts) : "");
  }, []);

  const scheduleLive = useCallback(() => {
    if (!liveFrameRef.current) liveFrameRef.current = window.requestAnimationFrame(drawLive);
  }, [drawLive]);

  const cancelLive = useCallback(() => {
    liveRef.current = null;
    livePathRef.current?.setAttribute("d", "");
  }, []);

  const finishStroke = useCallback(() => {
    const live = liveRef.current;
    liveRef.current = null;
    livePathRef.current?.setAttribute("d", "");
    if (!live) return;
    const current = annRef.current;
    if (current.strokes.length >= MAX_STROKES) return;
    commit({ ...current, strokes: [...current.strokes, live.stroke] }, current);
  }, [commit]);

  const eraseSegment = useCallback(
    (x0: number, y0: number, x1: number, y1: number) => {
      const state = eraseRef.current;
      const current = annRef.current;
      if (!state || !current.strokes.length) return;
      const radius = sheet.eraser;
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (radius * 0.75)));
      const boxes = boxesRef.current;
      const hit = new Set<string>();
      for (const stroke of current.strokes) {
        let box = boxes.get(stroke);
        if (!box) {
          box = boxOf(stroke.pts);
          boxes.set(stroke, box);
        }
        const pad = radius + stroke.size / 2;
        if (Math.max(x0, x1) < box[0] - pad || Math.min(x0, x1) > box[2] + pad || Math.max(y0, y1) < box[1] - pad || Math.min(y0, y1) > box[3] + pad) {
          continue;
        }
        for (let i = 0; i <= steps; i += 1) {
          if (strokeHit(stroke, box, x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, radius)) {
            hit.add(stroke.id);
            break;
          }
        }
      }
      if (!hit.size) return;
      state.changed = true;
      const next = { ...current, strokes: current.strokes.filter((stroke) => !hit.has(stroke.id)) };
      annRef.current = next;
      setAnn(next);
    },
    [sheet.eraser]
  );

  const finishErase = useCallback(() => {
    const state = eraseRef.current;
    eraseRef.current = null;
    if (!state || !state.changed) return;
    remember(state.before);
    scheduleSave();
  }, [remember, scheduleSave]);

  const selectTool = useCallback((next: Tool) => {
    setTool(next);
    if (next !== "read") setHidden(false);
  }, []);

  const addNote = useCallback(
    (x: number, y: number) => {
      const current = annRef.current;
      if (current.notes.length >= MAX_NOTES) return;
      const note: Note = {
        id: uid(),
        x: r1(clamp(x - 14, 0, sheet.width - NOTE_WIDTH)),
        y: r1(clamp(y - 14, 0, paperHeightRef.current - 64)),
        text: "",
      };
      commit({ ...current, notes: [...current.notes, note] }, current);
      setFocusNoteId(note.id);
      setTool("read");
    },
    [commit, sheet.width]
  );

  const startStroke = (pointerId: number, pointerType: string, x: number, y: number) => {
    const ink = inkRef.current;
    const kind: InkTool = ink.tool === "hl" ? "hl" : "pen";
    const sizes = SIZES[kind];
    const stroke: Stroke = {
      id: uid(),
      tool: kind,
      color: kind === "hl" ? ink.hlColor : ink.penColor,
      size: sizes[kind === "hl" ? ink.hlSize : ink.penSize] ?? sizes[1],
      pts: [r1(x), r1(y)],
    };
    liveRef.current = { stroke, pointerId, pointerType };
    const path = livePathRef.current;
    if (path) {
      path.setAttribute("stroke", stroke.color);
      path.setAttribute("stroke-width", String(stroke.size));
      path.setAttribute("stroke-opacity", kind === "hl" ? String(HL_OPACITY) : "1");
      path.style.mixBlendMode = kind === "hl" ? "multiply" : "normal";
    }
    scheduleLive();
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    const ink = inkRef.current;
    if (ink.hidden || ink.tool === "read") return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (event.pointerType === "touch") {
      if (event.isPrimary) {
        touchesRef.current.clear();
        blockTouchRef.current = false;
      }
      touchesRef.current.add(event.pointerId);
      capturePointer(event.currentTarget, event.pointerId);
      if (touchesRef.current.size > 1 || blockTouchRef.current) {
        // A second finger makes it a pinch / scroll (touch listeners), not ink.
        blockTouchRef.current = true;
        if (liveRef.current?.pointerType === "touch") cancelLive();
        if (eraseRef.current) finishErase();
        panRef.current = null;
        return;
      }
      if (penSeenRef.current) {
        // A stylus is in use: the finger scrolls, only the stylus writes.
        panRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
        return;
      }
    } else if (event.pointerType === "pen") {
      penSeenRef.current = true;
      panRef.current = null;
      if (liveRef.current?.pointerType === "touch") cancelLive();
    }
    if (liveRef.current || eraseRef.current) return;
    event.preventDefault();
    capturePointer(event.currentTarget, event.pointerId);
    const [x, y] = toPaper(event.clientX, event.clientY);
    if (ink.tool === "note") {
      addNote(x, y);
      return;
    }
    if (ink.tool === "eraser") {
      eraseRef.current = { pointerId: event.pointerId, x, y, before: annRef.current, changed: false };
      eraseSegment(x, y, x, y);
      return;
    }
    startStroke(event.pointerId, event.pointerType, x, y);
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const pan = panRef.current;
    if (pan && pan.pointerId === event.pointerId) {
      const scroller = scrollerRef.current;
      if (scroller) {
        scroller.scrollLeft -= event.clientX - pan.x;
        scroller.scrollTop -= event.clientY - pan.y;
      }
      pan.x = event.clientX;
      pan.y = event.clientY;
      return;
    }
    const live = liveRef.current;
    if (live && live.pointerId === event.pointerId) {
      const paper = paperRef.current;
      if (!paper) return;
      const rect = paper.getBoundingClientRect();
      const k = rect.width / sheet.width || 1;
      const native = event.nativeEvent;
      const coalesced = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : [];
      const pts = live.stroke.pts;
      const minStep = 0.75 / k;
      for (const point of coalesced.length ? coalesced : [native]) {
        if (pts.length >= MAX_POINTS) break;
        const x = (point.clientX - rect.left) / k;
        const y = (point.clientY - rect.top) / k;
        if (Math.abs(x - pts[pts.length - 2]) + Math.abs(y - pts[pts.length - 1]) < minStep) continue;
        pts.push(r1(x), r1(y));
      }
      scheduleLive();
      return;
    }
    const erase = eraseRef.current;
    if (erase && erase.pointerId === event.pointerId) {
      const [x, y] = toPaper(event.clientX, event.clientY);
      eraseSegment(erase.x, erase.y, x, y);
      erase.x = x;
      erase.y = y;
    }
  };

  const endPointer = (event: ReactPointerEvent<SVGSVGElement>, cancelled: boolean) => {
    if (event.pointerType === "touch") {
      touchesRef.current.delete(event.pointerId);
      if (touchesRef.current.size === 0) blockTouchRef.current = false;
    }
    if (panRef.current?.pointerId === event.pointerId) {
      panRef.current = null;
      return;
    }
    if (liveRef.current?.pointerId === event.pointerId) {
      if (cancelled) cancelLive();
      else finishStroke();
      return;
    }
    if (eraseRef.current?.pointerId === event.pointerId) finishErase();
  };

  /* ----------------------------------------------------------------- notes */

  const onNoteText = useCallback(
    (id: string, text: string) => {
      const current = annRef.current;
      const first = noteEditRef.current !== id;
      noteEditRef.current = id;
      commit(
        { ...current, notes: current.notes.map((note) => (note.id === id ? { ...note, text: text.slice(0, MAX_NOTE_LENGTH) } : note)) },
        first ? current : null
      );
    },
    [commit]
  );

  const onNoteFocus = useCallback(() => {
    noteEditRef.current = null;
  }, []);

  const onNoteBlur = useCallback(
    (id: string) => {
      noteEditRef.current = null;
      const current = annRef.current;
      const note = current.notes.find((item) => item.id === id);
      if (!note || note.text.trim()) return;
      // A note left empty goes away; untouched, its creation leaves no undo step.
      const history = historyRef.current;
      const last = history[history.length - 1];
      if (last && !last.notes.some((item) => item.id === id)) {
        history.pop();
        setCanUndo(history.length > 0);
      }
      commit({ ...current, notes: current.notes.filter((item) => item.id !== id) }, null);
    },
    [commit]
  );

  const removeNote = useCallback(
    (id: string) => {
      const current = annRef.current;
      if (!current.notes.some((note) => note.id === id)) return;
      commit({ ...current, notes: current.notes.filter((note) => note.id !== id) }, current);
    },
    [commit]
  );

  const onNoteDragStart = useCallback(
    (id: string, event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const note = annRef.current.notes.find((item) => item.id === id);
      if (!note) return;
      event.preventDefault();
      event.stopPropagation();
      const target = event.currentTarget;
      capturePointer(target, event.pointerId);
      const start = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, nx: note.x, ny: note.y, before: annRef.current };
      const k = scaleRef.current || 1;
      let moved = false;
      const onMove = (move: PointerEvent) => {
        if (move.pointerId !== start.pointerId) return;
        moved = true;
        const x = r1(clamp(start.nx + (move.clientX - start.x) / k, 0, sheet.width - NOTE_WIDTH));
        const y = r1(clamp(start.ny + (move.clientY - start.y) / k, 0, paperHeightRef.current - 40));
        const current = annRef.current;
        const next = { ...current, notes: current.notes.map((item) => (item.id === id ? { ...item, x, y } : item)) };
        annRef.current = next;
        setAnn(next);
      };
      const onEnd = (end: PointerEvent) => {
        if (end.pointerId !== start.pointerId) return;
        target.removeEventListener("pointermove", onMove);
        target.removeEventListener("pointerup", onEnd);
        target.removeEventListener("pointercancel", onEnd);
        if (!moved) return;
        remember(start.before);
        scheduleSave();
      };
      target.addEventListener("pointermove", onMove);
      target.addEventListener("pointerup", onEnd);
      target.addEventListener("pointercancel", onEnd);
    },
    [remember, scheduleSave, sheet.width]
  );

  /* ------------------------------------------------------- keyboard, focus */

  useLayoutEffect(() => {
    actionsRef.current = { close: onClose, undo, tool: selectTool, zoom: stepZoom, fit: fitWidth };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const actions = actionsRef.current;
      if (!actions) return;
      const editable = isEditable(event.target);
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (editable && event.target instanceof HTMLElement) event.target.blur();
        else actions.close();
        return;
      }
      if (event.key === "Tab") {
        trapFocus(event, rootRef.current);
        return;
      }
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (!editable && key === "z" && !event.shiftKey) {
          event.preventDefault();
          event.stopPropagation();
          actions.undo();
          return;
        }
        if (key === "p" || key === "s" || (!editable && BLOCKED_KEYS.has(key))) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (key === "=" || key === "+" || key === "-" || key === "0") {
          event.preventDefault();
          event.stopPropagation();
          if (key === "0") actions.fit();
          else actions.zoom(key === "-" ? -1 : 1);
          return;
        }
        // The app's own shortcuts (palette, zen, theme) stay behind the reader.
        if (!editable) event.stopPropagation();
        return;
      }
      if (editable || event.altKey) return;
      const next = TOOL_KEYS[key];
      if (next) {
        event.preventDefault();
        event.stopPropagation();
        actions.tool(next);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, []);

  /* ---------------------------------------------------------------- render */

  const onClear = () => {
    const current = annRef.current;
    if (!current.strokes.length && !current.notes.length) return;
    if (clearTimerRef.current !== undefined) window.clearTimeout(clearTimerRef.current);
    if (!confirmClear) {
      setConfirmClear(true);
      clearTimerRef.current = window.setTimeout(() => setConfirmClear(false), 3000);
      return;
    }
    clearTimerRef.current = undefined;
    setConfirmClear(false);
    commit(EMPTY, current);
  };

  const toggleHidden = () => {
    if (!hidden) setTool("read");
    setHidden(!hidden);
  };

  const highlights = useMemo(() => ann.strokes.filter((stroke) => stroke.tool === "hl"), [ann.strokes]);
  const inks = useMemo(() => ann.strokes.filter((stroke) => stroke.tool === "pen"), [ann.strokes]);
  const inkTool: InkTool | null = tool === "pen" || tool === "hl" ? tool : null;
  const activeColor = inkTool === "hl" ? hlColor : penColor;
  const activeSize = inkTool === "hl" ? hlSize : penSize;
  const drawing = !hidden && tool !== "read";
  const hasAnnotations = ann.strokes.length > 0 || ann.notes.length > 0;
  const hints: Record<Tool, string> = { read: t.readHint, pen: t.penHint, hl: t.hlHint, eraser: t.eraserHint, note: t.noteHint };
  const paperHeight = pages * pageHeight;

  return createPortal(
    <div
      ref={rootRef}
      data-medart-reader=""
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[9000] flex flex-col bg-[#e8e5de] text-zinc-900"
      style={{ colorScheme: "light" }}
    >
      <style>{READER_CSS}</style>
      <header
        data-medart-reader-ui=""
        className="shrink-0 border-b border-zinc-200 bg-white shadow-[0_1px_8px_rgba(0,0,0,0.06)]"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="flex h-12 items-center gap-2 px-2 sm:px-4">
          <button ref={closeRef} type="button" onClick={onClose} aria-label={t.close} title={t.close} className={ICON_BUTTON}>
            <X className="h-5 w-5" aria-hidden />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold leading-tight text-zinc-900">{title}</p>
            <p className="truncate text-[11px] leading-tight text-zinc-500">{t.protectedLine}</p>
          </div>
          <div className="flex shrink-0 items-center rounded-xl bg-zinc-100 p-0.5">
            <button type="button" onClick={() => stepZoom(-1)} aria-label={t.zoomOut} title={t.zoomOut} className={SMALL_BUTTON}>
              <ZoomOut className="h-4 w-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={fitWidth}
              aria-label={t.fit}
              title={t.fit}
              className="h-8 min-w-[3.4rem] rounded-lg px-1 text-xs font-semibold tabular-nums text-zinc-700 transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
            >
              <span ref={zoomLabelRef} />
            </button>
            <button type="button" onClick={() => stepZoom(1)} aria-label={t.zoomIn} title={t.zoomIn} className={SMALL_BUTTON}>
              <ZoomIn className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>
        <div
          role="toolbar"
          aria-label={t.toolbar}
          className="flex items-center gap-1 overflow-x-auto px-2 pb-2 [scrollbar-width:none] sm:justify-center sm:px-4 [&::-webkit-scrollbar]:hidden"
        >
          {TOOLS.map(({ id, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => selectTool(id)}
              aria-pressed={tool === id}
              aria-label={hints[id]}
              title={hints[id]}
              className={toolClass(tool === id)}
            >
              <Icon className="h-4 w-4" aria-hidden />
              <span className="hidden sm:inline">{t[id]}</span>
            </button>
          ))}
          {inkTool ? (
            <>
              <span aria-hidden className={DIVIDER} />
              {COLORS.map((color) => (
                <button
                  key={color.value}
                  type="button"
                  onClick={() => (inkTool === "hl" ? setHlColor(color.value) : setPenColor(color.value))}
                  aria-pressed={activeColor === color.value}
                  aria-label={`${t.color} : ${en ? color.en : color.fr}`}
                  title={en ? color.en : color.fr}
                  className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-zinc-100"
                >
                  <span
                    className={`block h-5 w-5 rounded-full border border-black/10 ${activeColor === color.value ? "ring-2 ring-zinc-900 ring-offset-2" : ""}`}
                    style={{ background: color.value }}
                  />
                </button>
              ))}
              <span aria-hidden className={DIVIDER} />
              {SIZES[inkTool].map((size, index) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => (inkTool === "hl" ? setHlSize(index) : setPenSize(index))}
                  aria-pressed={activeSize === index}
                  aria-label={t.sizes[index]}
                  title={t.sizes[index]}
                  className={`flex h-9 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                    activeSize === index ? "bg-zinc-200" : "hover:bg-zinc-100"
                  }`}
                >
                  <span
                    className="block rounded-full"
                    style={{ width: DOTS[inkTool][index], height: DOTS[inkTool][index], background: activeColor, opacity: inkTool === "hl" ? 0.6 : 1 }}
                  />
                </button>
              ))}
            </>
          ) : null}
          <span aria-hidden className={DIVIDER} />
          <button type="button" onClick={undo} disabled={!canUndo} aria-label={t.undo} title={t.undo} className={ICON_BUTTON}>
            <Undo2 className="h-4 w-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={toggleHidden}
            aria-pressed={hidden}
            aria-label={hidden ? t.show : t.hide}
            title={hidden ? t.show : t.hide}
            className={ICON_BUTTON}
          >
            {hidden ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={!hasAnnotations}
            aria-label={confirmClear ? t.confirm : t.clear}
            title={t.clear}
            className={
              confirmClear
                ? "flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-red-600 px-2.5 text-xs font-semibold text-white"
                : ICON_BUTTON
            }
          >
            <Trash2 className="h-4 w-4" aria-hidden />
            {confirmClear ? <span>{t.confirm}</span> : null}
          </button>
          {hidden ? <span className="shrink-0 pl-1 text-[11px] font-medium text-zinc-500">{t.hidden}</span> : null}
          {saveFailed ? <span className="shrink-0 pl-1 text-[11px] font-medium text-amber-700">{t.storageFull}</span> : null}
        </div>
      </header>
      <div
        ref={scrollerRef}
        className="relative min-h-0 flex-1 overflow-auto overscroll-contain"
        style={{ touchAction: "pan-x pan-y" }}
      >
        <div
          ref={trackRef}
          className="flex min-w-full justify-center"
          style={{ width: "max-content", paddingTop: 20, paddingBottom: "calc(56px + env(safe-area-inset-bottom))" }}
        >
          <div ref={frameRef} className="relative shrink-0">
            <div
              ref={paperRef}
              className="medart-paper absolute left-0 top-0 overflow-hidden rounded-[2px] bg-[#fffdf8] text-stone-900"
              style={{
                width: sheet.width,
                height: paperHeight,
                transformOrigin: "0 0",
                isolation: "isolate",
                boxShadow: "0 1px 2px rgba(28,25,23,0.10), 0 10px 30px rgba(28,25,23,0.12)",
              }}
            >
              <div ref={innerRef} style={{ padding: `${sheet.padTop}px ${sheet.padX}px ${sheet.padBottom}px` }}>
                <div className="mb-6 border-b border-stone-300/70 pb-4">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-stone-500">{t.kicker}</p>
                  <h1 className="mt-1.5 font-serif text-[22px] font-bold leading-snug text-stone-900">{title}</h1>
                </div>
                <div ref={slotRef} className="medart-paper-content" />
              </div>
              <PageBreaks pages={pages} pageHeight={pageHeight} label={pageWord} />
              <svg
                aria-hidden
                className="absolute left-0 top-0"
                width={sheet.width}
                height={paperHeight}
                style={{
                  zIndex: 20,
                  pointerEvents: drawing ? "auto" : "none",
                  touchAction: drawing ? "none" : "auto",
                  cursor: drawing ? CURSORS[tool] : undefined,
                  visibility: hidden ? "hidden" : "visible",
                }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={(event) => endPointer(event, false)}
                onPointerCancel={(event) => endPointer(event, true)}
              >
                <g style={{ mixBlendMode: "multiply" }}>
                  {highlights.map((stroke) => (
                    <StrokeShape key={stroke.id} stroke={stroke} />
                  ))}
                </g>
                <g>
                  {inks.map((stroke) => (
                    <StrokeShape key={stroke.id} stroke={stroke} />
                  ))}
                </g>
                <path ref={livePathRef} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <div
                data-medart-reader-ui=""
                className="pointer-events-none absolute inset-0"
                style={{ zIndex: 21, visibility: hidden ? "hidden" : "visible" }}
              >
                {ann.notes.map((note) => (
                  <NoteCard
                    key={note.id}
                    note={note}
                    autoFocus={note.id === focusNoteId}
                    labels={t}
                    onText={onNoteText}
                    onFocus={onNoteFocus}
                    onBlur={onNoteBlur}
                    onRemove={removeNote}
                    onDragStart={onNoteDragStart}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
