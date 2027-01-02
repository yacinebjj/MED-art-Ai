/** One highlight of a student, as their account keeps it (lib/reading/highlight-store.ts). Read by the browser and by the server. */

export const HIGHLIGHT_COLOR_IDS = ["yellow", "green", "red", "blue"] as const;
export type HighlightColorId = (typeof HIGHLIGHT_COLOR_IDS)[number];

export function isHighlightColorId(value: unknown): value is HighlightColorId {
  return typeof value === "string" && (HIGHLIGHT_COLOR_IDS as readonly string[]).includes(value);
}

export interface ReadingHighlight {
  id: string;
  color: HighlightColorId;
  /** Exact highlighted text, and where it was — see lib/reading/anchor-match.ts. */
  text: string;
  start: number;
  end: number;
  prefix: string;
  suffix: string;
  createdAt: number;
}

/** A highlight longer than this is not saved (a whole chapter selected by accident). */
export const MAX_HIGHLIGHT_CHARS = 4000;
/** Highlights one lesson holds: past that, a new one is refused and the student is told — none is ever dropped to make room. */
export const MAX_HIGHLIGHTS_PER_SURFACE = 1000;

/** The sync namespaces that hold highlights: one per reading surface (lib/reading/keys.ts). */
export const HIGHLIGHT_NAMESPACE_PREFIX = "hl:";

export function highlightNamespace(surfaceKey: string): string {
  return `${HIGHLIGHT_NAMESPACE_PREFIX}${surfaceKey}`;
}

export function isReadingHighlight(value: unknown): value is ReadingHighlight {
  if (!value || typeof value !== "object") return false;
  const h = value as Record<string, unknown>;
  return (
    typeof h.id === "string" &&
    h.id.length > 0 &&
    h.id.length <= 64 &&
    isHighlightColorId(h.color) &&
    typeof h.text === "string" &&
    h.text.length > 0 &&
    h.text.length <= MAX_HIGHLIGHT_CHARS &&
    typeof h.start === "number" &&
    Number.isInteger(h.start) &&
    h.start >= 0 &&
    typeof h.end === "number" &&
    Number.isInteger(h.end) &&
    h.end > h.start &&
    typeof h.prefix === "string" &&
    h.prefix.length <= 64 &&
    typeof h.suffix === "string" &&
    h.suffix.length <= 64 &&
    typeof h.createdAt === "number" &&
    Number.isFinite(h.createdAt)
  );
}
