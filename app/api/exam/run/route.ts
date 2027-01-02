import { logActivity } from "@/lib/activity-log";
import crypto from "crypto";
import { requirePaidPlan } from "@/lib/subscription";
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { OpenRouterError } from "@/lib/ai/openrouter";
import { buildExamStyleAdaptedSystemPrompt, type ExamCourseInput } from "@/lib/ai/exam-prompts";
import { ExamGenerationSchema, ExamQuestionSchema, ExamStyleProfileSchema, type ExamStyleProfile } from "@/lib/ai/exam-schemas";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { errorMessage, sanitizeForPostgres } from "@/lib/course-generation-shared";
import { BATCH_ACCENTS } from "@/lib/ai/studio-qcm-focus";
import { reserveExam } from "@/lib/subscription";
import { quotaBlockedResponse } from "@/lib/quota-response";
import { computeExamContentHash, lookupExamCache, recordExamCacheHit, storeExamCache } from "@/lib/exam-content-cache";
import { lookupExamVariations, insertExamVariation, recordExamVariationHit } from "@/lib/exam-content-variations";
import { poolExamQuestions, convertExamQuestionToHarvestableQcm, examQuestionKey, type ExamQuestion } from "@/lib/exam-pooling";
import { lookupHarvestedQcms, storeHarvestedQcms } from "@/lib/exam-harvested-qcms";
import { examRepeatsSeenQuestion, loadSeenQuestionKeys, verifySourceCourse } from "@/lib/exam-question-bank";
import { bankProfileFor, styleFormatShares } from "@/lib/exam-bank-profiles";
import { verifyStyleProfileSeal } from "@/lib/exam-style-seal";
import { contentLanguageDirective, parseContentLanguage, type ContentLanguage } from "@/lib/ai/language-directive";
import { createSynthesisRunToken, sealRunPayload, verifyRunPayload, verifySynthesisRunToken } from "@/lib/synthesis-run-token";
import { assignFormats, normalizeFormatCounts, questionFormat, splitByShares, subtractFormats, type FormatCounts } from "@/lib/exam-formats";
import { errorCode, reportIncident } from "@/lib/military/report";
import {
  EXAM_TARGET_TOTAL,
  MAX_EXAM_VARIATIONS,
  EXAM_JOB_QUESTIONS,
  MODULE_EXAM_REGENERATE_CAP,
  MODULE_EXAM_REGENERATIONS_USED,
  buildJobInputs,
  canonicalExamSystemPrompt,
  friendlyOpenRouterErrorMessage,
  generateExamJob,
  refundRegeneration,
  reserveModuleExamRegeneration,
  type EligibleCourseRow,
  type SupabaseAdmin,
} from "@/lib/exam-generation";
import { plainFailure, studentErrorMessage } from "@/lib/plain-failure";
import { concludeRun, examIdOf, isGivenBack, openRun, refundRun, runState, settleRun, type ModuleRun } from "@/lib/run-reservation";

/**
 * CLIENT-ORCHESTRATED EXAM RUN (2026-10-04) — replaces the single long
 * request for the Examen de Module.
 *
 * Real failure: with 10-50 selected courses the one-shot route had to run
 * every shortfall generation inside ONE function invocation; on a slow
 * provider a batch hit its per-call timeout and the student got "MedArt
 * Neural Engine met trop de temps à répondre" with nothing to show for the
 * minutes spent. Now:
 *
 *  - plan: same validation, quota/regeneration reservation, cache and
 *    variation-pool lookups and pooling as before; returns the pooled
 *    questions (sealed) and a list of small JOBS (≤5 questions each over
 *    ≤5 courses, or one slice of a long course) — or the finished exam
 *    directly on a cache hit.
 *  - batch: ONE job per request, a whole function invocation each (same
 *    model, prompts, schema and validation as before). The browser runs many
 *    in parallel under the adaptive run governor and silently retries a
 *    failed or short job, so no single slow call can sink the exam.
 *  - assemble: verifies every sealed payload (nothing the client invents is
 *    accepted), validates, saves exactly like the one-shot route.
 *  - refund: a run abandoned by the client gives its quota back (once).
 *
 * A run ends with its exam delivered OR its quota given back, never both,
 * whichever server answers and however often it is asked
 * (lib/run-reservation.ts). An exam is stored under an id drawn from its run:
 * when only the answer was lost on the way, asking again finds it.
 *
 * Every step is bound to the run token (user, module and a digest of the
 * request parameters), so batch calls cannot be made outside a reserved run.
 *
 * SHARED QUESTION BANK (lib/exam-question-bank.ts): every question a batch
 * of a bank-profile run generates (the canonical exam, or a sealed
 * reference-exam archetype — lib/exam-bank-profiles.ts) is filed under its
 * source course — jobs over several courses included — so the plan of ANY
 * later exam of the same profile covering that course (another student,
 * another selection) pools it at 0 tokens and generates only the per-course
 * shortfall. A student is never given a question again that one of their
 * recent exams of this module already had: the plan draws other bank
 * questions, or generates new ones that deepen the bank.
 *
 * NO STUDENT SETTINGS: every exam is the canonical one (lib/exam-generation.ts
 * canonicalExamSystemPrompt) or follows a reference exam's style. A
 * `preferences` field sent by an older page is ignored.
 *
 * EVERY JOB IS A STUDIO BATCH (2026-11-18): 5 questions written from the
 * course itself (its raw text, never the simplified Explication), the whole
 * course in the prompt up to the Studio's own source cap, the job's focus
 * zone and accent in its instruction — exactly how the Studio « Examen QCM »
 * aims each of its batches (lib/ai/studio-qcm.ts). A job used to see only a
 * 24k-char slice of the Explication, with no zone and no accent.
 */

export const runtime = "nodejs";
export const maxDuration = 300;

const JOB_QUESTIONS = EXAM_JOB_QUESTIONS;
const JOB_MAX_COURSES = 5;
const JOB_MAX_SEGMENTS = 12;
const MAX_FINAL_QUESTIONS = 60;
/** Batch calls one run may make (jobs + silent retries), per server instance. */
const RUN_BATCH_LIMIT = { limit: 120, windowMs: 30 * 60_000 };
/** Filing a batch's questions in the bank never holds back its answer (questions already paid for) longer than this. */
const BANK_WRITE_TIMEOUT_MS = 5_000;

/** `promise`, or undefined once `ms` have passed — the timer is cleared either way. */
async function withinTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), ms)))]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

interface ExamJob {
  courseIds: number[];
  count: number;
  /** [index, of]: the job covers that slice of its single course's text. */
  segment: [number, number] | null;
  /** How many questions of each format (lib/exam-formats.ts) the job asks for — planned from the exam-level mix. */
  formats?: FormatCounts;
  /** Per course (same order as courseIds): questions the shared bank already holds for it — see jobInputs. */
  depths?: number[];
  /** The job's accent among the Studio's six (lib/ai/studio-qcm-focus.ts), set by the plan. */
  accent?: number;
  /** [position, of]: the job's place among the exam's lots, set by the plan. */
  lot?: [number, number];
}

interface RunParams {
  moduleId: number;
  courseIds: number[];
  isVariation: boolean;
  styleProfile?: ExamStyleProfile;
  /** Its own prompt (a reference-exam style): never the canonical exam cache. */
  isPersonalized: boolean;
  /** The shared bank it pools from and files into (lib/exam-bank-profiles.ts); null = a reference-exam profile without a valid seal, no bank. */
  bankProfile: string | null;
  tokenType: string;
  /**
   * Content language. English is generated from scratch: the shared exam
   * cache, the variation pool, the Studio QCMs and the question banks are
   * all French, so none of them is read or written for it.
   */
  language: ContentLanguage;
}

type ParsedParams = { ok: true; params: RunParams } | { ok: false; response: NextResponse };

function bad(error: string, status = 400): NextResponse {
  return NextResponse.json({ success: false, error }, { status });
}

function parseParams(body: Record<string, unknown>, userId: string): ParsedParams {
  const { moduleId, courseIds, variation, styleProfile: rawStyle, styleProfileSeal, language: rawLanguage } = body;
  const language = parseContentLanguage(rawLanguage);
  const english = language === "en";
  if (typeof moduleId !== "number" || !Number.isFinite(moduleId)) return { ok: false, response: bad("'moduleId' est requis et doit être un nombre.") };
  if (!Array.isArray(courseIds) || courseIds.length === 0 || courseIds.length > 200 || !courseIds.every((id) => typeof id === "number" && Number.isFinite(id))) {
    return { ok: false, response: bad("'courseIds' est requis (tableau d'identifiants non vide).") };
  }
  let styleProfile: ExamStyleProfile | undefined;
  if (rawStyle !== undefined && rawStyle !== null) {
    const parsed = ExamStyleProfileSchema.safeParse(rawStyle);
    if (!parsed.success) return { ok: false, response: bad("'styleProfile' est invalide.") };
    styleProfile = parsed.data;
  }
  const ids = Array.from(new Set(courseIds as number[])).sort((a, b) => a - b);
  const isVariation = variation === true;
  // A reference-exam profile is browser-sent prompt text: only the exact
  // profile the analysis sealed for THIS student may use (and write into) its
  // archetype's shared bank — any other is generated fresh, without a bank.
  const bankProfile = english || (styleProfile && !verifyStyleProfileSeal(userId, styleProfile, styleProfileSeal)) ? null : bankProfileFor(styleProfile);
  const digest = crypto
    .createHash("sha256")
    // `preferences: null` keeps the digest of standard and reference-exam runs planned before student settings were removed, so they finish across a deploy.
    // `language` only for English, so a French run's digest is unchanged.
    .update(JSON.stringify({ ids, isVariation, styleProfile: styleProfile ?? null, preferences: null, bankProfile, ...(english ? { language } : {}) }))
    .digest("base64url")
    .slice(0, 22);
  return {
    ok: true,
    params: {
      moduleId,
      courseIds: ids,
      isVariation,
      styleProfile,
      isPersonalized: Boolean(styleProfile) || english,
      bankProfile,
      tokenType: `exam:${digest}`,
      language,
    },
  };
}

async function loadCourses(supabase: SupabaseAdmin, userId: string, moduleId: number, ids: number[], withQcms: boolean): Promise<EligibleCourseRow[]> {
  const { data, error } = await supabase
    .from("studio_courses")
    .select(withQcms ? "id, title, explication, raw_text, qcms" : "id, title, explication, raw_text")
    .eq("user_id", userId)
    .eq("curriculum_module_id", moduleId)
    .in("id", ids)
    .order("id", { ascending: true });
  if (error) throw new Error(`Lecture échouée : ${error.message}`);
  return ((data ?? []) as unknown as EligibleCourseRow[]).map((c) => ({ ...c, qcms: withQcms ? c.qcms : null }));
}

/** Final exam size: 40, or one question per course past 40 courses (max 60). */
function finalTarget(courseCount: number): number {
  return Math.min(MAX_FINAL_QUESTIONS, Math.max(EXAM_TARGET_TOTAL, courseCount));
}

/** Small courses are packed together (≤5 questions, ≤5 courses per job); a course needing more is split into slices of its own text. */
function planJobs(needs: { id: number; count: number }[]): ExamJob[] {
  const jobs: ExamJob[] = [];
  let pack: ExamJob | null = null;
  for (const need of needs) {
    if (need.count <= 0) continue;
    if (need.count > JOB_QUESTIONS) {
      const slices = Math.min(JOB_MAX_SEGMENTS, Math.ceil(need.count / JOB_QUESTIONS));
      for (let i = 0; i < slices; i++) {
        const count = Math.floor(need.count / slices) + (i < need.count % slices ? 1 : 0);
        jobs.push({ courseIds: [need.id], count, segment: slices > 1 ? [i, slices] : null });
      }
      continue;
    }
    if (!pack || pack.count + need.count > JOB_QUESTIONS || pack.courseIds.length >= JOB_MAX_COURSES) {
      pack = { courseIds: [], count: 0, segment: null };
      jobs.push(pack);
    }
    pack.courseIds.push(need.id);
    pack.count += need.count;
  }
  return jobs;
}

/** Spreads `total` questions over courses, capped per course by `caps` (round-robin, in course order). */
function distribute(courseIds: number[], total: number, caps: Map<number, number>): { id: number; count: number }[] {
  const counts = new Map(courseIds.map((id) => [id, 0]));
  let left = total;
  while (left > 0) {
    let progressed = false;
    for (const id of courseIds) {
      if (left === 0) break;
      if (counts.get(id)! < (caps.get(id) ?? Infinity)) {
        counts.set(id, counts.get(id)! + 1);
        left--;
        progressed = true;
      }
    }
    if (!progressed) break;
  }
  return courseIds.map((id) => ({ id, count: counts.get(id)! }));
}

function examRun(userId: string, params: RunParams, token: string): ModuleRun {
  return { kind: "exam", token, userId, isVariation: params.isVariation };
}

/** The run can no longer generate nor deliver anything. */
const runIsOver = () => bad("Cette génération est déjà terminée.", 409);

/** The exam is being stored, or the database cannot say whether it was: the browser asks again in a moment. */
const notSettledYet = () => NextResponse.json({ success: false, pending: true, error: "Ton examen est en cours d'enregistrement." }, { status: 409 });

const notSaved = () => bad("L'examen a été généré mais n'a pas pu être sauvegardé. Réessaie.", 500);

async function regenerationsRemainingFor(supabase: SupabaseAdmin, userId: string): Promise<number | undefined> {
  const { data, error } = await supabase.from("profiles").select("module_exam_regenerations_used").eq("id", userId).maybeSingle();
  if (error) return undefined;
  const used = Number((data as { module_exam_regenerations_used?: number | null } | null)?.module_exam_regenerations_used ?? 0);
  return Math.max(0, MODULE_EXAM_REGENERATE_CAP - used);
}

const EXAM_COLUMNS = "id, selected_courses, content, created_at";

interface StoredExam {
  id: string;
  selected_courses: unknown;
  content: unknown;
  created_at: string;
}

/** The exam this run has already stored, if any. "unreachable": the database cannot say. */
async function storedExamOf(supabase: SupabaseAdmin, run: ModuleRun): Promise<StoredExam | null | "unreachable"> {
  const { data, error } = await supabase.from("module_generated_exams").select(EXAM_COLUMNS).eq("id", examIdOf(run.token)).eq("user_id", run.userId).maybeSingle<StoredExam>();
  if (!error) return data;
  console.error("[exam/run] Lecture de l'examen échouée:", error.message);
  return "unreachable";
}

async function examAnswer(supabase: SupabaseAdmin, run: ModuleRun, exam: StoredExam): Promise<NextResponse> {
  const regenerationsRemaining = run.isVariation ? await regenerationsRemainingFor(supabase, run.userId) : undefined;
  return NextResponse.json({
    success: true,
    exam: { id: exam.id, selectedCourses: exam.selected_courses, content: exam.content, createdAt: exam.created_at },
    ...(regenerationsRemaining !== undefined ? { regenerationsRemaining } : {}),
  });
}

/**
 * Settles the run as delivered, then saves its exam exactly like the one-shot
 * route (shared cache, variation pool, history row). An exam that could not be
 * stored opens the run again: it can be assembled once more, or given back.
 */
async function deliverExam(
  supabase: SupabaseAdmin,
  run: ModuleRun,
  params: RunParams,
  courses: EligibleCourseRow[],
  content: unknown,
  source: { cached: boolean; fromVariationPool: boolean; contentHash: string; variationIndex: number }
): Promise<NextResponse> {
  const turn = await settleRun(run, "delivering");
  if (isGivenBack(turn)) return runIsOver();
  if (turn === "unreachable") return notSaved();
  if (turn !== "won") return notSettledYet();

  const { userId } = run;
  const selectedCourses = courses.map((course) => ({ id: course.id, title: course.title }));
  if (!source.cached && !params.isVariation && !params.isPersonalized) void storeExamCache(source.contentHash, content, selectedCourses);
  const { data: inserted, error } = await supabase
    .from("module_generated_exams")
    .insert({ id: examIdOf(run.token), user_id: userId, curriculum_module_id: params.moduleId, selected_courses: selectedCourses, content })
    .select(EXAM_COLUMNS)
    .single<StoredExam>();
  // Stored all the same, perhaps: the database's answer can be lost too.
  const exam = inserted ?? (await storedExamOf(supabase, run));
  if (!exam || exam === "unreachable") {
    console.error("[exam/run] Échec sauvegarde:", error);
    reportIncident("SLD-STUDIO", { severity: "warning", route: "/api/exam/run", title: "Exam written but not saved", code: errorCode(error), facts: { tool: "exam", stage: "save" }, userId });
    if (!exam) await concludeRun(run, "open");
    return notSaved();
  }
  await concludeRun(run, "delivered");
  // The shared variation pool stays capped: a student who has seen every
  // stored variation gets a fresh exam, which is not added as a 21st.
  if (params.isVariation && !source.fromVariationPool && !params.isPersonalized && source.variationIndex <= MAX_EXAM_VARIATIONS) {
    const insert = await insertExamVariation(source.contentHash, source.variationIndex, content);
    if (insert.conflict) console.warn("[exam/run] Conflit d'insertion de variation — contenu servi quand même.");
  }
  return examAnswer(supabase, run, exam);
}

function toExamContent(questions: ExamQuestion[]): unknown {
  return sanitizeForPostgres({ questions: questions.map((question, index) => ({ id: `q${index + 1}`, ...question })) });
}

// ─── plan ────────────────────────────────────────────────────────────────

async function handlePlan(userId: string, user: NonNullable<Awaited<ReturnType<typeof getAuthenticatedUser>>>, params: RunParams): Promise<NextResponse> {
  const paidGate = await requirePaidPlan(user.id);
  if (!paidGate.allowed) return quotaBlockedResponse(paidGate);
  const rl = await sharedRateLimit(`exam-generate:${userId}`, RATE_LIMITS.ai);
  if (!rl.allowed) {
    return NextResponse.json({ success: false, error: "Trop de requêtes — réessaie dans quelques minutes." }, { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } });
  }
  const runToken = createSynthesisRunToken(userId, params.moduleId, params.tokenType);
  // No signing secret configured: the client falls back to the one-shot route.
  if (!runToken) return NextResponse.json({ success: false, fallback: true, error: "Mode par lots indisponible." }, { status: 501 });

  const supabase = getSupabaseAdmin();
  if (params.isVariation) {
    const reservation = await reserveModuleExamRegeneration(supabase, userId, MODULE_EXAM_REGENERATE_CAP);
    if (!reservation.ok && !reservation.capped) return bad(reservation.reason, 503);
    if (!reservation.ok) {
      return NextResponse.json(
        { success: false, error: MODULE_EXAM_REGENERATIONS_USED, regenerationsRemaining: 0 },
        { status: 403 }
      );
    }
  }
  const undoRegeneration = async () => {
    if (params.isVariation) await refundRegeneration(supabase, userId);
  };

  let courses: EligibleCourseRow[];
  try {
    courses = await loadCourses(supabase, userId, params.moduleId, params.courseIds, true);
  } catch (error) {
    await undoRegeneration();
    return bad(studentErrorMessage(error), 500);
  }
  if (courses.length === 0) {
    await undoRegeneration();
    return bad("Aucun cours sélectionné trouvé dans ce module.");
  }

  // BILLING RULE: the exam unit is consumed on every generation request —
  // including one served from the shared cache or the variation pool below.
  // The caches cut OUR model bill, never the student's quota.
  const quota = await reserveExam(user);
  if (!quota.allowed) {
    await undoRegeneration();
    return quotaBlockedResponse(quota);
  }
  const run = examRun(userId, params, runToken);
  await openRun(run);
  const serveExam = async (content: unknown, source: Parameters<typeof deliverExam>[5]) => {
    const served = await deliverExam(supabase, run, params, courses, content, source);
    // Nothing was delivered: the unit goes back, exactly like a failed generation.
    if (!served.ok) await refundRun(run);
    return served;
  };

  // Shared cache / variation pool — identical rules to the one-shot route,
  // except that a stored exam is never served to a student who was already
  // given one of its questions: they get bank questions they have not seen.
  const contentHash = computeExamContentHash(courses);
  const seen = params.bankProfile ? await loadSeenQuestionKeys(supabase, userId, params.moduleId) : new Set<string>();
  let existingVariationCount = 0;
  if (!params.isPersonalized) {
    if (!params.isVariation) {
      const cached = await lookupExamCache(contentHash);
      if (cached && !examRepeatsSeenQuestion(cached, seen)) {
        void recordExamCacheHit(contentHash);
        return serveExam(cached, { cached: true, fromVariationPool: false, contentHash, variationIndex: 0 });
      }
    } else {
      const { existing } = await lookupExamVariations(contentHash);
      existingVariationCount = existing.length;
      const unseen = existing.filter((variation) => !examRepeatsSeenQuestion(variation.content, seen));
      if (existing.length >= MAX_EXAM_VARIATIONS && unseen.length > 0) {
        const picked = unseen[Math.floor(Math.random() * unseen.length)];
        void recordExamVariationHit(picked.id);
        return serveExam(picked.content, { cached: false, fromVariationPool: true, contentHash, variationIndex: 0 });
      }
    }
  }

  try {
    const target = finalTarget(courses.length);
    // The exam's format mix (QCS / QCM / combinaisons): reused questions only
    // fill their own format's share, generation covers the rest.
    // A reference exam's own QCS / QCM / combinaison split when its profile states one.
    const styleShares = params.styleProfile ? styleFormatShares(params.styleProfile) : null;
    const formatTargets = styleShares ? splitByShares(target, styleShares) : splitByShares(target);
    const ids = courses.map((c) => c.id);
    let pooled: ExamQuestion[] = [];
    let needs: { id: number; count: number }[];
    let depthById: Map<number, number> | null = null;
    if (!params.bankProfile) {
      // A reference-exam profile without a valid seal: generated from scratch.
      needs = distribute(ids, target, new Map());
    } else {
      // The shared bank of this run's profile (every student's questions
      // written under the same prompt, per course content) — plus, for the
      // canonical exam only, the student's own Studio QCMs — minus what they
      // were already given.
      const bankProfile = params.bankProfile;
      const harvested = await lookupHarvestedQcms(courses, bankProfile);
      depthById = new Map(courses.map((c) => [c.id, harvested.get(c.id)?.length ?? 0]));
      const targetPerCourse = Math.max(1, Math.ceil(EXAM_TARGET_TOTAL / courses.length));
      // Each course's share of the exam, round-robin like generation: every
      // course is covered before any gets a second question, pooled or not.
      const quotas = new Map(distribute(ids, target, new Map(ids.map((id) => [id, targetPerCourse]))).map((share) => [share.id, share.count]));
      const pooling = poolExamQuestions(
        courses.map((c) => ({ id: c.id, title: c.title, qcms: params.isPersonalized ? null : c.qcms, harvestedQcms: harvested.get(c.id) })),
        targetPerCourse,
        formatTargets,
        { exclude: seen, quotas }
      );
      pooled = pooling.pooled.slice(0, MAX_FINAL_QUESTIONS);
      const caps = new Map(pooling.shortfallByCourse.map((s) => [s.id, s.shortfall]));
      needs = distribute(
        pooling.shortfallByCourse.map((s) => s.id),
        Math.max(0, target - pooled.length),
        caps
      );
    }
    const planned = assignFormats(planJobs(needs), subtractFormats(formatTargets, pooled.map(questionFormat)));
    const depths = depthById;
    const jobs = (depths ? planned.map((job) => ({ ...job, depths: job.courseIds.map((id) => depths.get(id) ?? 0) })) : planned)
      // Each job a Studio batch: its accent (the next of the six) and its place among the lots.
      .map((job, index, all) => ({ ...job, accent: index % BATCH_ACCENTS.length, lot: [index + 1, all.length] as [number, number] }));

    if (jobs.length === 0) {
      // Fully covered by already-generated questions: finished right here —
      // and, like a served cache hit, given back if it cannot be saved.
      const result = ExamGenerationSchema.safeParse({ questions: pooled });
      if (result.success) {
        return serveExam(toExamContent(result.data.questions), {
          cached: false,
          fromVariationPool: false,
          contentHash,
          variationIndex: existingVariationCount + 1,
        });
      }
    }

    return NextResponse.json({
      success: true,
      run: {
        token: runToken,
        target,
        pooled: { questions: pooled, seal: sealRunPayload(runToken, JSON.stringify(pooled)) },
        jobs,
      },
    });
  } catch (error) {
    await refundRun(run);
    console.error("[exam/run] Échec du plan:", error);
    reportIncident("SLD-STUDIO", { severity: "warning", route: "/api/exam/run", title: "Exam could not be prepared, student refunded", code: errorCode(error), facts: { tool: "exam", stage: "plan" }, userId });
    return bad(studentErrorMessage(error), 500);
  }
}

// ─── batch ───────────────────────────────────────────────────────────────

function parseJob(raw: unknown, allowed: Set<number>): ExamJob | null {
  if (!raw || typeof raw !== "object") return null;
  const { courseIds, count, segment, formats, depths, accent, lot } = raw as Record<string, unknown>;
  if (!Array.isArray(courseIds) || courseIds.length === 0 || courseIds.length > JOB_MAX_COURSES) return null;
  if (!courseIds.every((id) => typeof id === "number" && allowed.has(id))) return null;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 8) return null;
  let seg: [number, number] | null = null;
  if (segment !== null && segment !== undefined) {
    if (!Array.isArray(segment) || segment.length !== 2 || courseIds.length !== 1) return null;
    const [index, of] = segment as unknown[];
    if (typeof index !== "number" || typeof of !== "number" || !Number.isInteger(index) || !Number.isInteger(of) || of < 2 || of > JOB_MAX_SEGMENTS || index < 0 || index >= of) return null;
    seg = [index, of];
  }
  // Bank depths only choose which part of the student's OWN course text a job
  // reads (jobInputs): anything malformed is ignored and the opening is read.
  const validDepths =
    Array.isArray(depths) && depths.length === courseIds.length && depths.every((depth) => typeof depth === "number" && Number.isInteger(depth) && depth >= 0 && depth <= 100_000)
      ? (depths as number[])
      : undefined;
  // The Studio batch's aim: anything malformed falls back to a valid default (the accent of its slice, no lot number).
  const validAccent = typeof accent === "number" && Number.isInteger(accent) && accent >= 0 && accent < BATCH_ACCENTS.length ? accent : seg ? seg[0] % BATCH_ACCENTS.length : 0;
  const validLot =
    Array.isArray(lot) && lot.length === 2 && lot.every((n) => typeof n === "number" && Number.isInteger(n)) && (lot[0] as number) >= 1 && (lot[0] as number) <= (lot[1] as number) && (lot[1] as number) <= 200
      ? ([lot[0], lot[1]] as [number, number])
      : undefined;
  // A re-queued job comes back with a smaller count: its tally is rescaled, never trusted as-is.
  return {
    courseIds: courseIds as number[],
    count,
    segment: seg,
    formats: normalizeFormatCounts(formats, count),
    ...(validDepths ? { depths: validDepths } : {}),
    accent: validAccent,
    ...(validLot ? { lot: validLot } : {}),
  };
}

async function handleBatch(run: ModuleRun, params: RunParams, rawJob: unknown): Promise<NextResponse> {
  const { userId, token: runToken } = run;
  const job = parseJob(rawJob, new Set(params.courseIds));
  if (!job) return bad("Lot invalide.");
  const rl = rateLimit(`exam-run:${runToken}`, RUN_BATCH_LIMIT);
  if (!rl.allowed) return NextResponse.json({ success: false, error: "Trop de lots pour cette génération." }, { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } });
  const state = await runState(run);
  if (state !== "open" && state !== "unreachable") return runIsOver();

  const supabase = getSupabaseAdmin();
  let courses: EligibleCourseRow[];
  try {
    courses = await loadCourses(supabase, userId, params.moduleId, job.courseIds, false);
  } catch (error) {
    return bad(studentErrorMessage(error), 500);
  }
  if (courses.length === 0) return bad("Cours introuvables pour ce lot.", 404);

  const depths = job.depths;
  const { inputs, zone } = buildJobInputs(courses, job.segment, depths ? new Map(job.courseIds.map((id, index) => [id, depths[index]])) : null);
  // The professor's style, or (undefined) the canonical prompt — generateExamJob's default.
  const styledPrompt = params.styleProfile ? buildExamStyleAdaptedSystemPrompt(inputs, params.styleProfile) : undefined;
  // English: the same prompt plus the language directive; generateExamJob then turns the
  // method's French commands and literals into English, closes the lot's instruction with
  // the English lock and translates any French left in the questions (lib/ai/english-guard.ts).
  // French stays byte-identical.
  const systemPrompt =
    params.language === "en" ? (styledPrompt ?? canonicalExamSystemPrompt(inputs)) + contentLanguageDirective("en") : styledPrompt;

  try {
    // Several courses in one job that feeds a bank: each question names its source course.
    const bankProfile = params.bankProfile;
    const askSource = bankProfile !== null && courses.length > 1;
    const { questions, sources } = await generateExamJob(
      inputs,
      job.count,
      params.isVariation,
      systemPrompt,
      job.formats,
      Boolean(params.styleProfile),
      askSource,
      { zone, accent: job.accent ?? 0, ...(job.lot ? { lot: job.lot } : {}) },
      params.language
    );
    // Canonical and archetype questions feed their shared bank, each under the
    // course it was written from (`inputs` and the prompt list the courses in
    // `courses` order); a question no course can be verified for stays out.
    if (bankProfile) {
      const entries = questions.flatMap((question, index) => {
        const source = verifySourceCourse(question, sources[index], inputs);
        return source === null ? [] : [{ course: courses[source], qcm: sanitizeForPostgres(convertExamQuestionToHarvestableQcm(question, 0, bankProfile)) }];
      });
      await withinTimeout(storeHarvestedQcms(entries), BANK_WRITE_TIMEOUT_MS);
    }
    return NextResponse.json({ success: true, questions, seal: sealRunPayload(runToken, JSON.stringify(questions)) });
  } catch (error) {
    if (error instanceof OpenRouterError) {
      return NextResponse.json({ success: false, error: friendlyOpenRouterErrorMessage(error) }, { status: error.status >= 400 && error.status < 600 ? error.status : 502 });
    }
    console.warn("[exam/run] Lot en échec:", errorMessage(error));
    return bad(studentErrorMessage(error), 502);
  }
}

// ─── assemble ────────────────────────────────────────────────────────────

interface SealedQuestions {
  questions: unknown;
  seal: unknown;
}

function openSealed(runToken: string, sealed: unknown): ExamQuestion[] | null {
  if (!sealed || typeof sealed !== "object") return null;
  const { questions, seal } = sealed as SealedQuestions;
  if (!Array.isArray(questions) || !verifyRunPayload(runToken, JSON.stringify(questions), seal)) return null;
  const valid: ExamQuestion[] = [];
  for (const q of questions) {
    const parsed = ExamQuestionSchema.safeParse(q);
    if (parsed.success) valid.push(parsed.data);
  }
  return valid;
}

async function handleAssemble(run: ModuleRun, params: RunParams, body: Record<string, unknown>): Promise<NextResponse> {
  const { userId, token: runToken } = run;
  const pooled = openSealed(runToken, body.pooled);
  const batches = Array.isArray(body.batches) ? body.batches.slice(0, 200) : null;
  if (!pooled || !batches) return bad("Résultats de génération invalides.", 400);
  const generated: ExamQuestion[] = [];
  for (const batch of batches) {
    const opened = openSealed(runToken, batch);
    if (!opened) return bad("Résultats de génération invalides.", 400);
    generated.push(...opened);
  }

  const supabase = getSupabaseAdmin();
  // Asked again after its answer was lost: the exam is there already.
  const stored = await storedExamOf(supabase, run);
  if (stored === "unreachable") return notSettledYet();
  if (stored) return examAnswer(supabase, run, stored);

  // Never twice in one exam, and never a question this student was already
  // given — even one a model happened to write again (pooled ones were
  // already left out at plan time).
  const alreadyGiven = params.bankProfile ? await loadSeenQuestionKeys(supabase, userId, params.moduleId) : new Set<string>();
  const keys = new Set<string>();
  const merged = [...pooled, ...generated].filter((q) => {
    const key = examQuestionKey(q);
    if (keys.has(key) || alreadyGiven.has(key)) return false;
    keys.add(key);
    return true;
  });
  const result = ExamGenerationSchema.safeParse({ questions: merged.slice(0, MAX_FINAL_QUESTIONS) });
  if (!result.success) {
    return NextResponse.json({ success: false, error: "Pas encore assez de questions valides.", count: merged.length }, { status: 422 });
  }

  let courses: EligibleCourseRow[];
  try {
    courses = await loadCourses(supabase, userId, params.moduleId, params.courseIds, false);
  } catch (error) {
    return bad(studentErrorMessage(error), 500);
  }

  const contentHash = computeExamContentHash(courses);
  const variationIndex = params.isVariation && !params.isPersonalized ? (await lookupExamVariations(contentHash)).existing.length + 1 : 0;
  return deliverExam(supabase, run, params, courses, toExamContent(result.data.questions), { cached: false, fromVariationPool: false, contentHash, variationIndex });
}

// ─── refund ──────────────────────────────────────────────────────────────

async function handleRefund(run: ModuleRun): Promise<NextResponse> {
  const { userId } = run;
  const supabase = getSupabaseAdmin();
  // The browser never heard of its exam, but it is there: handed over, not given back.
  const stored = await storedExamOf(supabase, run);
  if (stored === "unreachable") return notSettledYet();
  if (stored) return examAnswer(supabase, run, stored);

  const turn = await refundRun(run);
  if (turn === "unreachable" || turn === "delivering" || turn === "delivered") return notSettledYet();
  // The browser only comes here once every retry is spent: a single failed batch is never an anomaly.
  if (turn === "won") reportIncident("SLD-STUDIO", { severity: "warning", route: "/api/exam/run", title: "Exam not delivered after every retry, student refunded", code: "EXAM_ABANDONED", facts: { tool: "exam" }, userId });
  const regenerationsRemaining = run.isVariation ? await regenerationsRemainingFor(supabase, userId) : undefined;
  return NextResponse.json({ success: true, refunded: true, ...(regenerationsRemaining !== undefined ? { regenerationsRemaining } : {}) });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const user = await getAuthenticatedUser();
    if (!user) return bad("Tu dois être connecté(e).", 401);
    if (!isSupabaseConfigured()) return bad("Supabase n'est pas configuré sur le serveur.", 500);

    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await request.json();
      body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch (error) {
      return bad(plainFailure("request", error));
    }
    const parsedParams = parseParams(body, user.id);
    if (!parsedParams.ok) return parsedParams.response;
    const params = parsedParams.params;

    if (body.action === "plan") {
      logActivity(user.id, "exam");
      return await handlePlan(user.id, user, params);
    }

    const runToken = body.runToken;
    if (typeof runToken !== "string" || !verifySynthesisRunToken(runToken, user.id, params.moduleId, params.tokenType)) {
      return bad("Session de génération expirée — relance la génération.", 403);
    }
    const run = examRun(user.id, params, runToken);
    if (body.action === "batch") return await handleBatch(run, params, body.job);
    if (body.action === "assemble") return await handleAssemble(run, params, body);
    if (body.action === "refund") return await handleRefund(run);
    return bad("Action inconnue.");
  } catch (error) {
    console.error("[exam/run] Exception non interceptée:", error);
    reportIncident("SLD-STUDIO", { severity: "warning", route: "/api/exam/run", title: "Exam request stopped by an unexpected server error", code: errorCode(error), facts: { tool: "exam" } });
    return bad(studentErrorMessage(error), 500);
  }
}
