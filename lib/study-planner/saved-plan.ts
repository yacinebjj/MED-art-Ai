import type { GeneratedPlanDay, StudyPlan, StudyPlanChatMessage } from "@/types/study-planner";

/** A plan as the database holds it (study_plans), for every route that gives one to the page. */
export interface StudyPlanRow {
  id: number;
  module_ids: number[];
  hours_per_day: number;
  rest_days: number;
  exam_date: string;
  status: StudyPlan["status"];
  generated_plan: GeneratedPlanDay[] | null;
  refinement_chat: StudyPlanChatMessage[];
  source_file_url: string | null;
  created_at: string;
  updated_at: string;
}

export const PLAN_COLUMNS = "id, module_ids, hours_per_day, rest_days, exam_date, status, generated_plan, refinement_chat, source_file_url, created_at, updated_at";

/** The longest a generation can run (maxDuration, app/api/study-planner/generate), and a little more. */
const WRITTEN_WITHIN_MS = 315_000;

/**
 * Whether the server is writing in this draft right now. The generation says
 * so on the row itself: a first plan changes `updated_at` when it starts (and
 * puts it back to `created_at` if it fails); an adjustment adds the student's
 * message, still without its reply.
 */
function beingWritten(row: StudyPlanRow, now: number): boolean {
  const since = Date.parse(row.updated_at);
  if (row.status !== "draft" || now - since > WRITTEN_WITHIN_MS) return false;
  return row.generated_plan ? row.refinement_chat?.at(-1)?.role === "user" : since > Date.parse(row.created_at);
}

export function toPlan(row: StudyPlanRow): StudyPlan {
  return {
    id: row.id,
    moduleIds: row.module_ids ?? [],
    hoursPerDay: row.hours_per_day,
    restDays: row.rest_days,
    examDate: row.exam_date,
    status: row.status,
    generatedPlan: row.generated_plan,
    refinementChat: row.refinement_chat ?? [],
    inProgress: beingWritten(row, Date.now()),
    sourceFileUrl: row.source_file_url,
    createdAt: row.created_at,
  };
}
