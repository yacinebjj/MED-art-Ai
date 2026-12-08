/**
 * Studio "Infographie / Fiche de Synthèse" (product order 2026-11-09) — the
 * identifiers shared by its routes (app/api/studio/infographic/*), the course
 * loader (app/api/studio/courses/[id]) and the workspace. No server import:
 * safe in client code. The content hash itself lives in
 * lib/ai/infographic-sheet.ts (it needs Node's crypto).
 */

/**
 * Version of the sheet. Part of every key it writes — the shared image cache,
 * the stored file (FICHE_FILE_PREFIX) and the generation ledger — so the
 * feature never serves an image of the shelved Infographie / Mindmap (keyed
 * by the bare text hash), and a later version regenerates cleanly.
 * v2 (2026-12-06): a large vertical 2:3 poster read from the course's own
 * text only, every part of it. v3 (2026-12-08): the same poster holding as
 * much of the course as it can (lib/ai/infographic-sheet.ts). An older sheet
 * is no longer shown: the tile offers the new poster.
 */
export const FICHE_SYNTHESE_VERSION = "fiche-synthese-v3";

/** Folder of the sheets in the public "studio-infographics" bucket. */
export const FICHE_STORAGE_FOLDER = "fiche-synthese";

/** Start of the file name of every sheet of the current version (fiche-synthese/fiche-synthese-v3-<hash>.png): what tells a current sheet from an older one. */
export const FICHE_FILE_PREFIX = `${FICHE_SYNTHESE_VERSION}-`;

/** True for a stored sheet of the current version (…/studio-infographics/fiche-synthese/fiche-synthese-v3-…); false for an older sheet or an image of the shelved Infographie / Mindmap, which the Studio no longer shows. */
export function isFicheSyntheseUrl(url: string | null | undefined): boolean {
  return typeof url === "string" && url.startsWith("http") && url.includes(`/${FICHE_STORAGE_FOLDER}/${FICHE_FILE_PREFIX}`);
}

/** The Explication when it has content (≥ 50 characters), else the course's own text; null when neither does. Same basis as every Studio section — kept for the podcast's legacy cache lookup (app/api/studio/courses/[id]); the sheet reads ficheCourseText. */
export function ficheSourceText(course: { explication: string | null; raw_text: string | null }): string | null {
  const text = course.explication && course.explication.trim().length >= 50 ? course.explication : course.raw_text;
  return text && text.trim().length >= 50 ? text : null;
}

/**
 * The text a sheet is made from: the course ITSELF (its own text, ≥ 50
 * characters), never the Explication, whose added depth is not the course
 * (v2: students found notions on the sheet that their course does not have).
 * The Explication only stands in for a course without text of its own; null
 * when neither has content.
 */
export function ficheCourseText(course: { explication: string | null; raw_text: string | null }): string | null {
  const text = course.raw_text && course.raw_text.trim().length >= 50 ? course.raw_text : course.explication;
  return text && text.trim().length >= 50 ? text : null;
}

/** The plan of a sheet as the workspace receives it (app/api/studio/infographic/prompt) — shown while the image is drawn. */
export interface FichePlanView {
  title: string;
  topics: { heading: string; details: string }[];
}

/** Shape check for a plan received over the network. */
export function isFichePlanView(value: unknown): value is FichePlanView {
  if (!value || typeof value !== "object") return false;
  const { title, topics } = value as { title?: unknown; topics?: unknown };
  return (
    typeof title === "string" &&
    Array.isArray(topics) &&
    topics.every((topic) => {
      if (!topic || typeof topic !== "object") return false;
      const { heading, details } = topic as { heading?: unknown; details?: unknown };
      return typeof heading === "string" && typeof details === "string";
    })
  );
}
