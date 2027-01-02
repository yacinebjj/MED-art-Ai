import { NextResponse } from "next/server";
import { plainFailure } from "@/lib/plain-failure";
import { readModuleTitles } from "@/lib/module-titles";
import { HIGHLIGHT_NAMESPACE_PREFIX, isHighlightColorId, isReadingHighlight } from "@/lib/reading/highlight";
import { highlightPlace } from "@/lib/reading/highlight-place";
import { STUDIO_SLUG_PREFIX } from "@/lib/srs";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import type { MyHighlight, MyHighlights } from "@/types/my-highlights";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Rows the database gives in one answer, at most (Supabase). */
const ROWS_PER_ANSWER = 1000;
const MAX_ROWS = 10 * ROWS_PER_ANSWER;
/** Vercel refuses an answer over 4.5 MB. */
const MAX_BYTES = 3_500_000;

interface SavedRow {
  namespace: string;
  data: unknown;
}

interface OlderRow {
  id: number | string;
  course_slug: string;
  selected_text: string;
  color: string | null;
  created_at: string;
}

interface CourseRow {
  id: number;
  title: string;
  curriculum_module_id: number | null;
}

const isMissingTable = (error: { code?: string }) => error.code === "42P01" || error.code === "PGRST205";

/**
 * GET /api/highlights/mine — every passage the signed-in student has
 * highlighted (app/dashboard/(shell)/notes/highlights), the most recent
 * first, with the names of its course and module. Those of a deleted course
 * went with it.
 */
export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  if (!isSupabaseConfigured()) return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });
  const failed = (error: unknown) => NextResponse.json({ success: false, error: plainFailure("read", error) }, { status: 500 });
  const supabase = getSupabaseAdmin();

  const found: MyHighlight[] = [];
  let complete = true;
  for (let from = 0; ; from += ROWS_PER_ANSWER) {
    if (from === MAX_ROWS) {
      complete = false;
      break;
    }
    const saved = await supabase
      .from("user_sync_documents")
      .select("namespace, data")
      .eq("user_id", user.id)
      .eq("deleted", false)
      .like("namespace", `${HIGHLIGHT_NAMESPACE_PREFIX}%`)
      .order("updated_at", { ascending: false })
      .order("doc_key")
      .range(from, from + ROWS_PER_ANSWER - 1);
    if (saved.error && !isMissingTable(saved.error)) return failed(saved.error);
    const rows = (saved.data ?? []) as SavedRow[];
    for (const { namespace, data } of rows) if (isReadingHighlight(data)) found.push({ ...data, surface: namespace.slice(HIGHLIGHT_NAMESPACE_PREFIX.length) });
    if (rows.length < ROWS_PER_ANSWER) break;
  }

  const older = await supabase
    .from("course_highlights")
    .select("id, course_slug, selected_text, color, created_at")
    .eq("user_id", user.id)
    .like("course_slug", `${STUDIO_SLUG_PREFIX}%`)
    .order("created_at", { ascending: false })
    .limit(ROWS_PER_ANSWER);
  // The older ones are a bonus: without them, the page still shows all the others.
  if (older.error) console.error("[highlights/mine] Anciens surlignages illisibles:", older.error.code, older.error.message);
  for (const row of (older.data ?? []) as OlderRow[]) {
    const text = row.selected_text;
    found.push({
      id: `older-${row.id}`,
      olderId: String(row.id),
      surface: `slug:${row.course_slug}`,
      color: isHighlightColorId(row.color) ? row.color : "yellow",
      text,
      start: 0,
      end: text.length,
      prefix: "",
      suffix: "",
      createdAt: Date.parse(row.created_at),
    });
  }

  const places = new Map(Array.from(new Set(found.map((highlight) => highlight.surface)), (surface) => [surface, highlightPlace(surface)]));
  const known = Array.from(places.values());
  const courseIds = Array.from(new Set(known.flatMap((place) => (place && "courseId" in place ? [place.courseId] : []))));
  const courses = courseIds.length > 0 ? await supabase.from("studio_courses").select("id, title, curriculum_module_id").eq("user_id", user.id).in("id", courseIds) : { data: [], error: null };
  if (courses.error) return failed(courses.error);
  const courseRows = (courses.data ?? []) as CourseRow[];
  const own = new Set(courseRows.map((course) => course.id));

  const highlights: MyHighlight[] = [];
  let bytes = 0;
  for (const highlight of found.sort((a, b) => b.createdAt - a.createdAt)) {
    const place = places.get(highlight.surface);
    if (!place || ("courseId" in place && !own.has(place.courseId))) continue;
    bytes += Buffer.byteLength(JSON.stringify(highlight));
    if (bytes > MAX_BYTES) {
      complete = false;
      break;
    }
    highlights.push(highlight);
  }

  const moduleIds = new Set(known.flatMap((place) => (place && "moduleId" in place ? [place.moduleId] : [])));
  courseRows.forEach((course) => course.curriculum_module_id !== null && moduleIds.add(course.curriculum_module_id));
  // A module whose name cannot be read is listed without it.
  const { titles } = await readModuleTitles(Array.from(moduleIds));

  const body: MyHighlights = {
    highlights,
    complete,
    courses: courseRows.map((course) => ({ id: course.id, title: course.title, moduleId: course.curriculum_module_id })),
    modules: Array.from(titles, ([id, title]) => ({ id, title })),
  };
  return NextResponse.json({ success: true, ...body });
}
