import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { NextRequest } from "next/server";
import { tables, units } from "../explication/cloud";
import { session } from "../explication/session";
import { refusedTables } from "../slides/fake-cloud";
import { GET as overview } from "@/app/api/dashboard/overview/route";
import { POST as generate } from "@/app/api/flashcards/generate/route";
import { GET as pool } from "@/app/api/flashcards/pool/route";
import { POST as rate } from "@/app/api/flashcards/ratings/route";
import { GET as due } from "@/app/api/srs/due/route";
import { normalizeText, sha256 } from "@/lib/content-similarity";
import { cardDueAt, inReviewOrder, withRating, type CardMemory } from "@/lib/study/card-memory";

/** What comes back to be reviewed: the questions whose day has come, the cards in the order they are worth seeing, and never a generation used without a word. */

const ME = "00000000-0000-4000-8000-00000000000a";
const OTHER = "00000000-0000-4000-8000-00000000000b";
const MINUTE = 60_000;
const DAY = 86_400_000;
const START = Date.parse("2027-01-10T08:00:00.000Z");
const at = (days: number) => new Date(START + days * DAY).toISOString();

/** The model that writes flashcards. */
let written = 0;
const cloud = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes("openrouter.ai")) return cloud(input, init);
  written += 1;
  const flashcards = Array.from({ length: 16 }, (_, i) => ({ question: `Question écrite ${written}.${i} ?`, answer: `Réponse écrite ${written}.${i}.` }));
  return Response.json({ id: "x", model: "m", choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify({ flashcards }) } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.001 } });
};

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: START });
  tables.clear();
  refusedTables.clear();
  units.clear();
  written = 0;
  session.userId = ME;
});
afterEach(() => mock.timers.reset());

// ─── questions ─────────────────────────────────────────────────────────────

const qcm = (id: number) => ({ id, question: `Question ${id} ?`, options: [{ label: "A", text: "Oui" }, { label: "B", text: "Non" }], reponsesCorrectes: ["A"], explication: {} });
const qroc = (id: number) => ({ id, question: `QROC ${id} ?`, reponseOfficielle: "Réponse" });
const course = (id: number, n: number, user_id = ME) => ({
  id,
  user_id,
  title: `Cours ${id}`,
  curriculum_module_id: 40 + id,
  updated_at: at(-1),
  qcms: { titre_section: "", qcms: Array.from({ length: n }, (_, i) => qcm(i + 1)), qrocs: [qroc(1)] },
});
const answered = (courseId: number | string, qcmId: string, days: number, user_id = ME) => ({
  id: `${courseId}-${qcmId}`,
  user_id,
  course_slug: typeof courseId === "number" ? `studio-course-${courseId}` : courseId,
  qcm_id: qcmId,
  is_correct: false,
  leitner_box: 1,
  next_review_at: at(days),
  attempted_at: at(days - 1),
});
interface Due {
  success: boolean;
  error?: string;
  total: number;
  items: { courseSlug: string; qcmId: string; courseId: number; courseTitle: string; moduleId: number; qcm?: { question: string }; qroc?: { question: string } }[];
}
const readDue = async () => {
  const res = await due();
  return { status: res.status, body: (await res.json()) as Due };
};
const dueOnDashboard = async () => ((await (await overview()).json()) as { overview: { qcm: { dueForReview: number; answeredTotal: number } } }).overview.qcm;

test("the questions whose day has come are listed, the longest overdue first, ready to be answered", async () => {
  tables.set("studio_courses", [course(1, 5), course(2, 5), course(3, 5, OTHER)]);
  tables.set("qcm_attempts", [answered(1, "qcm-2", -1), answered(2, "qroc-1", -3), answered(1, "qcm-4", -2), answered(1, "qcm-5", 2), answered(3, "qcm-1", -9, OTHER), answered("gastrite", "qcm-1", -9)]);
  const { status, body } = await readDue();
  assert.equal(status, 200);
  assert.equal(body.total, 3);
  assert.deepEqual(body.items.map((item) => [item.courseId, item.qcmId, item.moduleId, item.courseTitle, (item.qcm ?? item.qroc)!.question]), [
    [2, "qroc-1", 42, "Cours 2", "QROC 1 ?"],
    [1, "qcm-4", 41, "Cours 1", "Question 4 ?"],
    [1, "qcm-2", 41, "Cours 1", "Question 2 ?"],
  ]);
  assert.equal((await dueOnDashboard()).dueForReview, 3);
});

test("what can no longer be opened is put aside, stays in the results, and is never due again", async () => {
  tables.set("studio_courses", [course(1, 3)]);
  // A deleted course, and a question that the course no longer has.
  tables.set("qcm_attempts", [answered(9, "qcm-1", -5), answered(9, "qcm-2", 3), answered(1, "qcm-8", -4), answered(1, "qcm-3", -1)]);
  // The dashboard does not count the deleted course, even before this screen is opened.
  assert.equal((await dueOnDashboard()).dueForReview, 2);
  const { body } = await readDue();
  assert.deepEqual([body.total, body.items.map((item) => item.qcmId)], [1, ["qcm-3"]]);
  const left = tables.get("qcm_attempts") as { id: string; next_review_at: string; leitner_box: number }[];
  assert.deepEqual(left.map((row) => [row.id, row.next_review_at.slice(0, 4), row.leitner_box]), [["9-qcm-1", "2999", 1], ["9-qcm-2", "2027", 1], ["1-qcm-8", "2999", 1], ["1-qcm-3", "2027", 1]]);
  const counted = await dueOnDashboard();
  assert.deepEqual([counted.dueForReview, counted.answeredTotal], [1, 4]);
});

test("twenty questions at a time, out of all those that are due, and only the courses needed are read", async () => {
  tables.set("studio_courses", Array.from({ length: 30 }, (_, i) => course(i + 1, 5)));
  tables.set("qcm_attempts", Array.from({ length: 30 }, (_, i) => [1, 2, 3, 4, 5].map((n) => answered(i + 1, `qcm-${n}`, -40 + i))).flat());
  const { body } = await readDue();
  assert.equal(body.total, 150);
  assert.equal(body.items.length, 20);
  assert.deepEqual([...new Set(body.items.map((item) => item.courseId))], [1, 2, 3, 4]);
});

test("a database that does not answer is said, never shown as « nothing to review »", async () => {
  tables.set("studio_courses", [course(1, 3)]);
  tables.set("qcm_attempts", [answered(1, "qcm-3", -1)]);
  for (const table of ["qcm_attempts", "studio_courses"]) {
    refusedTables.set(table, "57014");
    const { status, body } = await readDue();
    assert.equal(status, 500);
    assert.equal(body.success, false);
    assert.doesNotMatch(body.error!, /refused|57014/);
    refusedTables.clear();
  }
  session.userId = null;
  assert.equal((await readDue()).status, 401);
});

// ─── cards ─────────────────────────────────────────────────────────────────

test("a card comes back sooner when it was hard, later when it was easy", () => {
  const seen = (...ratings: [rating: "hard" | "medium" | "easy", days: number][]) => ratings.reduce((memory: CardMemory, [rating, days]) => withRating(memory, "c", rating, START + days * DAY), {});
  const back = (memory: CardMemory) => Math.round((cardDueAt(memory.c) - memory.c[1] * 1000) / DAY);
  assert.equal(back(seen(["hard", 0])), 1);
  assert.equal(back(seen(["medium", 0])), 3);
  assert.equal(back(seen(["easy", 0])), 7);
  assert.equal(back(seen(["easy", 0], ["easy", 7], ["easy", 21])), 30);
  assert.equal(back(seen(["easy", 0], ["hard", 7])), 1);
  // A change of mind within the minute replaces the rating, it does not add to it.
  const changed = withRating(seen(["easy", 0]), "c", "medium", START + 20_000);
  assert.equal(back(changed), 3);
  // An older rating, sent late, does not replace a newer one.
  assert.deepEqual(withRating(seen(["easy", 5]), "c", "hard", START), seen(["easy", 5]));
});

test("a session opens on the cards whose day has come, then the ones never rated", () => {
  const memory: CardMemory = { late: [1, START / 1000 - 9 * 86_400, 1], due: [2, START / 1000 - 4 * 86_400, 1], known: [5, START / 1000 - 86_400, 4], soon: [1, START / 1000 - 60, 1] };
  const cards = ["known", "new-1", "due", "soon", "new-2", "late"].map((id) => ({ id }));
  const { now, later } = inReviewOrder(cards, memory, START);
  assert.deepEqual(now.map((card) => card.id), ["late", "due", "new-1", "new-2"]);
  assert.deepEqual(later.map((card) => card.id), ["soon", "known"]);
});

const served = (id: string, lang?: "en") => ({ id, question: `Carte ${id} ?`, answer: "Réponse", ...(lang && { lang }) });
const cardsCourse = (id: number, queue: string[], extra: Record<string, unknown> = {}) => ({ id, user_id: ME, title: `Cours ${id}`, curriculum_module_id: 7, explication: `Explication du cours ${id}.`, flashcard_queue: queue.map((card) => served(card)), ...extra });
const chosen = () => tables.set("profiles", [{ id: ME, flashcard_active_module_ids: [7], flashcard_active_course_ids: [] }]);
const post = (body: unknown) => new NextRequest("https://app.test/api", { method: "POST", body: JSON.stringify(body) });
const readPool = async () => (await (await pool(new NextRequest("https://app.test/api/flashcards/pool?language=fr"))).json()) as { items: { id: string; courseId: number }[]; toReview: number };

test("the ratings are kept by course, for the student's own courses only, and decide the next session", async () => {
  chosen();
  tables.set("studio_courses", [cardsCourse(1, ["a", "b", "c"]), cardsCourse(2, ["d"]), cardsCourse(3, ["x"], { user_id: OTHER })]);
  const ratings = [
    { cardId: "a", courseId: 1, rating: "easy", ageMs: 8 * DAY },
    { cardId: "b", courseId: 1, rating: "easy", ageMs: MINUTE },
    { cardId: "d", courseId: 2, rating: "hard", ageMs: 5 * DAY },
    { cardId: "x", courseId: 3, rating: "hard", ageMs: 5 * DAY },
    { cardId: "c", courseId: 1, rating: "perfect", ageMs: 0 },
  ];
  assert.deepEqual(await (await rate(post({ account: ME, ratings }))).json(), { success: true, kept: 3 });
  const kept = tables.get("user_sync_documents") as { user_id: string; namespace: string; doc_key: string; data: CardMemory }[];
  assert.deepEqual(kept.map((row) => [row.user_id, row.namespace, row.doc_key, Object.keys(row.data).sort()]), [
    [ME, "card-memory", "1", ["a", "b"]],
    [ME, "card-memory", "2", ["d"]],
  ]);
  const { items, toReview } = await readPool();
  assert.deepEqual(items.map((item) => [item.id, item.courseId]), [["d", 2], ["a", 1], ["c", 1], ["b", 1]]);
  assert.equal(toReview, 3);
  assert.equal((await rate(post({ account: OTHER, ratings }))).status, 409);
});

test("without the table that remembers, or while it does not answer, the cards still open", async () => {
  chosen();
  tables.set("studio_courses", [cardsCourse(1, ["a", "b"])]);
  const ratings = [{ cardId: "a", courseId: 1, rating: "easy", ageMs: 0 }];
  refusedTables.set("user_sync_documents", "PGRST205");
  assert.equal((await rate(post({ ratings }))).status, 200);
  assert.deepEqual((await readPool()).items.map((item) => item.id).sort(), ["a", "b"]);
  // In difficulty: the phone keeps the rating and sends it again.
  refusedTables.set("user_sync_documents", "57014");
  assert.equal((await rate(post({ ratings }))).status, 500);
  assert.equal((await readPool()).toReview, 2);
});

// ─── generations ───────────────────────────────────────────────────────────

const setOf = (id: number, n: number, first: string[] = []) => ({
  content_hash: sha256(normalizeText(`Explication du cours ${id}.`)),
  cards_data: [...first.map((card) => ({ question: `Carte ${card} ?`, answer: "Réponse" })), ...Array.from({ length: n }, (_, i) => ({ question: `Inédite ${id}.${i} ?`, answer: "Réponse" }))],
});
const subscribed = () => tables.set("subscriptions", [{ user_id: ME, plan: "individual_monthly", status: "active", period_end: at(20), generations_period_start: at(-1), generations_used: 0, free_courses_used: 0 }]);
interface Batch {
  success: boolean;
  items: { id: string; courseId: number }[];
  units?: number;
}
const ask = async (body: Record<string, unknown>) => (await (await generate(post({ language: "fr", ...body }))).json()) as Batch;
const used = () => units.get(ME) ?? 0;

test("no generation is used without the student's word: the price comes back instead of the cards", async () => {
  chosen();
  subscribed();
  // Never written; written for others, never opened by this student.
  tables.set("studio_courses", [cardsCourse(1, []), cardsCourse(2, [])]);
  tables.set("flashcards_content_cache", [setOf(2, 20)]);
  const asked = await ask({ spend: false });
  assert.deepEqual([asked.success, asked.items.length, asked.units], [true, 0, 2]);
  assert.deepEqual([used(), written], [0, 0]);

  // Agreed: as before, and never more than what was said.
  const batch = await ask({ spend: true });
  assert.equal(batch.items.length, 36);
  assert.deepEqual([used(), written], [2, 1]);
});

test("the cards that cost nothing are given without a question", async () => {
  chosen();
  subscribed();
  tables.set("studio_courses", [cardsCourse(1, ["a"])]);
  tables.set("flashcards_content_cache", [setOf(1, 30, ["a"])]);
  const batch = await ask({ spend: false });
  assert.equal(batch.items.length, 30);
  assert.ok(batch.items.every((item) => item.courseId === 1));
  assert.deepEqual([used(), written], [0, 0]);
  // They are all seen: the next batch has a price.
  const next = await ask({ spend: false });
  assert.deepEqual([next.items.length, next.units], [0, 1]);
  assert.deepEqual([used(), written], [0, 0]);
});

test("a page opened before this version still gets its next cards as it did", async () => {
  chosen();
  subscribed();
  tables.set("studio_courses", [cardsCourse(1, [])]);
  const batch = await ask({});
  assert.equal(batch.items.length, 16);
  assert.deepEqual([used(), written], [1, 1]);
});
