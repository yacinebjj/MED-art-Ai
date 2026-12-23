/**
 * What the browser and the server must agree on about one Explication run.
 *
 * The browser drives the run (lib/studio-explication-client.ts); the server
 * assembles the same parts again from what it stored itself, to share them
 * with other students (rebuildExplication in lib/studio-explication-delta.ts),
 * so both must repair the seams between parts in exactly the same way.
 */

/**
 * Total requests one part may spend across retries and subdivision. The server
 * accepts no more than this per part for one reserved unit (explication-part).
 */
export const MAX_REQUESTS_PER_PART = 12;

// How much of each side of a seam is shown to explication-stitch — long
// enough to reliably include a full heading + its opening paragraph on
// either side (what a duplicated/restarted chapter actually looks like),
// short and cheap enough that firing one of these per seam, all concurrently,
// is negligible next to the parts they stitch together. See
// buildExplicationSeamStitchPrompt (lib/prompts/public-course-sections.ts)
// for the full rationale on why this pass exists at all.
export const SEAM_WINDOW_CHARS = 1500;

/** One repaired seam: what replaces the end of part `seamIndex` and the start of the next one. */
export interface SeamFix {
  seamIndex: number;
  fixedTail: string;
  fixedHead: string;
}

/** The two excerpts explication-stitch receives for the seam after part `seamIndex`. */
export function seamExcerpts(parts: string[], seamIndex: number): { tail: string; head: string } {
  return { tail: parts[seamIndex].slice(-SEAM_WINDOW_CHARS), head: parts[seamIndex + 1].slice(0, SEAM_WINDOW_CHARS) };
}

/** Puts the repaired excerpts back, in order; a seam without a fix keeps its original text. */
export function applySeamFixes(parts: string[], fixes: (SeamFix | null)[]): string[] {
  const stitched = [...parts];
  for (const fix of fixes) {
    if (!fix) continue;
    const { seamIndex, fixedTail, fixedHead } = fix;
    stitched[seamIndex] = stitched[seamIndex].slice(0, -SEAM_WINDOW_CHARS) + fixedTail;
    stitched[seamIndex + 1] = fixedHead + stitched[seamIndex + 1].slice(SEAM_WINDOW_CHARS);
  }
  return stitched;
}
