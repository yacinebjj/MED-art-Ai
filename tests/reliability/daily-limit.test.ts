import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { NextRequest } from "next/server";
import { tables, units } from "../explication/cloud";
import { session } from "../explication/session";
import { refusedTables } from "../slides/fake-cloud";
import { POST as explication } from "@/app/api/studio/generate/explication-start/route";
import { POST as studio } from "@/app/api/studio/generate/route";
import { reservePlatformCapacity } from "@/lib/platform-spend-guard";

/**
 * The day's generations, one number for the whole site: whoever asks first
 * until four fifths of them are gone, then the students who pay. Counted as the
 * database does: one more as long as there are fewer than asked, or nothing.
 */

const DAY = 24 * 60 * 60_000;
const NOW = Date.parse("2027-01-05T21:00:00Z");

/** What the database holds: the day's count, and the launches of each student today. */
const day = { count: 0, down: false, launches: 0, launchesDown: false };
/** The limits asked of the counter, in turn. */
let asked: number[] = [];
let held: Promise<void> | null = null;
let modelCalls = 0;
const reports: Record<string, unknown>[] = [];

const json = (value: unknown, status = 200) => Response.json(value, { status });
const cloud = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const address = String(input instanceof Request ? input.url : input);
  if (address.includes("openrouter.ai")) {
    modelCalls++;
    return json({ error: { message: "refused" } }, 400);
  }
  const { pathname, searchParams } = new URL(address, "https://app.test");
  const body = () => JSON.parse(String(init?.body ?? "{}"));
  if (pathname.endsWith("/rpc/reserve_platform_generation")) {
    asked.push(body().p_cap);
    if (held) await held;
    if (day.down) return json({ code: "XX000", message: "down" }, 500);
    return json(day.count < body().p_cap ? ++day.count : null);
  }
  if (pathname.endsWith("/rpc/ai_military_report")) {
    reports.push(body());
    return json(1);
  }
  if (pathname.endsWith("/rpc/ai_military_heartbeat")) return json(null);
  if (pathname.endsWith("/activity_events") && init?.method === "HEAD") {
    if (day.launchesDown) return json({ code: "PGRST205", message: "missing" }, 404);
    assert.equal(searchParams.get("created_at"), "gte.2027-01-05T00:00:00Z");
    return new Response(null, { headers: { "content-range": `0-0/${day.launches}` } });
  }
  return cloud(input, init);
}) as typeof fetch;

const account = (id: string, more: object) => ({ user_id: id, status: "active", generations_used: 0, free_messages_used: 0, free_courses_used: 0, generations_period_start: new Date(NOW - DAY).toISOString(), period_end: null, ...more });
const FREE = "00000000-0000-4000-8000-0000000000f1";
const SUBSCRIBER = "00000000-0000-4000-8000-0000000000a1";
const LAPSED = "00000000-0000-4000-8000-0000000000c1";

beforeEach(() => {
  tables.clear();
  refusedTables.clear();
  units.clear();
  asked = [];
  held = null;
  modelCalls = 0;
  reports.length = 0;
  Object.assign(day, { count: 0, down: false, launches: 1, launchesDown: false });
  mock.timers.enable({ apis: ["Date"], now: NOW });
  (["log", "info", "warn", "error"] as const).forEach((level) => mock.method(console, level, () => {}));
  tables.set("subscriptions", [
    account(FREE, { plan: "freemium" }),
    account(SUBSCRIBER, { plan: "individual_monthly", period_end: new Date(NOW + 20 * DAY).toISOString() }),
    account(LAPSED, { plan: "individual_monthly", period_end: new Date(NOW - DAY).toISOString() }),
  ]);
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
  Object.assign(process.env, { NODE_ENV: "test" });
  delete process.env.DAILY_GENERATION_CEILING;
});

const turns = async (times = 40) => {
  for (let turn = 0; turn < times; turn++) await new Promise((resolve) => setImmediate(resolve));
};

test("most of the day: one counter for everyone, and nothing else is read", async () => {
  day.count = 120;
  refusedTables.set("subscriptions", "XX000");
  for (const student of [FREE, SUBSCRIBER]) assert.deepEqual(await reservePlatformCapacity(student), { allowed: true });
  assert.equal(day.count, 122);
  assert.deepEqual(asked, [400, 400]);
});

test("the last free place is the 400th of 500: a free account then waits, in its own language, and a subscriber goes on", async () => {
  day.count = 399;
  assert.equal((await reservePlatformCapacity(FREE)).allowed, true);
  for (const [language, said] of [["fr", /comptes gratuits.*Rien n'a été décompté.*1 h du matin/], ["en", /free accounts.*Nothing was counted.*1 a\.m\./]] as const) {
    const refused = await reservePlatformCapacity(FREE, language);
    assert.equal(refused.allowed, false);
    assert.match(refused.reason ?? "", said);
  }
  assert.equal((await reservePlatformCapacity(LAPSED)).allowed, false, "a plan that ended is a free account again");
  assert.equal(day.count, 400, "a refusal counts nothing");
  for (let more = 0; more < 100; more++) assert.equal((await reservePlatformCapacity(SUBSCRIBER)).allowed, true);
  assert.equal(day.count, 500);
  const over = await reservePlatformCapacity(SUBSCRIBER);
  assert.equal(over.allowed, false);
  assert.match(over.reason ?? "", /^Toutes les générations du jour/);
  assert.equal(day.count, 500);
});

test("one student alone does not take the last places: only past four fifths of the day", async () => {
  day.launches = 51;
  day.count = 300;
  assert.equal((await reservePlatformCapacity(SUBSCRIBER)).allowed, true, "no limit of their own while the day has room");
  day.count = 400;
  const refused = await reservePlatformCapacity(SUBSCRIBER);
  assert.equal(refused.allowed, false);
  assert.match(refused.reason ?? "", /gardées pour les autres étudiants/);
  day.launches = 50;
  assert.equal((await reservePlatformCapacity(SUBSCRIBER)).allowed, true);
});

test("what is already under way only meets the ceiling itself", async () => {
  day.count = 450;
  assert.equal((await reservePlatformCapacity()).allowed, true);
  assert.deepEqual(asked, [500]);
  day.count = 500;
  assert.equal((await reservePlatformCapacity()).allowed, false);
});

test("a ceiling chosen in the settings moves both marks", async () => {
  process.env.DAILY_GENERATION_CEILING = "1200";
  day.count = 959;
  assert.equal((await reservePlatformCapacity(FREE)).allowed, true);
  assert.equal((await reservePlatformCapacity(FREE)).allowed, false);
  assert.equal((await reservePlatformCapacity(SUBSCRIBER)).allowed, true);
  assert.equal(day.count, 961);
});

test("what cannot be read never refuses a student", async () => {
  day.count = 420;
  day.launchesDown = true;
  refusedTables.set("subscriptions", "XX000");
  assert.equal((await reservePlatformCapacity(FREE)).allowed, true);
  assert.equal(day.count, 421);
  day.down = true;
  assert.equal((await reservePlatformCapacity(FREE)).allowed, true);
});

test("the team is told once at four fifths, then of the free accounts that wait, then of the day being over", async () => {
  Object.assign(process.env, { NODE_ENV: "production" });
  // A report waits for the same problem before falling silent: that wait is played.
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });
  const played = async (work: Promise<unknown>) => {
    let over = false;
    void work.finally(() => (over = true));
    while (!over) {
      mock.timers.tick(5);
      await turns(1);
    }
  };
  day.count = 398;
  for (let more = 0; more < 3; more++) await played(reservePlatformCapacity(SUBSCRIBER));
  await played(reservePlatformCapacity(FREE));
  day.count = 500;
  await played(reservePlatformCapacity(SUBSCRIBER));
  await turns();
  assert.deepEqual(
    reports.map((report) => [report.p_error_code, report.p_severity, report.p_occurrences]),
    [
      ["CEILING_80_PERCENT", "warning", 1],
      ["FREE_PLACES_USED", "warning", 1],
      ["CEILING_REACHED", "critical", 1],
    ]
  );
  assert.deepEqual(reports[1].p_context, { ceiling: 500, kept: 100 });
  for (let pause = 0; pause < 8; pause++) {
    mock.timers.tick(20_000);
    await turns();
  }
});

const COURSE = { id: 501, title: "Pneumologie", raw_text: "La pneumopathie franche lobaire aiguë débute brutalement. ".repeat(60), curriculum_module_id: 41 };
const post = async (route: (request: NextRequest) => Promise<Response>, student: string, body: object) => {
  session.userId = student;
  const answer = await route(new NextRequest("https://app.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: answer.status, body: (await answer.json()) as { success?: boolean; error?: string } };
};

test("a refused Explication gives the generation back, and a subscriber's starts", async () => {
  day.count = 400;
  tables.set("studio_courses", [{ ...COURSE, user_id: FREE }, { ...COURSE, id: 502, user_id: SUBSCRIBER }]);
  const refused = await post(explication, FREE, { courseId: 501 });
  assert.equal(refused.status, 503);
  assert.match(refused.body.error ?? "", /comptes gratuits/);
  assert.equal(units.get(FREE), 0);
  const started = await post(explication, SUBSCRIBER, { courseId: 502 });
  assert.equal(started.body.success, true);
  assert.equal(units.get(SUBSCRIBER), 1);
});

test("two students ask the same lesson at the same moment: the refusal of one is never the answer of the other", async () => {
  day.count = 400;
  tables.set("studio_courses", [{ ...COURSE, user_id: FREE }, { ...COURSE, id: 502, user_id: SUBSCRIBER }]);
  let release = () => {};
  held = new Promise<void>((resolve) => (release = resolve));
  const free = post(studio, FREE, { actionType: "cas_clinique", courseId: 501 });
  while (asked.length === 0) await turns(1);
  const subscriber = post(studio, SUBSCRIBER, { actionType: "cas_clinique", courseId: 502 });
  const joined = () => (console.log as unknown as { mock: { calls: { arguments: unknown[] }[] } }).mock.calls.some((call) => String(call.arguments[0]).includes("JOIN studio-section:cas_clinique"));
  while (!joined()) await turns(1);
  held = null;
  release();
  assert.match((await free).body.error ?? "", /comptes gratuits/);
  const own = await subscriber;
  // The model of this test refuses everyone: what counts is that it was asked for the subscriber.
  assert.doesNotMatch(own.body.error ?? "", /comptes gratuits/);
  assert.ok(modelCalls > 0);
  assert.equal(day.count, 401);
  assert.deepEqual([units.get(FREE), units.get(SUBSCRIBER)], [0, 0]);
});
