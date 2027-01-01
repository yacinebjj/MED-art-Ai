import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { noPostgres, quote, startPostgres, SqlError, type Database } from "../support/postgres";

const MIGRATION = readFileSync(new URL("../../supabase/migrations/20270101_shared_rate_limits.sql", import.meta.url), "utf8");
const KEY = "a".repeat(64);
const hit = (db: Database, key = KEY, windowMs = 600_000) =>
  db.rows<{ requests_used: number; reset_in_ms: number }>("service_role", `select * from rate_limit_hit(${quote(key)}, ${windowMs})`).then((rows) => rows[0]);

let db: Database;
before(async () => {
  if (noPostgres) return;
  db = await startPostgres("rate", { migrated: false });
  await db.run("owner", MIGRATION);
  // Safe to run again.
  await db.run("owner", MIGRATION);
});
after(() => db?.stop());

test("requests arriving together on several servers are all counted", { skip: noPostgres }, async () => {
  const answers = await Promise.all(Array.from({ length: 15 }, () => hit(db)));
  assert.deepEqual(answers.map((answer) => answer.requests_used).sort((a, b) => a - b), Array.from({ length: 15 }, (_, index) => index + 1));
  for (const answer of answers) assert.ok(answer.reset_in_ms > 590_000 && answer.reset_in_ms <= 600_000);
});

test("a finished window starts again from one, and each key has its own count", { skip: noPostgres }, async () => {
  const other = "b".repeat(64);
  assert.equal((await hit(db, other)).requests_used, 1);
  await db.run("owner", `update rate_limit_counters set reset_at = now() - interval '1 second' where key = ${quote(other)}`);
  const again = await hit(db, other);
  assert.equal(again.requests_used, 1);
  assert.ok(again.reset_in_ms > 590_000);
});

test("old rows are cleared, current ones never", { skip: noPostgres }, async () => {
  await db.run("owner", `insert into rate_limit_counters select md5(n::text) || md5((n + 1)::text), 3, now() - interval '2 hours' from generate_series(1, 300) n`);
  await db.run("owner", `do $$ begin for n in 1..1500 loop perform rate_limit_hit(${quote(KEY)}, 600000); end loop; end $$`);
  const [left] = await db.rows<{ old: number; kept: number }>("owner", "select count(*) filter (where reset_at < now() - interval '1 hour') as old, count(*) filter (where reset_at > now()) as kept from rate_limit_counters");
  assert.equal(left.old, 0);
  assert.equal(left.kept, 2);
});

test("a browser can neither count nor read", { skip: noPostgres }, async () => {
  const refused = (error: unknown) => error instanceof SqlError && error.code === "42501";
  for (const sender of ["anon", { student: "00000000-0000-0000-0000-000000000001" }] as const) {
    await assert.rejects(db.run(sender, `select * from rate_limit_hit(${quote(KEY)}, 600000)`), refused);
    await assert.rejects(db.run(sender, "select * from rate_limit_counters"), refused);
  }
});

test("nonsense is refused, not counted", { skip: noPostgres }, async () => {
  await assert.rejects(hit(db, "short"), (error: unknown) => error instanceof SqlError && error.code === "22023");
  await assert.rejects(hit(db, KEY, 0), (error: unknown) => error instanceof SqlError && error.code === "22023");
});
