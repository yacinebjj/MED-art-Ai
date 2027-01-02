import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { NextRequest } from "next/server";
import { routes, tables } from "../explication/cloud";
import { session } from "../explication/session";
import { down, refusedTables } from "../slides/fake-cloud";
import { POST as examRoute } from "@/app/api/exam/run/route";
import { POST as summaryRoute } from "@/app/api/workspace/module-synthesis/route";
import { POST as summaryPlan } from "@/app/api/workspace/module-synthesis/plan/route";
import { runExamGeneration, type ExamRunProgress } from "@/lib/exam-run-client";
import { examIdOf, giveBackUnfinishedRuns } from "@/lib/run-reservation";

/**
 * A module exam (and a module summary) ends one way: the student has it, or
 * the unit is back. The real route, the real browser code, and between them a
 * network that loses answers, a database that refuses a write, a page that
 * closes. The clock is played: minutes of waiting take no time.
 */

const MODULE = 41;
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

// A browser: no more than what the run looks at.
Object.assign(globalThis, { window: new EventTarget(), document: Object.assign(new EventTarget(), { visibilityState: "visible" }) });

let student = 0;
let me = "";
/** What the plans count, as the database functions do. */
const used = { exams_used: 0, syntheses_used: 0, regenerations: 0 };
const asked: string[] = [];
const net = {
  online: true,
  /** The server does its part, and its answer never arrives: as many times as said, for that step. */
  lose: {} as Record<string, number>,
};
const base = {
  /** What happens to the exam being stored: refused, or stored without anyone knowing. */
  saving: "ok" as "ok" | "refused" | "silent",
};
const model = { down: false, written: 0 };

const LABELS = ["A", "B", "C", "D", "E"] as const;
const options = (n: number, right: number) => LABELS.map((label, index) => ({ label, text: `Proposition ${label} du cas ${n}`, isCorrect: index < right, explanation: "C'est ce que dit le cours." }));
function questions(): unknown[] {
  return Array.from({ length: 12 }, (_, index) => {
    const n = ++model.written;
    const question = { vignette: `Cas ${n} : un patient consulte pour une dyspnée d'effort croissante.`, weakPointTag: "Dyspnée" };
    if (index < 5) return { ...question, format: "qcs", options: options(n, 1) };
    if (index < 9) return { ...question, format: "qcm", options: options(n, 2) };
    return {
      ...question,
      format: "combinaison",
      polarity: "rj",
      propositions: [1, 2, 3, 4, 5].map((i) => ({ text: `Signe ${i} du cas ${n}`, isTrue: i <= 2, explanation: "C'est ce que dit le cours." })),
      options: ["1+2", "1+3", "2+3", "1+4", "4+5"].map((text, index) => ({ label: LABELS[index], text, isCorrect: index === 0, explanation: "C'est ce que dit le cours." })),
    };
  });
}

const json = (value: unknown, status = 200) => Response.json(value, { status });
/** The functions of the database that count, and those of the tables the run reads that the stand-in cannot play. */
function counted(name: string, body: { p_column?: keyof typeof used; p_cap?: number }): Response | null {
  const column = name.endsWith("module_exam_regenerate") ? "regenerations" : body.p_column;
  if (!column) return null;
  if (name.startsWith("reserve_")) return json(used[column] < (body.p_cap ?? 0) ? ++used[column] : null);
  if (name.startsWith("refund_")) return json((used[column] = Math.max(0, used[column] - 1)));
  return null;
}

const cloud = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const address = String(input instanceof Request ? input.url : input);
  if (address.startsWith("/")) {
    if (!net.online) throw new TypeError("Failed to fetch");
    if (init?.method === "HEAD") return new Response(null);
    const step = String(JSON.parse(String(init?.body ?? "{}")).action ?? address);
    asked.push(step);
    const answer = await cloud(input, init);
    if ((net.lose[step] ?? 0) > 0) {
      net.lose[step]--;
      throw new TypeError("Failed to fetch");
    }
    if (!net.online) throw new TypeError("Failed to fetch");
    return answer;
  }
  if (address.includes("openrouter.ai")) {
    await new Promise((resolve) => setTimeout(resolve, 20 * SECOND));
    if (model.down) return json({ error: { message: "refused" } }, 400);
    const content = JSON.stringify({ questions: questions(), content: "## Synthèse transversale" });
    return json({ id: "x", model: "m", choices: [{ finish_reason: "stop", message: { role: "assistant", content } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.001 } });
  }
  const { pathname } = new URL(address);
  const rpc = pathname.startsWith("/rest/v1/rpc/") ? counted(pathname.split("/").at(-1)!, JSON.parse(String(init?.body ?? "{}"))) : null;
  if (rpc) return rpc;
  if (pathname.endsWith("/exam_harvested_qcms")) return init?.method === "POST" ? new Response(null, { status: 201 }) : json([]);
  if (pathname.endsWith("/module_generated_exams") && init?.method === "POST" && base.saving !== "ok") {
    if (base.saving === "silent") await cloud(input, init);
    return json({ code: "XX000", message: "connection lost" }, 500);
  }
  return cloud(input, init);
}) as typeof fetch;

const call = async (route: (request: NextRequest) => Promise<Response>, body: object) => {
  const answer = await route(new NextRequest("https://app.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: answer.status, body: (await answer.json()) as Record<string, never> };
};
routes["/api/exam/run"] = (request) => examRoute(new NextRequest(request));

/** Lets the played clock go by until `work` is done. */
async function played<T>(work: Promise<T>, until = 60 * MINUTE): Promise<T> {
  let over = false;
  void work.finally(() => (over = true)).catch(() => {});
  for (let left = until; !over && left > 0; left -= 250) await pass(250);
  assert.ok(over, "still waiting");
  return work;
}
async function pass(ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 250) {
    mock.timers.tick(250);
    for (let turn = 0; turn < 12; turn++) await new Promise((resolve) => setImmediate(resolve));
  }
}

interface Exam {
  id: string;
  user_id: string;
  content: { questions: unknown[] };
}
const exams = () => (tables.get("module_generated_exams") ?? []) as unknown as Exam[];
const runs = () => (tables.get("ai_generation_ledger") ?? []).filter((row) => row.namespace === "module-run").map((row) => (row.value as { state: string }).state);
const answered = (body: { exam?: unknown }) => (body.exam as { id: string } | undefined)?.id;

const ask = { moduleId: MODULE, courseIds: [501, 502], variation: false };
function generate(more: object = {}) {
  const seen: ExamRunProgress[] = [];
  return { seen, end: runExamGeneration({ ...ask, ...more }, (progress) => seen.push(progress)) };
}

/** The steps of a run, asked one by one: the way a lost answer or two servers can mix them. */
async function planned(more: object = {}) {
  const { body } = await call(examRoute, { ...ask, ...more, action: "plan" });
  const run = body.run as unknown as { token: string; pooled: unknown; jobs: { count: number }[] };
  const step = (action: string, extra: object = {}) => call(examRoute, { ...ask, ...more, runToken: run.token, action, ...extra });
  const batches = async () => Promise.all(run.jobs.map(async (job) => (await step("batch", { job })).body));
  return { run, step, batches };
}

beforeEach(() => {
  me = `00000000-0000-4000-8000-${String(++student).padStart(12, "0")}`;
  tables.clear();
  refusedTables.clear();
  down.table = false;
  asked.length = 0;
  Object.assign(used, { exams_used: 0, syntheses_used: 0, regenerations: 0 });
  Object.assign(net, { online: true, lose: {} });
  Object.assign(base, { saving: "ok" });
  Object.assign(model, { down: false, written: 0 });
  session.userId = me;
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.parse("2027-01-05T10:00:00Z") });
  (["log", "info", "warn", "error"] as const).forEach((level) => mock.method(console, level, () => {}));
  const now = Date.now();
  tables.set("subscriptions", [
    {
      user_id: me,
      plan: "individual_monthly",
      status: "active",
      period_end: new Date(now + 20 * 24 * HOUR).toISOString(),
      generations_period_start: new Date(now - HOUR).toISOString(),
      generations_used: 0,
      free_messages_used: 0,
    },
  ]);
  tables.set("profiles", [{ id: me, module_exam_regenerations_used: 0 }]);
  tables.set(
    "studio_courses",
    [501, 502, 503, 504, 505].map((id) => ({ id, user_id: me, curriculum_module_id: MODULE, title: `Cours ${id}`, explication: null, raw_text: `Le cours ${id} décrit la dyspnée. `.repeat(200), qcms: null, content_hash: `hash-${id}` }))
  );
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

// ─── delivered ─────────────────────────────────────────────────────────────

test("an exam generated without trouble: one unit, one exam, and a run that is over", async () => {
  const { end, seen } = generate();
  const { ok, body } = await played(end);
  assert.equal(ok, true);
  assert.deepEqual([exams().length, used.exams_used, runs()], [1, 1, ["delivered"]]);
  assert.equal(answered(body), exams()[0].id);
  assert.ok(exams()[0].content.questions.length >= 30);
  assert.ok(seen.some(({ phase, done }) => phase === "questions" && done > 0));
  assert.ok(!asked.includes("refund"));
});

test("the answer that brought the exam is lost: it is asked for again, and the same exam comes back", async () => {
  net.lose = { assemble: 1 };
  const { ok, body } = await played(generate().end);
  assert.equal(ok, true);
  assert.deepEqual([exams().length, answered(body) === exams()[0].id, used.exams_used], [1, true, 1]);
  assert.deepEqual(asked.filter((step) => step === "assemble" || step === "refund"), ["assemble", "assemble"]);
});

test("no answer ever brings it: giving up finds the exam instead of giving the unit back", async () => {
  net.lose = { assemble: 3 };
  const { ok, body } = await played(generate().end);
  assert.equal(ok, true);
  assert.deepEqual([exams().length, answered(body) === exams()[0].id, used.exams_used, runs()], [1, true, 1, ["delivered"]]);
  assert.equal(asked.at(-1), "refund");
});

test("the database stored the exam without saying so: it is found, and nothing is given back", async () => {
  base.saving = "silent";
  const { ok, body } = await played(generate().end);
  assert.equal(ok, true);
  assert.deepEqual([exams().length, answered(body) === exams()[0].id, used.exams_used, runs()], [1, true, 1, ["delivered"]]);
});

test("the exam could not be stored the first time: the run is open again, and the second try delivers it", async () => {
  const { run, step, batches } = await played(planned());
  const sent = { pooled: run.pooled, batches: await played(batches()) };
  base.saving = "refused";
  const first = await played(step("assemble", sent));
  assert.deepEqual([first.status, runs(), exams().length], [500, ["open"], 0]);
  base.saving = "ok";
  const second = await played(step("assemble", sent));
  assert.deepEqual([second.status, answered(second.body), runs(), used.exams_used], [200, examIdOf(run.token), ["delivered"], 1]);
  // Shared with the next students once, not once a try.
  assert.equal(tables.get("exam_content_cache")?.length, 1);
});

// ─── given back ────────────────────────────────────────────────────────────

test("nothing could be written: the unit is back, once, however often it is asked for", async () => {
  model.down = true;
  const { ok, body } = await played(generate({ variation: true }).end);
  assert.equal(ok, false);
  assert.match(String(body.error), /Ta génération a été recréditée — réessaie dans quelques minutes\.$/);
  assert.doesNotMatch(String(body.error), /HTTP|fetch|\b50\d\b/);
  assert.deepEqual([used.exams_used, used.regenerations, exams().length, runs()], [0, 0, 0, ["refunded"]]);

  used.exams_used = 4;
  const { step } = await played(planned({ variation: true }));
  assert.deepEqual([used.exams_used, used.regenerations], [5, 1]);
  const answers = await played(Promise.all([step("refund"), step("refund"), step("refund")]));
  assert.deepEqual(answers.map(({ body }) => body.refunded), [true, true, true]);
  assert.deepEqual([used.exams_used, used.regenerations], [4, 0]);
});

test("the answer that gave the unit back is lost: asked again, it does not give back a second one", async () => {
  used.exams_used = 3;
  model.down = true;
  net.lose = { refund: 2 };
  const { body } = await played(generate().end);
  assert.match(String(body.error), /recréditée/);
  assert.deepEqual([used.exams_used, asked.filter((step) => step === "refund").length], [3, 3]);
});

test("delivered and given back at the same instant, on two servers: one of the two happens, never both", async () => {
  for (const order of [["assemble", "refund"], ["refund", "assemble"]]) {
    tables.set("module_generated_exams", []);
    used.exams_used = 0;
    const { run, step, batches } = await played(planned());
    const sent = { pooled: run.pooled, batches: await played(batches()) };
    await played(Promise.all(order.map((action) => step(action, sent))));
    const outcome = [exams().length, used.exams_used];
    assert.ok([[1, 1], [0, 0]].some((fair) => fair.join() === outcome.join()), `${order}: ${outcome}`);
    // Whatever was lost in the race, asking again tells the same story.
    const again = await played(step("refund"));
    assert.deepEqual([exams().length, used.exams_used], outcome);
    assert.equal(answered(again.body), exams()[0]?.id);
    await pass(SECOND);
  }
});

test("a run that is over writes and delivers nothing more", async () => {
  const { run, step, batches } = await played(planned());
  const sent = { pooled: run.pooled, batches: await played(batches()) };
  assert.equal((await played(step("refund"))).body.refunded, true);
  const written = model.written;
  assert.deepEqual([(await played(step("assemble", sent))).status, (await played(step("batch", { job: run.jobs[0] }))).status], [409, 409]);
  assert.deepEqual([model.written, exams().length, used.exams_used], [written, 0, 0]);
});

test("without the table of the runs, an exam is still delivered or given back", async () => {
  down.table = true;
  assert.equal((await played(generate().end)).ok, true);
  assert.deepEqual([exams().length, used.exams_used], [1, 1]);

  await pass(SECOND);
  const { run, step, batches } = await played(planned());
  const sent = { pooled: run.pooled, batches: await played(batches()) };
  assert.equal((await played(step("assemble", sent))).status, 200);
  // Even a server that knows nothing of this run finds its exam.
  assert.equal(answered((await played(step("refund"))).body), examIdOf(run.token));
  assert.deepEqual([exams().length, used.exams_used], [2, 2]);

  await pass(SECOND);
  const other = await played(planned());
  await played(Promise.all([other.step("refund"), other.step("refund")]));
  assert.equal(used.exams_used, 2);
});

// ─── a connection that drops, a page that closes ───────────────────────────

test("forty seconds without network: the run waits, says so, and goes on where it was", async () => {
  const { seen, end } = generate();
  await pass(5 * SECOND);
  net.online = false;
  await pass(40 * SECOND);
  assert.deepEqual([seen.at(-1)?.isCut, seen.at(-1)?.phase], [true, "questions"]);
  const jobs = asked.filter((step) => step === "batch").length;
  await pass(20 * SECOND);
  assert.equal(asked.filter((step) => step === "batch").length, jobs);
  net.online = true;
  window.dispatchEvent(new Event("online"));
  const { ok } = await played(end);
  assert.deepEqual([ok, seen.at(-1)?.isCut, exams().length, used.exams_used], [true, false, 1, 1]);
});

test("a network that never comes back: the truth, and the unit is back by itself", async () => {
  const { end } = generate();
  await pass(5 * SECOND);
  net.online = false;
  const { ok, body } = await played(end);
  assert.equal(ok, false);
  assert.equal(
    body.error,
    "Ta connexion s'est coupée et la génération n'a pas pu se terminer. Recharge la page dans quelques minutes : si ton examen n'est pas dans « Mes Examens », ta génération te sera rendue automatiquement dans les prochaines heures."
  );
  assert.equal(used.exams_used, 1);
  assert.equal(await played(giveBackUnfinishedRuns()), 0);
  await pass(55 * MINUTE);
  assert.equal(await played(giveBackUnfinishedRuns()), 1);
  assert.equal(await played(giveBackUnfinishedRuns()), 0);
  assert.deepEqual([used.exams_used, runs()], [0, ["refunded"]]);
});

test("the answer to the preparation is lost: what it means is said, and nothing stays counted for nothing", async () => {
  net.lose = { plan: 1 };
  const { ok, body } = await played(generate({ variation: true }).end);
  assert.equal(ok, false);
  assert.match(String(body.error), /^La connexion s'est coupée avant la réponse\..*« Mes Examens »/);
  assert.deepEqual([used.exams_used, used.regenerations], [1, 1]);
  await pass(61 * MINUTE);
  assert.equal(await played(giveBackUnfinishedRuns()), 1);
  assert.deepEqual([used.exams_used, used.regenerations], [0, 0]);
});

test("an hour later: an exam that was stored is the student's, whatever the last request could write down", async () => {
  const { run, step, batches } = await played(planned());
  const sent = { pooled: run.pooled, batches: await played(batches()) };
  await played(step("assemble", sent));
  // The server stopped right after storing the exam.
  const row = tables.get("ai_generation_ledger")!.find(({ namespace }) => namespace === "module-run")!;
  row.value = { ...(row.value as object), state: "delivering" };
  await pass(61 * MINUTE);
  assert.equal(await played(giveBackUnfinishedRuns()), 0);
  assert.deepEqual([runs(), used.exams_used], [["delivered"], 1]);
});

test("the database goes away while the exam is being stored: nobody decides before knowing", async () => {
  const { run, step, batches } = await played(planned());
  const sent = { pooled: run.pooled, batches: await played(batches()) };
  base.saving = "refused";
  let reads = 0;
  const before = globalThis.fetch;
  // The first look (is it there already?) is answered, the one after the failed write is not.
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input).includes("/module_generated_exams?") && init?.method !== "POST" && String(input).includes("id=eq.") && ++reads > 1 ? json({ code: "XX000", message: "down" }, 500) : before(input, init)) as typeof fetch;
  try {
    assert.equal((await played(step("assemble", sent))).status, 500);
    assert.deepEqual([runs(), (await played(step("refund"))).body.pending, used.exams_used], [["delivering"], true, 1]);
  } finally {
    globalThis.fetch = before;
  }
  base.saving = "ok";
  assert.equal((await played(step("refund"))).body.pending, true);
  await pass(61 * MINUTE);
  assert.equal(await played(giveBackUnfinishedRuns()), 1);
  assert.deepEqual([used.exams_used, exams().length], [0, 0]);
});

// ─── module summaries ──────────────────────────────────────────────────────

const summary = { moduleId: MODULE, courseIds: [501, 502, 503, 504, 505], type: "keywords_table" };
const planSummary = async () => String((await played(call(summaryPlan, summary))).body.runToken);

test("a module summary that fails gives its unit back once, and its run is over", async () => {
  used.syntheses_used = 2;
  const runToken = await planSummary();
  assert.equal(used.syntheses_used, 3);
  model.down = true;
  const first = await played(Promise.all([call(summaryRoute, { ...summary, runToken }), call(summaryRoute, { ...summary, runToken })]));
  assert.ok(first.every(({ status }) => status >= 400));
  assert.equal(used.syntheses_used, 2);
  model.down = false;
  const again = await played(call(summaryRoute, { ...summary, runToken }));
  assert.deepEqual([again.status, used.syntheses_used, runs()], [409, 2, ["refunded"]]);
});

test("a module summary that was delivered stays so; one whose page closed gives its unit back", async () => {
  const delivered = await planSummary();
  assert.equal((await played(call(summaryRoute, { ...summary, runToken: delivered }))).status, 200);
  // Its answer was lost: asked again, it comes again.
  assert.equal((await played(call(summaryRoute, { ...summary, runToken: delivered }))).status, 200);
  await pass(SECOND);
  await planSummary();
  assert.deepEqual([runs().sort(), used.syntheses_used], [["delivered", "open"], 2]);
  await pass(61 * MINUTE);
  assert.equal(await played(giveBackUnfinishedRuns()), 1);
  assert.deepEqual([runs().sort(), used.syntheses_used], [["delivered", "refunded"], 1]);
});
