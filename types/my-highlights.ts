import type { ReadingHighlight } from "@/lib/reading/highlight";

/** A passage of « Mes surlignages ». */
export interface MyHighlight extends ReadingHighlight {
  /** The reading surface it was made in (lib/reading/highlight-place.ts says where that is). */
  surface: string;
  /** From before highlights followed the student from one device to another (table course_highlights): its id there. */
  olderId?: string;
}

/** GET /api/highlights/mine */
export interface MyHighlights {
  /** The most recent first. */
  highlights: MyHighlight[];
  /** False: more than one answer can hold, the oldest are missing. */
  complete: boolean;
  courses: { id: number; title: string; moduleId: number | null }[];
  modules: { id: number; title: string }[];
}
