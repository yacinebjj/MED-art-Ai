import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { NextRequest } from "next/server";
import { routes, tables, units } from "../explication/cloud";
import { session } from "../explication/session";
import { buckets, files, refusedTables } from "../slides/fake-cloud";
import { POST as generate } from "@/app/api/study-planner/generate/route";
import { GET as plans } from "@/app/api/study-planner/plans/route";
import { GET as plan } from "@/app/api/study-planner/plans/[id]/route";
import { POST as readProgram } from "@/app/api/study-planner/upload/route";
import { POST as placeForProgram } from "@/app/api/study-planner/upload/sign/route";
import { setPresentAccount } from "@/lib/account-memory";
import { onceWritten, openPlan, rememberDraft } from "@/lib/study-planner/open-plan";
import type { StudyPlan } from "@/types/study-planner";

/** The study planner: a programme of up to 10 MB, and a plan that is in its draft before the page has it. */

const ME = "00000000-0000-4000-8000-00000000000a";
const OTHER = "00000000-0000-4000-8000-00000000000b";
const MB = 1024 * 1024;
const START = Date.parse("2027-01-10T08:00:00.000Z");
const at = (minutes: number) => new Date(START + minutes * 60_000).toISOString();

interface Row {
  id: number;
  user_id: string;
  status: string;
  generated_plan: { date: string; items: { title: string; moduleId: number | null }[] }[] | null;
  refinement_chat: { role: string; content: string }[];
  created_at: string;
  updated_at: string;
}
const row = (id: number, more: object = {}) => ({
  id,
  user_id: ME,
  module_ids: [41],
  hours_per_day: 3,
  rest_days: 1,
  exam_date: "2027-01-15",
  status: "draft",
  generated_plan: null,
  refinement_chat: [],
  source_file_url: null,
  created_at: at(0),
  updated_at: at(0),
  ...more,
});
const saved = (id: number) => (tables.get("study_plans") as unknown as Row[]).find((one) => one.id === id)!;

/** The model that writes the plan: what it was told, what it answers, and whether it answers at all. */
const model = { told: [] as string[], down: false, hold: null as Promise<void> | null };
const day = (title: string) => ({ date: "2027-01-11", items: [{ moduleId: 41, title, hours: 2 }] });
const cloud = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes("openrouter.ai")) return cloud(input, init);
  model.told.push((JSON.parse(String(init?.body)) as { messages: { content: string }[] }).messages[0].content);
  await model.hold;
  if (model.down) return Response.json({ error: { message: "refused" } }, { status: 400 });
  const n = model.told.length;
  const answer = { coachMessage: `Voici ton planning, version ${n}.`, assistantReply: `C'est ajusté, version ${n}.`, days: [day(`Tâche ${n}`)] };
  return Response.json({ id: "x", model: "m", choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(answer) } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.001 } });
};

const post = (body: unknown) => new NextRequest("https://app.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const read = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, never> });
const readPlan = async (id: number) => (await read(await plan(new NextRequest("https://app.test/api"), { params: { id: String(id) } }))).body.plan as StudyPlan;
routes["/api/study-planner/plans"] = () => plans();

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: START + 2_000 });
  tables.clear();
  files.clear();
  buckets.clear();
  refusedTables.clear();
  units.clear();
  Object.assign(model, { told: [], down: false, hold: null });
  session.userId = ME;
  setPresentAccount(ME);
  tables.set("curriculum_modules", [{ id: 41, title: "Cardiologie" }]);
  tables.set("subscriptions", [
    { user_id: ME, plan: "individual_monthly", status: "active", period_end: at(60 * 24 * 20), generations_period_start: at(-60), generations_used: 0, free_courses_used: 0 },
  ]);
});
afterEach(() => mock.timers.reset());

// ─── the programme ─────────────────────────────────────────────────────────

test("a programme of up to 10 MB is given a private place in storage: it no longer goes through a route", async () => {
  const ask = async (fileName: string, size: number) => read(await placeForProgram(post({ fileName, fileSize: size })));
  const { status, body } = await ask("Programme 6e année.pdf", 9.5 * MB);
  assert.equal(status, 200);
  assert.equal(body.bucket, "study-plan-sources");
  assert.match(String(body.path), new RegExp(`^${ME}/[0-9a-f-]{36}-Programme_6e_ann_e\\.pdf$`));
  assert.ok(body.token);
  // The size the browser announces proves nothing: the bucket holds the limit too.
  assert.deepEqual([buckets.get("study-plan-sources")?.public, buckets.get("study-plan-sources")?.file_size_limit], [false, 10 * MB]);

  assert.deepEqual([(await ask("programme.pdf", 10.1 * MB)).status, (await ask("programme.exe", 10)).status, (await ask("programme.pdf", 0)).status], [413, 400, 400]);
  session.userId = null;
  assert.equal((await ask("programme.pdf", 10)).status, 401);
});

test("a bucket made before had no limit: it gets one, and stays as closed or as open as it was", async () => {
  buckets.set("study-plan-sources", { id: "study-plan-sources", name: "study-plan-sources", public: true });
  assert.equal((await placeForProgram(post({ fileName: "p.txt", fileSize: 10 }))).status, 200);
  assert.deepEqual([buckets.get("study-plan-sources")?.public, buckets.get("study-plan-sources")?.file_size_limit], [true, 10 * MB]);
});

test("the file sent is read from storage: only what the plan will use comes back, and only from one's own folder", async () => {
  const keep = (path: string, body: string) => files.set(`study-plan-sources/${path}`, { body: Buffer.from(body), type: "text/plain", cache: "", at: at(0) });
  const ask = async (path: string, fileName = "programme.txt") => read(await readProgram(post({ path, fileName })));
  keep(`${ME}/a-programme.txt`, "Cardiologie. ".repeat(60_000));
  const { status, body } = await ask(`${ME}/a-programme.txt`);
  assert.equal(status, 200);
  assert.equal(String(body.text).length, 6000);
  assert.match(String(body.fileUrl), /\/study-plan-sources\/00000000-0000-4000-8000-00000000000a\/a-programme\.txt$/);
  assert.equal(body.imageOnly, false);

  keep(`${ME}/b-photo.webp`, "image");
  const photo = await ask(`${ME}/b-photo.webp`, "photo.webp");
  assert.deepEqual([photo.status, photo.body.text, photo.body.imageOnly], [200, "", true]);

  keep(`${OTHER}/c-programme.txt`, "Son programme");
  assert.deepEqual([(await ask(`${OTHER}/c-programme.txt`)).status, (await ask(`${ME}/../${OTHER}/c-programme.txt`)).status, (await ask(`${ME}/d-programme.txt`)).status], [403, 403, 404]);
});

test("a page opened before still sends the file itself", async () => {
  const form = new FormData();
  form.append("file", new File(["Pneumologie"], "programme.txt", { type: "text/plain" }));
  const { status, body } = await read(await readProgram(new NextRequest("https://app.test/api", { method: "POST", body: form })));
  assert.deepEqual([status, body.text, body.fileName, body.imageOnly], [200, "Pneumologie", "programme.txt", false]);
  assert.equal(files.size, 1);
});

// ─── the plan ──────────────────────────────────────────────────────────────

test("the plan is in its draft before the page has it, and the page no longer has to save it", async () => {
  tables.set("study_plans", [row(1)]);
  const { status, body } = await read(await generate(post({ planId: 1 })));
  assert.deepEqual([status, body.saved], [200, true]);
  assert.deepEqual(saved(1).generated_plan, [day("Tâche 1")]);
  assert.deepEqual(saved(1).refinement_chat, [{ role: "assistant", content: "Voici ton planning, version 1." }]);
  assert.equal(saved(1).status, "draft");
  assert.equal(units.get(ME), 1);
});

test("a long plan, written in several pieces, is kept the same way", async () => {
  tables.set("study_plans", [row(1, { exam_date: "2027-01-31" })]);
  const { body } = await read(await generate(post({ planId: 1 })));
  assert.equal(body.saved, true);
  assert.equal(model.told.length, 3);
  assert.equal(saved(1).generated_plan?.length, 3);
});

test("an adjustment works on a plan nobody saved by hand, and the next one starts from it", async () => {
  tables.set("study_plans", [row(1)]);
  await generate(post({ planId: 1 }));
  const first = await read(await generate(post({ planId: 1, message: "Plus de cardiologie" })));
  assert.deepEqual([first.status, first.body.saved], [200, true]);
  await generate(post({ planId: 1, message: "Moins le samedi" }));
  assert.match(model.told[2], /Tâche 2/);
  assert.match(model.told[2], /Étudiant : Plus de cardiologie/);
  assert.deepEqual(saved(1).generated_plan, [day("Tâche 3")]);
  assert.deepEqual(saved(1).refinement_chat.map((said) => said.content), [
    "Voici ton planning, version 1.",
    "Plus de cardiologie",
    "C'est ajusté, version 2.",
    "Moins le samedi",
    "C'est ajusté, version 3.",
  ]);
});

test("while it is being written, the draft says so; once it failed, it no longer does and nothing is counted", async () => {
  tables.set("study_plans", [row(1)]);
  assert.equal((await readPlan(1)).inProgress, false);
  let release = () => {};
  model.hold = new Promise((resolve) => (release = resolve));
  model.down = true;
  const work = generate(post({ planId: 1 }));
  while (model.told.length === 0) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal((await readPlan(1)).inProgress, true);
  // A generation cannot last longer than this: the server was stopped.
  mock.timers.setTime(START + 6 * 60_000);
  assert.equal((await readPlan(1)).inProgress, false);
  mock.timers.setTime(START + 3_000);

  release();
  assert.equal((await work).status, 400);
  const after = await readPlan(1);
  assert.deepEqual([after.inProgress, after.generatedPlan, after.status, units.get(ME)], [false, null, "draft", 0]);
});

test("an adjustment that fails leaves the plan and the conversation as they were", async () => {
  tables.set("study_plans", [row(1)]);
  await generate(post({ planId: 1 }));
  const before = structuredClone(saved(1));
  let release = () => {};
  model.hold = new Promise((resolve) => (release = resolve));
  model.down = true;
  const work = generate(post({ planId: 1, message: "Plus de cardiologie" }));
  while (model.told.length < 2) await new Promise((resolve) => setTimeout(resolve, 5));
  const during = await readPlan(1);
  assert.deepEqual([during.inProgress, during.refinementChat.at(-1)?.content, during.generatedPlan?.[0].items[0].title], [true, "Plus de cardiologie", "Tâche 1"]);
  release();
  assert.equal((await work).status, 400);
  assert.deepEqual([saved(1).generated_plan, saved(1).refinement_chat], [before.generated_plan, before.refinement_chat]);
  assert.equal((await readPlan(1)).inProgress, false);
  assert.equal(units.get(ME), 1);
});

test("a plan started meanwhile is not rewritten, and a draft that cannot be kept says so", async () => {
  tables.set("study_plans", [row(1, { generated_plan: [day("Lancé")], status: "active" })]);
  const { body } = await read(await generate(post({ planId: 1, message: "Plus de cardiologie" })));
  assert.deepEqual([body.success, body.saved], [true, false]);
  assert.deepEqual([saved(1).generated_plan, saved(1).refinement_chat], [[day("Lancé")], []]);
});

// ─── the page ──────────────────────────────────────────────────────────────

test("the connection drops while it is being written: the page finds the plan, and does not ask for another", async () => {
  tables.set("study_plans", [row(1)]);
  let looks = 0;
  let online = false;
  routes["/api/study-planner/plans/1"] = async (request) => {
    looks += 1;
    if (!online) throw new TypeError("Failed to fetch");
    return plan(new NextRequest(request), { params: { id: "1" } });
  };
  let release = () => {};
  model.hold = new Promise((resolve) => (release = resolve));
  const work = generate(post({ planId: 1 }));
  while (model.told.length === 0) await new Promise((resolve) => setTimeout(resolve, 5));

  // Looks every few seconds: played in a moment.
  const wait = globalThis.setTimeout;
  const quick = mock.method(globalThis, "setTimeout", ((run: () => void, ms: number) => wait(run, ms === 6_000 ? 10 : ms)) as typeof setTimeout);
  try {
    const found = onceWritten(1, () => false);
    while (looks < 2) await new Promise((resolve) => wait(resolve, 5));
    online = true;
    while (looks < 4) await new Promise((resolve) => wait(resolve, 5));
    release();
    await work;
    const arrived = await found;
    assert.equal(arrived?.generatedPlan?.[0].items[0].title, "Tâche 1");
    assert.equal(model.told.length, 1);

    assert.equal(await onceWritten(1, () => true), null);
    routes["/api/study-planner/plans/1"] = async () => Response.json({ success: false }, { status: 404 });
    assert.equal(await onceWritten(1, () => false), null);
  } finally {
    quick.mock.restore();
  }
});

test("the page opens on the running plan, with the draft made since within reach", async () => {
  const draft = (id: number, minutes: number, more: object = {}) => row(id, { created_at: at(minutes), updated_at: at(minutes), generated_plan: [day(`Brouillon ${id}`)], ...more });
  const running = row(2, { created_at: at(-50), status: "active", generated_plan: [day("En cours")] });
  routes["/api/study-planner/plans/2"] = async (request) => plan(new NextRequest(request), { params: { id: "2" } });
  const open = async (...rows: object[]) => {
    tables.set("study_plans", rows as never);
    await openPlan.refresh(ME);
    const now = openPlan.read(ME)!;
    return now.kind === "active" ? [now.kind, now.planId, now.next?.id] : now.kind === "draft" ? [now.kind, now.plan.id] : [now.kind];
  };
  assert.deepEqual(await open(), ["none"]);
  assert.deepEqual(await open(draft(3, -10)), ["draft", 3]);
  assert.deepEqual(await open(draft(3, -10), running), ["active", 2, 3]);
  // Made before the plan that was started, or for an exam that is over: nothing to offer any more.
  assert.deepEqual(await open(draft(1, -90), running), ["active", 2, undefined]);
  assert.deepEqual(await open(draft(3, -10, { exam_date: "2027-01-08" })), ["none"]);
  // Never written: nothing to open. Being written right now: followed.
  assert.deepEqual(await open(row(3, { created_at: at(-1), updated_at: at(-1) })), ["none"]);
  assert.deepEqual(await open(row(3, { created_at: at(-1), updated_at: at(-0.5) })), ["draft", 3]);
});

test("a draft just written is what the next visit opens on, beside the running plan if there is one", async () => {
  const fresh = { id: 9, generatedPlan: [day("Neuf")] } as unknown as StudyPlan;
  tables.set("study_plans", []);
  await openPlan.refresh(ME);
  rememberDraft(ME, fresh);
  assert.deepEqual(openPlan.read(ME), { kind: "draft", plan: fresh });
  openPlan.update(ME, { kind: "active", planId: 2, moduleIds: [41], tasks: [] });
  rememberDraft(ME, fresh);
  const now = openPlan.read(ME);
  assert.deepEqual([now?.kind, now?.kind === "active" && now.next?.id], ["active", 9]);
});
