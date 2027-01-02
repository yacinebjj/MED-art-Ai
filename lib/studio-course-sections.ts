import { requestFileLink } from "@/lib/file-link-client";
import { buildRateLimitMessage } from "@/lib/rate-limit-message";
import { isFichePlanView, type FichePlanView } from "@/lib/infographic-fiche-key";
import type { DemoSectionId } from "@/lib/demo-content";
import type { ContentLanguage } from "@/store/useLanguageStore";
import type { StudioCourseFull } from "@/types/studio-course";

/**
 * Reads/writes one Studio tile's value on a StudioCourseFull — the single
 * place that maps DemoSectionId ("qcm") to the course object's own field
 * name ("qcms"), mirroring app/api/studio/courses/[id]/route.ts's
 * SECTION_TO_COLUMN so the two never drift apart silently.
 */
export function getSectionValue(course: StudioCourseFull, section: DemoSectionId): unknown {
  switch (section) {
    case "explication":
      return course.explication;
    case "resume":
      return course.resume;
    case "cas_clinique":
      return course.casClinique;
    case "qcm":
      return course.qcms;
    case "tableau_live":
    case "slides":
      return null;
    case "infographic":
      return course.infographicUrl;
    case "audio":
      return course.audioUrl;
  }
}

/**
 * Every real shape a generated section's value can take — one member per
 * StudioCourseFull field this function can write to. Not a per-`section`
 * discriminated match (that would need the CALLER's `resultValue`, which
 * comes from more than one generation pathway, to already be narrowed by
 * section — a larger change than this function's own scope) but still a
 * real, closed type: it rejects anything that isn't a genuine section value
 * shape, which a bare `any` did not.
 */
export type StudioSectionValue =
  | StudioCourseFull["explication"]
  | StudioCourseFull["resume"]
  | StudioCourseFull["casClinique"]
  | StudioCourseFull["qcms"]
  | StudioCourseFull["exemplesAnalogies"]
  | StudioCourseFull["infographicUrl"]
  | StudioCourseFull["audioUrl"];

/** The `{success, data, error, cached}` shape /api/studio/generate actually returns — `data` stays `unknown` deliberately, since its real shape depends on which `actionType` was requested; it only becomes a `StudioSectionValue` once withSectionValue's own explicit cast is applied, at the one call site that already knows which section it is. */
export interface StudioGenerateResponse {
  success: boolean;
  error?: string;
  data?: unknown;
  cached?: boolean;
}

export function withSectionValue(course: StudioCourseFull, section: DemoSectionId, value: StudioSectionValue): StudioCourseFull {
  // A per-case cast is still needed here: TS narrows `section` inside each
  // branch, but has no way to correlate that with `value`'s type, since
  // `value` isn't itself a member of a union discriminated by `section` (see
  // StudioSectionValue's own comment for why — that would need the CALLER's
  // return value, which comes from more than one generation pathway, to
  // already be tagged by section). Each cast asserts exactly the single
  // field type that case writes to — narrower than the last `any` was, and
  // it's what actually catches a wrong TYPE FAMILY (e.g. a bare number, or
  // an object shape matching none of the seven real sections) at the call
  // site below, which `any` did not.
  switch (section) {
    case "explication":
      return { ...course, explication: value as StudioCourseFull["explication"] };
    case "resume":
      return { ...course, resume: value as StudioCourseFull["resume"] };
    case "cas_clinique":
      return { ...course, casClinique: value as StudioCourseFull["casClinique"] };
    case "qcm":
      return { ...course, qcms: value as StudioCourseFull["qcms"] };
    case "tableau_live":
    case "slides":
      return course;
    case "infographic":
      return { ...course, infographicUrl: value as StudioCourseFull["infographicUrl"] };
    case "audio":
      return { ...course, audioUrl: value as StudioCourseFull["audioUrl"] };
  }
}

/** Composite key for the module page's generatingByKey — course-scoped so an in-flight section on one course can never bleed into another's identically-named tile. */
export function sectionKey(courseId: number, section: DemoSectionId): string {
  return `${courseId}:${section}`;
}

/**
 * Step 1 of the Studio "Infographie / Fiche de Synthèse": the sheet's plan
 * (title + six key topics, read from the course by a text model), shown as a
 * preview while step 2 draws the image. Null when the plan route can't be
 * reached or failed on its side (a 401 included: it can be a passing session
 * refresh race) — the image route then builds the plan itself. Throws only on
 * an answer the image route would give too (missing course, too little
 * content, rate limit).
 */
export async function requestFichePlan(courseId: number, language: ContentLanguage): Promise<FichePlanView | null> {
  let res: Response;
  try {
    res = await fetch("/api/studio/infographic/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId, language }),
    });
  } catch {
    return null;
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok && data?.success && isFichePlanView(data.outline)) return data.outline;
  if (res.status === 429) throw new Error(buildRateLimitMessage(res));
  if (res.status === 400 || res.status === 404) {
    throw new Error(typeof data?.error === "string" ? data.error : "La génération a échoué.");
  }
  return null;
}

/**
 * Starts downloading a generated Fiche de Synthèse as soon as its URL is
 * known — before the cache-hit reveal and before InfographicViewer's chunk
 * loads — in the same CORS mode as the viewer's <img>, so it is served from
 * the browser cache when the viewer shows it.
 */
export function preloadFicheImage(url: string): void {
  if (typeof Image === "undefined") return;
  requestFileLink(url).then(
    (link) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.decoding = "async";
      image.src = link;
    },
    () => undefined // The viewer asks again.
  );
}

/** Derives the plain `Set<DemoSectionId>` StudioPanel/MobileStudioCards expect, scoped to whichever course is currently active — see generatingByKey's own comment in the module page for the bug this exists to fix. */
export function scopeToActiveCourse(byKey: Set<string>, activeCourseId: number | null): Set<DemoSectionId> {
  const scoped = new Set<DemoSectionId>();
  if (activeCourseId === null) return scoped;
  const prefix = `${activeCourseId}:`;
  for (const key of byKey) {
    if (key.startsWith(prefix)) scoped.add(key.slice(prefix.length) as DemoSectionId);
  }
  return scoped;
}
