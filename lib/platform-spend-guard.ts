/**
 * Platform-wide circuit breaker on real (cache-miss) OpenRouter generations
 * — distinct from every per-user quota in lib/subscription.ts, which caps
 * ONE student's own usage. A launch-day burst of many new accounts, each
 * safely under their own individual monthly cap, can still add up to an
 * unpredictable, unbounded TOTAL bill on any given day — this is the direct
 * fix for that specific cash-flow risk, not a per-student throttle.
 *
 * Call reservePlatformCapacity() ONCE per route, at the exact same point a
 * per-user quota is normally reserved: after a cache-miss is confirmed, right
 * before the real OpenRouter call. A cache HIT must never reach this — it
 * costs nothing and doesn't compete for the ceiling.
 *
 * The ceiling is one for everyone, its last part is not: see SHARED_PART.
 *
 * Fails open by construction, exactly like every other quota gate in this
 * codebase: any Supabase/RPC failure here allows the request through rather
 * than blocking a student over an infrastructure hiccup in the safety net
 * itself. Skipped entirely in local dev (NODE_ENV === "development"),
 * mirroring lib/subscription.ts's reserveQuota — a dev session's test calls
 * shouldn't burn down a shared production-style daily counter.
 */

import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { errorCode, reportHeartbeat, reportIncident } from "@/lib/military/report";
import { getSubscription, resolveEffectivePlan } from "@/lib/subscription";

// No hardcoded number here is "correct" — this depends entirely on your
// actual OpenRouter budget for the day (how much you're willing to risk on
// the worst case). Set DAILY_GENERATION_CEILING in your environment once you
// know your real per-generation cost range (this session's own numbers: a
// chat message runs roughly $0.003-0.005, a full Studio section roughly
// $0.05-0.20 depending on which one) — pick a ceiling you'd genuinely be
// comfortable seeing hit on your card. This default (500) is a placeholder,
// not a recommendation.
const DEFAULT_DAILY_CEILING = 500;

/** Today's ceiling on real generations, as this server applies it (also shown in /admin). */
export function dailyGenerationCeiling(): number {
  return Number(process.env.DAILY_GENERATION_CEILING) || DEFAULT_DAILY_CEILING;
}

/**
 * Up to here a day's generations go to whoever asks first. Past it, what
 * remains is kept for the students who pay: a busy day of free trials no
 * longer turns a subscriber away. A free account waits for the next day.
 */
const SHARED_PART = 0.8;
/** Past that same mark, a subscriber who already launched this part of the day alone leaves the rest to the others. */
const ONE_STUDENT_PART = 0.1;
/** The launches of lib/activity-log.ts that end in a generation counted here. */
const COUNTED_LAUNCHES = ["studio_resume", "studio_cas_clinique", "studio_qcm", "explication", "slides", "tableau"];

type Refusal = "day" | "free" | "share";
type MessageLanguage = "fr" | "en";

/** Midnight UTC is 1 a.m. in Algeria, all year round. Every caller gives back what it had counted. */
const REFUSALS: Record<Refusal, Record<MessageLanguage, string>> = {
  day: {
    fr: "Toutes les générations du jour sont utilisées sur MedArt. Rien n'a été décompté : elles reviennent à 1 h du matin.",
    en: "All of today's generations on MedArt have been used. Nothing was counted: they come back at 1 a.m. (Algiers time).",
  },
  free: {
    fr: "Les générations du jour ouvertes aux comptes gratuits sont toutes utilisées. Rien n'a été décompté : elles reviennent à 1 h du matin.",
    en: "Today's generations open to free accounts have all been used. Nothing was counted: they come back at 1 a.m. (Algiers time).",
  },
  share: {
    fr: "Il reste peu de générations aujourd'hui, et tu en as déjà lancé beaucoup : les dernières sont gardées pour les autres étudiants. Rien n'a été décompté : tu pourras continuer à 1 h du matin.",
    en: "Few generations are left today, and you have already started many: the last ones are kept for the other students. Nothing was counted: you can go on at 1 a.m. (Algiers time).",
  },
};

/** « AI military chat » (/admin): what the quartermaster reports. Never awaited, never throws. */
const GUARD_ROUTE = "lib/platform-spend-guard";
const GUARD_DOWN = "Daily ceiling guard unreachable, generations allowed without being counted";

export interface PlatformCapacityResult {
  allowed: boolean;
  reason?: string;
}

function todayDateString(): string {
  // A calendar date (YYYY-MM-DD), not a timestamp — reserve_platform_generation
  // keys one row per day; the exact reset moment is "midnight UTC of the
  // server", same simplicity tradeoff already accepted elsewhere in this
  // codebase (no timezone-aware "midnight in Algeria" logic).
  return new Date().toISOString().slice(0, 10);
}

/** One more generation counted today, as long as there are fewer than `cap`: the new count, or null when there is no room. */
async function count(cap: number): Promise<number | null> {
  const { data, error } = await getSupabaseAdmin().rpc("reserve_platform_generation", { p_date: todayDateString(), p_cap: cap });
  if (error) throw error;
  return data as number | null;
}

/** Why one of the day's last places is not for this student, or null when it is. What cannot be read never refuses anyone. */
async function notForThisStudent(userId: string, cap: number): Promise<Exclude<Refusal, "day"> | null> {
  const [subscription, launched] = await Promise.all([getSubscription(userId), launchedToday(userId)]);
  // Every account has its row: none read means the database did not answer.
  if (subscription && resolveEffectivePlan(subscription) === "freemium") return "free";
  return launched > cap * ONE_STUDENT_PART ? "share" : null;
}

async function launchedToday(userId: string): Promise<number> {
  const { count: launched, error } = await getSupabaseAdmin()
    .from("activity_events")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .in("kind", COUNTED_LAUNCHES)
    .gte("created_at", `${todayDateString()}T00:00:00Z`);
  return error ? 0 : launched ?? 0;
}

/**
 * Reserves one unit against today's platform-wide generation ceiling.
 * Returns `{ allowed: false, reason }` ONLY when there is genuinely no room
 * left for this student today — the caller should return `reason` to the
 * student as a friendly 503-style message instead of proceeding to the real
 * OpenRouter call. There is no refund path (unlike per-user quotas): this
 * counts REQUESTS ATTEMPTED at capacity-limited moments, not confirmed
 * spend, so a request that reserves capacity and then fails downstream
 * still correctly reflects that the platform was near its ceiling when it
 * was attempted.
 *
 * `userId`: who asks for something new. Left out for what is already under
 * way (the next chapter of a course, a question during a lesson): only the
 * ceiling itself then stops it.
 */
export async function reservePlatformCapacity(userId?: string, language: MessageLanguage = "fr"): Promise<PlatformCapacityResult> {
  if (!isSupabaseConfigured()) return { allowed: true };
  if (process.env.NODE_ENV === "development") return { allowed: true };

  const cap = dailyGenerationCeiling();
  const shared = Math.ceil(cap * SHARED_PART);

  try {
    let counted = await count(userId ? shared : cap);
    if (counted === null && userId && shared < cap) {
      const refusal = await notForThisStudent(userId, cap);
      if (refusal) {
        console.warn(`[platform-spend-guard] 🟠 ${shared} générations sur ${cap} aujourd'hui — les dernières sont gardées (${refusal === "free" ? "abonnés" : "autres étudiants"}).`);
        if (refusal === "free") reportIncident("OFC-QUARTERMASTER", { severity: "warning", route: GUARD_ROUTE, title: "Free accounts wait until midnight UTC, the last generations of the day are kept for subscribers", code: "FREE_PLACES_USED", facts: { ceiling: cap, kept: cap - shared }, userId, daily: true, phone: false });
        return { allowed: false, reason: REFUSALS[refusal][language] };
      }
      counted = await count(cap);
    }
    if (counted === null) {
      console.warn(`[platform-spend-guard] 🔴 Plafond quotidien plateforme atteint (${cap} générations) — nouvelle génération refusée.`);
      reportIncident("OFC-QUARTERMASTER", { severity: "critical", route: GUARD_ROUTE, title: "Daily generation ceiling reached, new generations refused to students until midnight UTC", code: "CEILING_REACHED", facts: { ceiling: cap }, daily: true, phone: `Les ${cap} générations du jour sont toutes utilisées : plus rien de nouveau avant 1 h du matin, abonnés compris.` });
      return { allowed: false, reason: REFUSALS.day[language] };
    }
    reportHeartbeat(cap);
    // The counter is atomic: exactly one request a day crosses this mark.
    if (counted === shared) {
      reportIncident("OFC-QUARTERMASTER", { severity: "warning", route: GUARD_ROUTE, title: "80 percent of the daily generation ceiling consumed", code: "CEILING_80_PERCENT", facts: { consumed: counted, ceiling: cap }, daily: true, phone: `${counted} générations sur ${cap} sont déjà utilisées aujourd'hui. Les comptes gratuits attendent maintenant 1 h du matin, les abonnés continuent.` });
    }
    return { allowed: true };
  } catch (error) {
    console.error("[platform-spend-guard] Exception — fail-open (autorisé):", error instanceof Error ? error.message : error);
    reportIncident("OFC-QUARTERMASTER", { severity: "warning", route: GUARD_ROUTE, title: GUARD_DOWN, code: errorCode(error), facts: { pool: "all generations" } });
    return { allowed: true };
  }
}

/**
 * Shared daily ceiling for EVERY route on the free-tier (":free"-suffixed)
 * model chain (lib/ai/openrouter.ts's FREE_MODEL_CHAIN) — currently
 * app/api/dashboard-assistant/route.ts AND app/api/courses/chat/route.ts
 * (plus lib/cache-prewarming.ts's pre-generation pass). A DIFFERENT kind of
 * constraint from reservePlatformCapacity above: this isn't about dollars,
 * it's that OpenRouter's free models carry their own hard, EXTERNAL,
 * account-wide daily request cap (verified live against OpenRouter's docs:
 * 20 req/min always; 1000 req/day once the account has purchased ≥10
 * credits lifetime — already true here, since this account already spends
 * real money elsewhere — 50/day otherwise).
 *
 * MUST be called by every caller of FREE_MODEL_CHAIN, and only ONE counter
 * for all of them combined — that external cap is a single account-wide
 * bucket, not one per feature. Two features each independently reserving
 * their own 800/day would let combined real traffic reach 1600/day, well
 * past the actual 1000/day OpenRouter enforces — this table/function name
 * kept its original "dashboard_assistant" naming (no migration needed to
 * rename it) even though its scope grew; nothing about the name is
 * dashboard-assistant-specific anymore, it's just history.
 *
 * DEFAULT_DAILY_CEILING is set BELOW the real 1000/day external cap
 * (deliberately, with real margin) so this app self-throttles with one
 * calm, friendly message before OpenRouter itself starts hard-429ing
 * unpredictably once the actual external limit is hit.
 */
const FREE_TIER_DEFAULT_DAILY_CEILING = 800;

export async function reserveFreeTierCapacity(): Promise<PlatformCapacityResult> {
  if (!isSupabaseConfigured()) return { allowed: true };
  if (process.env.NODE_ENV === "development") return { allowed: true };

  const cap = Number(process.env.DASHBOARD_ASSISTANT_DAILY_CEILING) || FREE_TIER_DEFAULT_DAILY_CEILING;

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.rpc("reserve_dashboard_assistant_request", {
      p_date: todayDateString(),
      p_cap: cap,
    });

    if (error) {
      console.error("[platform-spend-guard] Échec réservation modèle gratuit — fail-open (autorisé):", error.message);
      return { allowed: true };
    }
    if (data === null) {
      console.warn(`[platform-spend-guard] 🔴 Plafond quotidien des modèles gratuits atteint (${cap} requêtes, tous usages confondus).`);
      reportIncident("OFC-QUARTERMASTER", { severity: "warning", route: GUARD_ROUTE, title: "Daily ceiling of the free models reached, the Copilots lose their last line of support until midnight UTC", code: "FREE_CEILING_REACHED", facts: { ceiling: cap }, daily: true });
      return {
        allowed: false,
        reason: "Les modèles gratuits ont atteint leur capacité pour aujourd'hui — réessaie dans quelques heures.",
      };
    }
    return { allowed: true };
  } catch (error) {
    console.error("[platform-spend-guard] Exception assistant gratuit — fail-open (autorisé):", error instanceof Error ? error.message : error);
    return { allowed: true };
  }
}
