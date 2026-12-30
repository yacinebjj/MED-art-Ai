/**
 * What the other pieces of a course explain, as its own titles say it.
 *
 * The pieces of an Explication are written at the same time, each one without
 * seeing the others (lib/studio-explication-delta.ts). They are told which
 * terms the student has already met (lib/explication-terms.ts), but not which
 * subjects belong to another piece: the mechanisms announced the treatment,
 * and the treatment told the mechanisms again.
 *
 * Only numbered titles count (« II. PHYSIOPATHOLOGIE », « Chapitre 3 : … »): a
 * line in capitals may be the course's own title or the header of every page.
 * A pure function of the course, so rebuildExplication finds the same request.
 */

export interface CoursePlan {
  /** Subjects the pieces before this one explain. */
  before: string[];
  /** Subjects kept for the pieces after it. */
  after: string[];
}

const MAX_TITLES = 10;
const MAX_TITLE_CHARS = 90;
const TITLE_RE = /^(?:[IVX]{1,5}\s*(?:[.)/:]|\s[-–—])|(?:chapitre|partie|section)\s+(?:\d{1,2}|[ivx]{1,5})\b\s*[.)/:–—-]?)[\s.)/:–—-]*(\S.*)$/i;
const ROMAN_START_RE = /^[ivx]{1,5}\s*(?:[.)/:]|\s[-–—])/;

/** The title a line of the course is, without its number; null for any other line. */
function titleOf(line: string): string | null {
  const trimmed = line.trim();
  // « ii) la valve… »: small letters number the points of a list.
  if (trimmed.length > MAX_TITLE_CHARS + 20 || ROMAN_START_RE.test(trimmed)) return null;
  const title = TITLE_RE.exec(trimmed)?.[1].replace(/[\s:.;,–—-]+$/, "") ?? "";
  return title.length >= 4 && title.length <= MAX_TITLE_CHARS && /[A-Za-zÀ-ÿ]{4}/.test(title) ? title : null;
}

const titles = (text: string) => text.split("\n").map(titleOf).filter((title): title is string => title !== null);

export function coursePlan(earlier: string, current: string, later: string): CoursePlan {
  const own = new Set(titles(current));
  const others = (list: string[]) => Array.from(new Set(list)).filter((title) => !own.has(title));
  const before = titles(earlier);
  // The last chapter begun before this piece may still be going on in it.
  if (titleOf(current.split("\n").find((line) => line.trim()) ?? "") === null) before.pop();
  const after = others(titles(later));
  return { before: others(before).filter((title) => !after.includes(title)).slice(-MAX_TITLES), after: after.slice(0, MAX_TITLES) };
}
