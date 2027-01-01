import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { migration, noPostgres, startPostgres, type Database } from "./postgres";

/**
 * The whole database, from this project alone (supabase/README.md): schema.sql,
 * then every migration in the order of its name, on an empty PostgreSQL.
 */

const root = new URL("../../", import.meta.url);
const MIGRATIONS = readdirSync(new URL("supabase/migrations", root)).sort();

/** What a Supabase project also comes with, and that these files speak of. An array stands for pgvector: nothing here searches by meaning. */
const MORE_OF_SUPABASE = `
create publication supabase_realtime;
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role' $$;
create domain public.vector_1536 as float8[];
create function public.vector_distance(public.vector_1536, public.vector_1536) returns float8 language sql immutable as $$ select 0::float8 $$;
create operator public.<=> (leftarg = public.vector_1536, rightarg = public.vector_1536, function = public.vector_distance);
`;
const withoutVectors = (sql: string) =>
  sql
    .replace(/create extension[^;]*\bvector\b[^;]*;/gi, "")
    .replace(/create index[^;]*vector_cosine_ops[^;]*;/gi, "")
    .replace(/\bvector\(1536\)/gi, "public.vector_1536");

let db: Database;
before(async () => {
  if (noPostgres) return;
  db = await startPostgres("rebuild", { migrated: false });
  await db.run("owner", MORE_OF_SUPABASE);
});
after(async () => {
  await db?.stop();
});
async function play(file: string, sql: string) {
  await assert.doesNotReject(db.run("owner", withoutVectors(sql)), file);
}

test("an empty database takes every file, without one refusal", { skip: noPostgres }, async () => {
  await play("schema.sql", readFileSync(new URL("supabase/schema.sql", root), "utf8"));
  for (const file of MIGRATIONS) await play(file, migration(file));
});

test("the migrations can all be run again", { skip: noPostgres }, async () => {
  for (const file of MIGRATIONS) await play(file, migration(file));
});

test("the script that erased the testing period is closed", { skip: noPostgres }, async () => {
  const student = "00000000-0000-4000-8000-000000000001";
  await db.run("owner", `insert into auth.users (id, email) values ('${student}', 'a@example.com'); insert into user_notes (user_id, title, content) values ('${student}', 'Ma note', 'Cours')`);
  await assert.rejects(db.run("owner", readFileSync(new URL("supabase/maintenance/2026-10-13_end_of_testing_reset.sql", root), "utf8")), /the testing period is over/i);
  assert.deepEqual(await db.rows("owner", "select title from user_notes"), [{ title: "Ma note" }]);
});

test("the programme is complete: three courses of study, each of their years, and modules in every one", { skip: noPostgres }, async () => {
  const years = await db.rows<{ specialty: string; years: string; empty: number }>(
    "owner",
    `select s.name as specialty, string_agg(y.name, ', ' order by y.level) as years,
            count(*) filter (where not exists (select 1 from curriculum_modules m where m.year_id = y.id)) as empty
       from curriculum_specialties s join curriculum_academic_years y on y.specialty_id = s.id group by s.name order by s.name`
  );
  const six = "1ère année, 2ème année, 3ème année, 4ème année, 5ème année, 6ème année";
  assert.deepEqual(years, [
    { specialty: "Médecine", years: `${six}, 7ème année`, empty: 0 },
    { specialty: "Médecine Dentaire", years: six, empty: 0 },
    { specialty: "Pharmacie", years: six, empty: 0 },
  ]);
});

/** A memory of answers that was given up: schema.sql drops its tables, and nothing calls these two files any more. */
const GIVEN_UP = ["lib/ai/semantic-cache.ts", "lib/cache-prewarming.ts"];

test("every table, column and function the app names is there", { skip: noPostgres }, async () => {
  const files = ["app", "lib", "components", "hooks", "providers"]
    .flatMap((folder) => readdirSync(new URL(folder, root), { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) => `${entry.parentPath}/${entry.name}`.replace(root.pathname, ""))
    .filter((file) => !GIVEN_UP.includes(file));
  const sources = files.map((file) => readFileSync(new URL(file, root), "utf8"));
  assert.deepEqual(files.filter((_, at) => /\/(semantic-cache|cache-prewarming)["']/.test(sources[at])), []);
  const columns = await db.rows<{ name: string }>("owner", "select table_name || '.' || column_name as name from information_schema.columns where table_schema = 'public'");
  const functions = await db.rows<{ name: string }>("owner", "select proname as name from pg_proc where pronamespace = 'public'::regnamespace");
  const there = new Set([...columns, ...columns.map(({ name }) => ({ name: name.split(".")[0] })), ...functions.map(({ name }) => ({ name: `${name}()` }))].map(({ name }) => name));

  const named = new Set<string>();
  for (const source of sources) {
    for (const [, name] of source.matchAll(/\.rpc\(\s*"(\w+)"/g)) named.add(`${name}()`);
    for (const [, table] of source.matchAll(/(?<!storage\s*)\.from\(\s*"([a-z_]+)"/g)) named.add(table);
    // « id, title, when:created_at, data->>kind »; what is inside brackets belongs to another table.
    for (const [, table, list] of source.matchAll(/\.from\(\s*"([a-z_]+)"\s*\)\s*\.select\(\s*"([^"]+)"/g)) {
      for (const part of list.replace(/[\w!:]*\([^()]*(?:\([^()]*\)[^()]*)*\)/g, "").split(",")) {
        const column = /^(?:\w+:)?(\w+)/.exec(part.trim())?.[1];
        if (column) named.add(`${table}.${column}`);
      }
    }
  }
  assert.ok(named.size > 200, String(named.size));
  assert.deepEqual([...named].filter((name) => !there.has(name)).sort(), []);
});
