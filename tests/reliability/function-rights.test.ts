import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { noPostgres, SqlError, startPostgres, type Database } from "../support/postgres";

const ROOT = new URL("../../", import.meta.url).pathname;
const MIGRATION = readFileSync(join(ROOT, "supabase/migrations/20270105_function_rights.sql"), "utf8");
const AMINA = "11111111-1111-4111-8111-111111111111";
const refused = (error: unknown) => error instanceof SqlError && error.code === "42501";

let db: Database;
before(async () => {
  if (noPostgres) return;
  db = await startPostgres("rights", { migrated: false });
  await db.run(
    "owner",
    `create function reserve_something(p_user_id text) returns integer language sql as 'select 1';
     create function is_member(p_user uuid) returns boolean language sql as 'select true';
     create function stamp() returns trigger language plpgsql as 'begin new.label := upper(new.label); return new; end';
     create function starting_label() returns text language sql as $f$ select 'draft'::text $f$;
     create table rooms (id serial primary key, label text default starting_label());
     create trigger rooms_stamp before insert on rooms for each row execute function stamp();
     alter table rooms enable row level security;
     create policy rooms_all on rooms for all to authenticated using (is_member('${AMINA}')) with check (is_member('${AMINA}'));
     grant select, insert on rooms to authenticated;
     grant usage on sequence rooms_id_seq to authenticated;`
  );
  await db.run("owner", MIGRATION);
  await db.run("owner", MIGRATION);
});
after(() => db?.stop());

test("the site's functions answer the server, not a browser", { skip: noPostgres }, async () => {
  assert.deepEqual(await db.rows("service_role", "select reserve_something('x') as n"), [{ n: 1 }]);
  for (const sender of ["anon", { student: AMINA }] as const) await assert.rejects(db.run(sender, "select reserve_something('x')"), refused);
});

test("row rules, default values and triggers keep working for a student", { skip: noPostgres }, async () => {
  await db.run({ student: AMINA }, "insert into rooms default values");
  assert.deepEqual(await db.rows({ student: AMINA }, "select label from rooms"), [{ label: "DRAFT" }]);
});

test("the browser's code calls no database function", () => {
  const files = (folder: string): string[] =>
    readdirSync(join(ROOT, folder)).flatMap((name) => {
      const path = join(folder, name);
      return statSync(join(ROOT, path)).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
    });
  const calling = ["app", "components", "hooks", "lib", "providers", "store"].flatMap(files).filter((file) => /\.rpc\(/.test(readFileSync(join(ROOT, file), "utf8")));
  assert.ok(calling.length > 20);
  for (const file of calling) assert.match(readFileSync(join(ROOT, file), "utf8"), /getSupabaseAdmin/, `${file} calls a function without the server key`);
});
