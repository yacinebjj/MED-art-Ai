import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, mock, test } from "node:test";
import { cloud } from "./cloud";
import { migration, noPostgres, startPostgres, type Database } from "./postgres";
import { world } from "./stand-ins";
import { UNITS } from "@/lib/military/units";
import { reportIncident, type Incident } from "@/lib/military/report";

/**
 * What rings on the team's phones: the real report, written by the real
 * functions of the database, which is also where a warning becomes critical.
 */

const SCREENS = "20270111_screen_reports.sql";
let db: Database;
let n = 0;

/** What the server keeps running after its answer. */
const background: Promise<unknown>[] = [];
Object.assign(globalThis, { [Symbol.for("@vercel/request-context")]: { get: () => ({ waitUntil: (work: Promise<unknown>) => background.push(work) }) } });

/** Lets the report leave, then the pause it takes before the next one. */
async function sent(): Promise<void> {
  while (background.length > 0) {
    const work = background.shift();
    let over = false;
    void work?.finally(() => (over = true));
    while (!over) {
      await new Promise((resolve) => setImmediate(resolve));
      mock.timers.tick(1_000);
    }
  }
}
const problem = (more: Partial<Incident> = {}): Incident => ({ severity: "warning", route: `/api/test/${++n}`, title: "Something failed", code: "TEST", ...more });
const row = async (route: string) => (await db.rows<{ severity: string; status: string; occurrence_count: number }>("owner", `select severity, status, occurrence_count from ai_military_dispatches where route = '${route}'`))[0];
/** The pauses are counted by this server and by the database. */
const hoursLater = async (hours: number) => {
  const then = Date.now() + hours * 60 * 60_000;
  mock.method(Date, "now", () => then);
  await db.run("owner", `update rate_limit_counters set reset_at = reset_at - interval '${hours} hours'`);
};
const answer = (route: string, status: string) => db.run("owner", `update ai_military_dispatches set status = '${status}' where route = '${route}'`);

before(async () => {
  if (noPostgres) return;
  db = await startPostgres("incidents", { migrated: false });
  await db.run("owner", "create table user_devices (user_id text, device_id text, last_seen_at timestamptz not null default now());");
  await db.run("owner", migration("20261224_ai_military_chat.sql"));
  await db.run("owner", migration("20270101_shared_rate_limits.sql"));
  cloud.database = db;
  cloud.tables = /ai_military|rate_limit/;
});
after(() => db?.stop());
beforeEach(() => {
  world.alerts.length = 0;
  Object.assign(process.env, { NODE_ENV: "production" });
  mock.timers.enable({ apis: ["setTimeout"] });
  (["log", "warn", "error"] as const).forEach((level) => mock.method(console, level, () => {}));
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
  Object.assign(process.env, { NODE_ENV: "test" });
});

test("a critical problem rings at once, in French, and once for hours while it goes on", { skip: noPostgres }, async () => {
  const broken = problem({ severity: "critical" });
  reportIncident("SLD-TABLEAU", broken);
  await sent();
  assert.equal(world.alerts.length, 1);
  assert.deepEqual({ ...world.alerts[0], tag: "" }, { title: "🚨 MedArt AI Admin — Incident grave", body: "Des leçons au tableau échouent.", url: "/admin?tab=military", tag: "" });
  for (let again = 0; again < 3; again++) {
    reportIncident("SLD-TABLEAU", broken);
    await sent();
  }
  assert.equal(world.alerts.length, 1);
  assert.equal((await row(broken.route)).occurrence_count, 4);
});

test("a warning stays in the tab, until ten students or twenty-five times make it critical", { skip: noPostgres }, async () => {
  const slow = problem();
  for (let student = 1; student <= 9; student++) reportIncident("SLD-COPILOT", { ...slow, userId: `student-${student}` });
  await sent();
  assert.equal((await row(slow.route)).severity, "warning");
  assert.equal(world.alerts.length, 0);
  reportIncident("SLD-COPILOT", { ...slow, userId: "student-10" });
  await sent();
  assert.equal((await row(slow.route)).severity, "critical");
  assert.equal(world.alerts.length, 1);
  assert.equal(world.alerts[0].body, "Le Copilot ne répond plus à plusieurs étudiants. 10 étudiants touchés, 10 fois.");

  const silent = problem({ phone: false });
  for (let time = 0; time < 30; time++) reportIncident("SLD-COPILOT", silent);
  await sent();
  assert.equal((await row(silent.route)).severity, "critical");
  assert.equal(world.alerts.length, 1, "told not to ring: seen in the tab only");
});

test("acknowledged, it no longer rings; resolved and back, it rings again", { skip: noPostgres }, async () => {
  const broken = problem({ severity: "critical" });
  reportIncident("SLD-STUDIO", broken);
  await sent();
  await hoursLater(7);
  reportIncident("SLD-STUDIO", broken);
  await sent();
  assert.equal(world.alerts.length, 2, "nobody has looked at it yet: it rings again");
  await answer(broken.route, "acknowledged");
  await hoursLater(7);
  reportIncident("SLD-STUDIO", broken);
  await sent();
  assert.equal(world.alerts.length, 2);
  await answer(broken.route, "resolved");
  reportIncident("SLD-STUDIO", broken);
  await sent();
  assert.equal(world.alerts.length, 3);
});

test("each payment without its access rings once, even after the last one was acknowledged", { skip: noPostgres }, async () => {
  const unpaid = problem({ severity: "critical", phone: "Un étudiant a payé par carte, mais son accès ne s'est pas ouvert." });
  for (const checkout of ["checkout-1", "checkout-1", "checkout-2"]) {
    reportIncident("OFC-PAYMASTER", { ...unpaid, each: checkout });
    await sent();
  }
  assert.equal(world.alerts.length, 2);
  await answer(unpaid.route, "acknowledged");
  reportIncident("OFC-PAYMASTER", { ...unpaid, each: "checkout-3" });
  await sent();
  assert.equal(world.alerts.length, 3);
  assert.equal(world.alerts[2].body, unpaid.phone);
  assert.doesNotMatch(JSON.stringify(world.alerts), /checkout/);
});

test("the mark of the day's limit rings as a simple notice, with its own sentence", { skip: noPostgres }, async () => {
  const mark = problem({ daily: true, phone: "400 générations sur 500 sont déjà utilisées aujourd'hui." });
  reportIncident("OFC-QUARTERMASTER", mark);
  await sent();
  reportIncident("OFC-QUARTERMASTER", mark);
  await sent();
  assert.deepEqual(world.alerts.map(({ title, body }) => ({ title, body })), [{ title: "⚠️ MedArt AI Admin — À savoir", body: mark.phone }]);
});

test("the post of the pages: silent before its migration, and the others go on; counted after it", { skip: noPostgres }, async () => {
  const page = problem();
  const other = problem();
  reportIncident("SLD-SCREEN", page);
  await sent();
  reportIncident("SLD-INTAKE", other);
  await sent();
  assert.equal(await row(page.route), undefined);
  assert.equal((await row(other.route)).occurrence_count, 1, "a post the database does not know never silences the rest");

  await db.run("owner", migration(SCREENS));
  await db.run("owner", migration(SCREENS));
  await db.run("owner", "insert into user_devices values ('a', '1', now()), ('a', '2', now() - interval '23 hours'), ('b', '3', now() - interval '3 days');");
  const [{ overview }] = await db.rows<{ overview: { posts: { unit_code: string; corps: string; post: string; activity: number | null; state: string }[] } }>("owner", "select ai_military_overview() as overview");
  const seen = overview.posts.find((post) => post.unit_code === "SLD-SCREEN");
  assert.equal(seen?.activity, 2);
  assert.equal(seen?.state, "NOMINAL");
  // The list of the code and the one of the database say the same.
  assert.deepEqual(overview.posts.map((post) => post.unit_code), Object.keys(UNITS));
  assert.deepEqual(overview.posts.map(({ corps, post }) => ({ corps, post })), Object.values(UNITS).map(({ corps, post }) => ({ corps, post })));
});

test("notifications that cannot leave never stop the report", { skip: noPostgres }, async () => {
  const broken = problem({ severity: "critical" });
  Object.freeze(world.alerts);
  reportIncident("SLD-SUPPLY", broken);
  await sent();
  assert.equal((await row(broken.route)).occurrence_count, 1);
  world.alerts = [];
  const next = problem({ severity: "critical" });
  reportIncident("SLD-SUPPLY", next);
  await sent();
  assert.equal(world.alerts.length, 1);
});
