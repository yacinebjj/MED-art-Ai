import { NextResponse } from "next/server";
import type { GastriteQcmsData } from "@/lib/course-slug-content";
import { plainFailure } from "@/lib/plain-failure";
import { studioCourseIdOf, STUDIO_SLUG_PREFIX } from "@/lib/srs";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import type { DueQuestion, DueQuestions } from "@/types/due-questions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Questions given at once: one sitting. The next ones come when these are done. */
const AT_ONCE = 20;
/** Courses whose questions are read together. */
const COURSES_PER_READ = 4;
/** Rows the database gives in one answer, at most (Supabase). */
const ROWS_PER_ANSWER = 1000;
/** The day given to a question that no longer exists: it still counts in the student's results, it is never due again. */
const NEVER = "2999-12-31T00:00:00.000Z";

interface AttemptRow {
  course_slug: string;
  qcm_id: string;
}

interface CourseRow {
  id: number;
  title: string;
  curriculum_module_id: number | null;
}

/** The question a row is about, in the course as it is today; null when the course has other questions since. */
function questionOf(questions: GastriteQcmsData | null | undefined, qcmId: string): Pick<DueQuestion, "qcm" | "qroc"> | null {
  const [, kind, number] = /^(qcm|qroc)-(\d+)$/.exec(qcmId) ?? [];
  const list = (kind === "qroc" ? questions?.qrocs : questions?.qcms) as { id: number }[] | undefined;
  const found = Array.isArray(list) ? list.find((question) => question?.id === Number(number)) : undefined;
  return found ? { [kind]: found } : null;
}

/**
 * GET /api/srs/due — the questions whose day has come for the signed-in
 * student, the longest overdue first, ready to be answered again
 * (components/study/DueReview.tsx). Only the questions of the student's own
 * courses, as they are today: a row left by a deleted course, or by questions
 * replaced since, is put aside on the way and no longer counted as due.
 */
export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  if (!isSupabaseConfigured()) return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });
  const failed = (error: unknown) => NextResponse.json({ success: false, error: plainFailure("read", error) }, { status: 500 });
  const answer = (due: DueQuestions) => NextResponse.json({ success: true, ...due });

  const supabase = getSupabaseAdmin();
  const now = new Date().toISOString();
  const attempts = await supabase
    .from("qcm_attempts")
    .select("course_slug, qcm_id")
    .eq("user_id", user.id)
    .like("course_slug", `${STUDIO_SLUG_PREFIX}%`)
    .lte("next_review_at", now)
    .order("next_review_at", { ascending: true })
    .limit(ROWS_PER_ANSWER);
  if (attempts.error) return failed(attempts.error);
  const rows = (attempts.data ?? []) as AttemptRow[];
  const ids = Array.from(new Set(rows.map((row) => studioCourseIdOf(row.course_slug)).filter((id): id is number => id !== null)));
  if (ids.length === 0) return answer({ total: 0, items: [] });

  const courses = await supabase.from("studio_courses").select("id, title, curriculum_module_id").eq("user_id", user.id).in("id", ids);
  if (courses.error) return failed(courses.error);
  const courseById = new Map(((courses.data ?? []) as CourseRow[]).map((course) => [course.id, course]));
  const courseOf = (row: AttemptRow) => courseById.get(studioCourseIdOf(row.course_slug) ?? -1);

  const open = rows.filter(courseOf);
  const gone: AttemptRow[] = [];
  const items: DueQuestion[] = [];
  const questionsById = new Map<number, GastriteQcmsData | null>();
  for (let i = 0; i < open.length && items.length < AT_ONCE; i++) {
    const row = open[i];
    const course = courseOf(row)!;
    if (!questionsById.has(course.id)) {
      // The questions of a course are long: only the next courses needed are read.
      const wanted = Array.from(new Set(open.slice(i).map((next) => courseOf(next)!.id))).filter((id) => !questionsById.has(id)).slice(0, COURSES_PER_READ);
      const read = await supabase.from("studio_courses").select("id, qcms").eq("user_id", user.id).in("id", wanted);
      if (read.error) return failed(read.error);
      const found = new Map(((read.data ?? []) as { id: number; qcms: GastriteQcmsData | null }[]).map((line) => [line.id, line.qcms]));
      wanted.forEach((id) => questionsById.set(id, found.get(id) ?? null));
    }
    const question = questionOf(questionsById.get(course.id), row.qcm_id);
    if (question) items.push({ courseSlug: row.course_slug, qcmId: row.qcm_id, courseId: course.id, courseTitle: course.title, moduleId: course.curriculum_module_id, ...question });
    else gone.push(row);
  }

  const putAside = () => supabase.from("qcm_attempts").update({ next_review_at: NEVER }).eq("user_id", user.id).lte("next_review_at", now);
  const orphans = Array.from(new Set(rows.filter((row) => !courseOf(row)).map((row) => row.course_slug)));
  const replaced = new Map<string, string[]>();
  gone.forEach((row) => replaced.set(row.course_slug, [...(replaced.get(row.course_slug) ?? []), row.qcm_id]));
  const done = await Promise.all([
    ...(orphans.length > 0 ? [putAside().in("course_slug", orphans)] : []),
    ...Array.from(replaced, ([slug, qcmIds]) => putAside().eq("course_slug", slug).in("qcm_id", qcmIds)),
  ]);
  done.forEach(({ error }) => error && console.error("[srs/due] Questions disparues non mises de côté:", error.code, error.message));

  return answer({ total: open.length - gone.length, items });
}
