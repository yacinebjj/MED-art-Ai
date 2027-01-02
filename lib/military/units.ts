/**
 * « AI military chat » — the units on duty (/admin?tab=military).
 *
 * Observation and reporting only: a unit is a few lines of plain code at one
 * critical post. It never calls an AI, never repairs, never touches a
 * student's data. The same roster is seeded in the database by
 * supabase/migrations/20261224_ai_military_chat.sql, and 20270111 for the
 * screens (rank and corps written in a dispatch come from there). Plain data,
 * safe in any bundle.
 */
export type UnitRole = "soldier" | "officer" | "command";

export interface Unit {
  role: UnitRole;
  corps: string;
  post: string;
}

export const UNITS = {
  "OFC-QUARTERMASTER": { role: "officer", corps: "TREASURY CORPS", post: "Daily AI ceilings and student quotas" },
  "OFC-PAYMASTER": { role: "officer", corps: "TREASURY CORPS", post: "Payments, from checkout to access granted (Chargily, BaridiMob)" },
  "SLD-SUPPLY": { role: "soldier", corps: "SIGNAL CORPS", post: "AI supply line: provider keys and credit" },
  "SLD-COPILOT": { role: "soldier", corps: "COPILOT CORPS", post: "Dashboard and Workspace Copilot answers" },
  "SLD-STUDIO": { role: "soldier", corps: "STUDIO CORPS", post: "Studio generation and exams, down to the final save" },
  "SLD-TABLEAU": { role: "soldier", corps: "TABLEAU CORPS", post: "Mode Tableau Live lessons" },
  "SLD-INTAKE": { role: "soldier", corps: "INTAKE CORPS", post: "Courses, scans and voice recordings sent by students" },
  "SLD-SCREEN": { role: "soldier", corps: "SCREEN CORPS", post: "Pages and server answers, as students' browsers receive them" },
} as const satisfies Record<string, Unit>;

export type UnitCode = keyof typeof UNITS;

/** How the President signs his orders in the registry. */
export const PRESIDENT = "Mr. President Drouche Yacine";
/** unit_code of the President's messages: any other commander_note is the answer of a unit. */
export const PRESIDENT_CODE = "PRESIDENT";
/** Least time between two commands (roll call, status…). An order is never made to wait. */
export const COMMAND_COOLDOWN_MS = 5_000;

export const plural = (n: number, one: string, many: string): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

export type Severity = "critical" | "warning" | "info";
export type DispatchStatus = "new" | "acknowledged" | "resolved";
export type MessageType = "incident" | "daily_salute" | "commander_note";

/** One row of public.ai_military_dispatches, as /api/admin/military sends it. */
export interface Dispatch {
  id: number;
  message_type: MessageType;
  unit_role: UnitRole;
  unit_code: string;
  corps: string;
  severity: Severity;
  status: DispatchStatus;
  route: string | null;
  error_code: string | null;
  title: string;
  body_en: string;
  sanitized_context: Record<string, string | number | boolean>;
  occurrence_count: number;
  affected_users_count: number | null;
  recurrence_count: number;
  commit_sha: string | null;
  first_seen_at: string;
  last_seen_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
}

export type PostState = "ALERT" | "CAUTION" | "UNVERIFIED" | "QUIET" | "NOMINAL";

/** public.ai_military_overview(): every figure is counted by the database when asked. */
export interface MilitaryOverview {
  generated_at: string;
  counts: { open_critical: number; open_warning: number; new_24h: number; resolved_24h: number };
  usage: { date: string; today: number; yesterday: number } | null;
  production: { commit_sha: string | null; daily_ceiling: number | null; confirmed_at: string | null };
  posts: {
    unit_code: string;
    unit_role: UnitRole;
    corps: string;
    post: string;
    activity: number | null;
    activity_label: string | null;
    open_critical: number;
    open_warning: number;
    state: PostState;
  }[];
  salute: {
    schedule: { active: boolean; reason?: string; schedule?: string; last_run_at?: string | null; last_run_status?: string | null };
    today: { id: number; at: string } | null;
    next_at: string;
    missed_today: boolean;
  };
}

export type AlertLevel = "RED — CRITICAL" | "AMBER — CAUTION" | "GREY — INCOMPLETE" | "GREEN — NOMINAL";

/** The global status: one rule for the banner of the tab and for the answers of the units. */
export function alertLevel({ counts, posts }: Pick<MilitaryOverview, "counts" | "posts">): AlertLevel {
  if (counts.open_critical > 0) return "RED — CRITICAL";
  if (counts.open_warning > 0) return "AMBER — CAUTION";
  return posts.some((post) => post.state === "UNVERIFIED") ? "GREY — INCOMPLETE" : "GREEN — NOMINAL";
}

export interface MilitaryResponse {
  success: true;
  /** false: supabase/migrations/20261224_ai_military_chat.sql has not been run yet. */
  deployed: boolean;
  /** The version answering this very request (null when the host does not expose it). */
  commit: string | null;
  ceiling: number;
  overview: MilitaryOverview | null;
  dispatches: Dispatch[];
}

/** What a message of the President gets back: the message and the answer of the unit, as recorded. */
export interface MilitaryExchange {
  success: true;
  dispatches: Dispatch[];
}
