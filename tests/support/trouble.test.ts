import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import { NextRequest } from "next/server";
import { cloud } from "./cloud";
import { migration, noPostgres, startPostgres, type Database } from "./postgres";
import { world } from "./stand-ins";
import { POST } from "@/app/api/trouble/route";

/** From a page that breaks to the line the team reads: the real route, the real registry. */

let db: Database;
// A report rests a few seconds after it is written: nothing here waits for it.
mock.timers.enable({ apis: ["setTimeout"] });

const AGENT = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const broken = { kind: "TypeError", page: "/dashboard/module/41", file: "app/dashboard/module/%5Bid%5D/page-155a59bbd36b2a06.js", position: "1:2345", blocked: true, release: "0249039" };
let address = 0;
function send(body: unknown, headers: Record<string, string> = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return POST(new NextRequest("https://app.test/api/trouble", { method: "POST", body: text, headers: { "user-agent": AGENT, "x-forwarded-for": `10.0.0.${++address}`, "content-length": String(text.length), ...headers } }));
}
/** The registry, once that many lines are in it. */
async function lines(expected: number) {
  for (let turn = 0; turn < 400; turn++) {
    const rows = await db.rows<{ route: string; error_code: string; occurrence_count: number; affected_users_count: number | null; commit_sha: string | null; sanitized_context: object; body_en: string }>("owner", "select route, error_code, occurrence_count, affected_users_count, commit_sha, sanitized_context, body_en from ai_military_dispatches order by id");
    if (rows.length >= expected) return rows;
  }
  throw new Error("nothing was written");
}
/** The same two lines, a while later. */
async function nothingMore() {
  for (let look = 0; look < 10; look++) assert.equal((await lines(2)).length, 2);
}

before(async () => {
  if (noPostgres) return;
  db = await startPostgres("trouble", { migrated: false });
  await db.run("owner", "create table user_devices (user_id text, device_id text, last_seen_at timestamptz not null default now());");
  for (const file of ["20261224_ai_military_chat.sql", "20270101_shared_rate_limits.sql", "20270111_screen_reports.sql"]) await db.run("owner", migration(file));
  cloud.database = db;
  cloud.tables = /ai_military|rate_limit/;
  Object.assign(process.env, { NODE_ENV: "production" });
});
after(async () => {
  Object.assign(process.env, { NODE_ENV: "test" });
  await db?.stop();
});
beforeEach(() => {
  world.user = null;
});

test("a page that breaks becomes one line: where, what, which version, which browsers, and nobody's name", { skip: noPostgres }, async () => {
  world.user = { id: "11111111-1111-4111-8111-111111111111", email: "amina@student.test" };
  assert.equal((await send(broken)).status, 204);
  const [line] = await lines(1);
  assert.deepEqual(
    { ...line, body_en: "" },
    { route: "/dashboard/module/[id]", error_code: "TYPE_ERROR", occurrence_count: 1, affected_users_count: 1, commit_sha: "0249039", sanitized_context: { browser: "android chrome 120", "seen_app/dashboard/module/id/page:1:2345": 1 }, body_en: "" }
  );
  assert.match(line.body_en, /Finding: A page stopped on an error screen\./);
  assert.doesNotMatch(JSON.stringify(line), /amina|1111|10\.0\.0|student\.test/);
});

test("someone not signed in is heard too: the sign-in page can break", { skip: noPostgres }, async () => {
  await send({ ...broken, page: "/login", file: undefined, position: undefined });
  const line = (await lines(2))[1];
  assert.deepEqual([line.route, line.affected_users_count], ["/login", null]);
});

test("anything else is received the same way, and leaves nothing", { skip: noPostgres }, async () => {
  const junk = ["", "not json", "[1,2]", JSON.stringify({ page: "https://elsewhere.test" }), JSON.stringify({ ...broken, kind: "x".repeat(2_000) })];
  for (const body of junk) assert.equal((await send(body)).status, 204);
  assert.equal((await send({ ...broken, page: "/pricing" }, { "sec-fetch-site": "cross-site" })).status, 204);
  await nothingMore();
});

test("one address cannot fill the registry", { skip: noPostgres }, async () => {
  const flood = { "x-forwarded-for": "10.9.9.9" };
  for (let time = 0; time < 30; time++) await send("{}", flood);
  await send({ ...broken, page: "/contact" }, flood);
  await nothingMore();
});
