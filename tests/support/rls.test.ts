import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before, describe } from "node:test";
import { SqlError, migration, noPostgres, quote, startPostgres, type Database, type Sender } from "./postgres";

/** The migration itself, on a real PostgreSQL: what a student's own session can do with the table, whatever the app says. */
describe("rights and limits held by the database", { skip: noPostgres }, () => {
  let db: Database;
  const person = async () => {
    const id = randomUUID();
    await db.run("owner", `insert into auth.users values ('${id}', '${id}@example.test')`);
    return id;
  };
  const refused = (work: Promise<unknown>, code: string, message?: RegExp) =>
    assert.rejects(work, (error) => error instanceof SqlError && error.code === code && (!message || message.test(error.message)));
  const write = (sender: Sender, userId: string, more: Record<string, unknown> = {}) => {
    const row: Record<string, unknown> = { user_id: userId, type: "issue", category: "bug", message: "Le bouton ne répond plus.", ...more };
    return db.rows<{ id: string }>(sender, `insert into public.support_tickets (${Object.keys(row).join(", ")}) values (${Object.values(row).map(quote).join(", ")}) returning id`);
  };

  before(async () => {
    db = await startPostgres("rls");
  });
  after(() => db?.stop());

  test("a student writes in their own name only", async () => {
    const [amel, badis] = [await person(), await person()];
    const [mine] = await write({ student: amel }, amel);
    assert.ok(mine.id);
    await write({ student: amel }, amel, { type: "feedback", category: null, rating: 5 });
    await refused(write({ student: amel }, badis), "42501", /row-level security/);
    await refused(write("anon", amel), "42501");
    assert.equal((await db.rows("service_role", `select id from public.support_tickets where user_id = '${badis}'`)).length, 0);
  });

  test("what belongs to the team cannot be written by a student", async () => {
    const amel = await person();
    for (const field of [{ status: "resolved" }, { admin_note: "x" }, { admin_reply: "x" }, { screenshot_path: `${amel}/x.webp` }, { created_at: "2020-01-01" }, { id: randomUUID() }, { resolved_at: "2026-01-01" }]) {
      await refused(write({ student: amel }, amel, field), "42501", /permission denied/);
    }
  });

  test("a student reads their own messages, never someone else's, never the internal note", async () => {
    const [amel, badis] = [await person(), await person()];
    const [{ id }] = await write({ student: amel }, amel);
    await write({ student: badis }, badis);
    await db.run("service_role", `update public.support_tickets set admin_note = 'compte à surveiller', admin_reply = 'C''est corrigé.', status = 'resolved' where id = '${id}'`);

    const seen = await db.rows({ student: amel }, "select id, user_id, message, status, admin_reply, replied_at, resolved_at from public.support_tickets");
    assert.equal(seen.length, 1);
    assert.deepEqual([seen[0].id, seen[0].status, seen[0].admin_reply], [id, "resolved", "C'est corrigé."]);
    assert.equal((await db.rows({ student: badis }, `select id from public.support_tickets where id = '${id}'`)).length, 0);

    for (const column of ["*", "admin_note", "metadata", "screenshot_path", "updated_at", "client_key"]) {
      await refused(db.rows({ student: amel }, `select ${column} from public.support_tickets`), "42501", /permission denied/);
    }
    // Nor by asking around it: a filter reads the column too.
    await refused(db.rows({ student: amel }, "select id from public.support_tickets where admin_note like 'compte%'"), "42501");
    await refused(db.rows("anon", "select id from public.support_tickets"), "42501");
  });

  test("a student changes nothing and deletes nothing", async () => {
    const amel = await person();
    const [{ id }] = await write({ student: amel }, amel);
    await refused(db.run({ student: amel }, `update public.support_tickets set message = 'autre chose à dire' where id = '${id}'`), "42501");
    await refused(db.run({ student: amel }, `update public.support_tickets set status = 'resolved' where id = '${id}'`), "42501");
    await refused(db.run({ student: amel }, `delete from public.support_tickets where id = '${id}'`), "42501");
    await refused(db.run({ student: amel }, "truncate public.support_tickets"), "42501");
  });

  test("the team's functions answer the server only", async () => {
    const amel = await person();
    for (const sender of [{ student: amel }, "anon"] as Sender[]) {
      await refused(db.rows(sender, "select public.support_overview()"), "42501");
      await refused(db.rows(sender, "select * from public.support_admin_list()"), "42501");
      await refused(db.rows(sender, "select public.support_tickets_guard()"), "42501");
    }
    assert.ok((await db.rows("service_role", "select id from public.support_admin_list()")).length > 0);
  });

  test("a message that does not hold together is refused", async () => {
    const amel = await person();
    const bad: Record<string, unknown>[] = [
      { type: "feedback" },
      { type: "feedback", rating: 3 },
      { type: "issue", category: null },
      { type: "issue", rating: 3 },
      { type: "feedback", category: null, rating: 6 },
      { type: "question" },
      { category: "autre" },
      { message: "court" },
      { message: "            \n\t        " },
      { message: "a".repeat(2001) },
      { metadata: "[]" },
      { metadata: JSON.stringify({ page: "x".repeat(8000) }) },
    ];
    for (const more of bad) await refused(write({ student: amel }, amel, more), "23514");
    const [{ id }] = await write({ student: amel }, amel, { message: "🩺".repeat(2000) });
    await refused(db.run("service_role", `update public.support_tickets set screenshot_path = '${randomUUID()}/x.webp' where id = '${id}'`), "23514");
  });

  test("five messages an hour, then the wait is given", async () => {
    const [amel, badis] = [await person(), await person()];
    for (let i = 0; i < 5; i += 1) await write({ student: amel }, amel);
    await assert.rejects(write({ student: amel }, amel), (error) => {
      assert.ok(error instanceof SqlError);
      assert.deepEqual([error.code, error.message], ["P0001", "support_rate_limited"]);
      assert.ok(Number(error.details) > 3500 && Number(error.details) <= 3600, String(error.details));
      return true;
    });
    // The server is held to it like the student, and nobody else is.
    await refused(write("service_role", amel), "P0001");
    await write({ student: badis }, badis);
    // One place comes back when the oldest of the five is an hour old.
    await db.run("owner", `update public.support_tickets set created_at = now() - interval '59 minutes' where id = (select id from public.support_tickets where user_id = '${amel}' order by created_at limit 1)`);
    await assert.rejects(write({ student: amel }, amel), (error) => error instanceof SqlError && Number(error.details) <= 60 && Number(error.details) > 50);
    await db.run("owner", `update public.support_tickets set created_at = now() - interval '61 minutes' where id = (select id from public.support_tickets where user_id = '${amel}' order by created_at limit 1)`);
    await write({ student: amel }, amel);
    await refused(write({ student: amel }, amel), "P0001");
  });

  test("fifteen messages a day", async () => {
    const amel = await person();
    await db.run(
      "owner",
      `alter table public.support_tickets disable trigger support_tickets_guard;
       insert into public.support_tickets (user_id, type, category, message, created_at)
         select '${amel}', 'issue', 'bug', 'Le bouton ne répond plus.', now() - interval '23 hours' + n * interval '1 minute' from generate_series(1, 15) n;
       alter table public.support_tickets enable trigger support_tickets_guard;`
    );
    await assert.rejects(write({ student: amel }, amel), (error) => error instanceof SqlError && error.message === "support_rate_limited" && Number(error.details) > 3600 && Number(error.details) < 3720);
  });

  test("twelve messages at the same instant: five pass", async () => {
    const amel = await person();
    const sent = await Promise.allSettled(Array.from({ length: 12 }, () => write({ student: amel }, amel)));
    assert.equal(sent.filter((one) => one.status === "fulfilled").length, 5);
    assert.ok(sent.every((one) => one.status === "fulfilled" || (one.reason as SqlError).message === "support_rate_limited"));
  });

  test("the same sending, played again, is one message and costs nothing", async () => {
    const amel = await person();
    const client_key = randomUUID();
    const twice = await Promise.allSettled([1, 2, 3].map(() => write({ student: amel }, amel, { client_key })));
    assert.equal(twice.filter((one) => one.status === "fulfilled").length, 1);
    assert.ok(twice.every((one) => one.status === "fulfilled" || (one.reason as SqlError).code === "23505"));
    for (let i = 0; i < 4; i += 1) await write({ student: amel }, amel);
    // Full: the repeated one still says « already there », not « too many ».
    await refused(write({ student: amel }, amel, { client_key }), "23505");
    await refused(write({ student: amel }, amel), "P0001");
  });

  test("trying in someone else's name tells nothing about them", async () => {
    const [amel, badis] = [await person(), await person()];
    for (let i = 0; i < 5; i += 1) await write({ student: badis }, badis);
    await refused(write({ student: amel }, badis), "42501", /row-level security/);
  });

  test("the dates follow the work of the team", async () => {
    const amel = await person();
    const [{ id }] = await write({ student: amel }, amel);
    type Dates = { status: string; resolved_at: string | null; replied_at: string | null; updated_at: string };
    const change = async (set: string) => (await db.rows<Dates>("service_role", `update public.support_tickets set ${set} where id = '${id}' returning status, resolved_at, replied_at, updated_at`))[0];
    const noted = await change("admin_note = 'vu'");
    assert.deepEqual([noted.resolved_at, noted.replied_at], [null, null]);
    const solved = await change("status = 'resolved'");
    assert.ok(solved.resolved_at && solved.updated_at > noted.updated_at);
    const answered = await change("admin_reply = 'Merci !'");
    assert.ok(answered.replied_at);
    assert.equal(answered.resolved_at, solved.resolved_at);
    assert.equal((await change("admin_reply = 'Merci !', admin_note = 'encore'")).replied_at, answered.replied_at);
    const reopened = await change("status = 'in_progress', admin_reply = null");
    assert.deepEqual([reopened.resolved_at, reopened.replied_at], [null, null]);
  });

  test("the messages of a deleted account go with it", async () => {
    const amel = await person();
    await write({ student: amel }, amel);
    await db.run("owner", `delete from auth.users where id = '${amel}'`);
    assert.equal((await db.rows("service_role", `select id from public.support_tickets where user_id = '${amel}'`)).length, 0);
  });

  test("the list finds a message by its words, its reference or its author, page after page", async () => {
    const [amel, badis] = [await person(), await person()];
    await db.run("owner", "delete from public.support_tickets");
    const [{ id }] = await write({ student: amel }, amel, { message: "La Génération s'arrête à 80 %", category: "generation" });
    await write({ student: badis }, badis, { type: "feedback", category: null, rating: 2, message: "Trop lent sur mon téléphone" });
    const found = async (args: string) => (await db.rows<{ id: string }>("service_role", `select id from public.support_admin_list(${args})`)).map((row) => row.id);
    assert.deepEqual(await found("p_query := 'generation s''arrete'"), [id]);
    assert.deepEqual(await found("p_query := '80 %'"), [id]);
    assert.deepEqual(await found("p_query := '100 %'"), []);
    assert.deepEqual(await found(`p_query := '#${id.slice(0, 6).toUpperCase()}'`), [id]);
    assert.deepEqual(await found(`p_query := 'amel', p_user_ids := '{${amel}}'`), [id]);
    assert.deepEqual(await found("p_type := 'issue', p_category := 'generation', p_status := 'new'"), [id]);
    assert.equal((await found("p_rating := 2")).length, 1);
    assert.deepEqual(await found("p_type := 'issue', p_status := 'resolved'"), []);

    // Several messages of the very same instant are neither lost nor repeated between two pages.
    await db.run("owner", "update public.support_tickets set created_at = '2026-12-01T10:00:00Z'");
    for (const user of [amel, badis]) for (let i = 0; i < 3; i += 1) await write({ student: user }, user);
    const seen: string[] = [];
    let cursor = "";
    for (let page = 0; page < 6; page += 1) {
      const rows = await db.rows<{ id: string; created_at: string }>("service_role", `select id, created_at from public.support_admin_list(p_limit := 3${cursor})`);
      if (rows.length === 0) break;
      seen.push(...rows.map((row) => row.id));
      const last = rows.at(-1)!;
      cursor = `, p_before := '${last.created_at}', p_before_id := '${last.id}'`;
    }
    assert.equal(seen.length, 8);
    assert.equal(new Set(seen).size, 8);
  });

  test("the figures count what they say", async () => {
    const [amel, badis] = [await person(), await person()];
    await db.run("owner", "delete from public.support_tickets");
    await write({ student: amel }, amel, { type: "feedback", category: null, rating: 5, metadata: JSON.stringify({ topics: ["qcm", "copilot"] }) });
    await write({ student: badis }, badis, { type: "feedback", category: null, rating: 2, metadata: JSON.stringify({ topics: ["qcm"] }) });
    const [{ id }] = await write({ student: amel }, amel, { category: "audio" });
    await write({ student: badis }, badis, { category: "audio" });
    await db.run("owner", `update public.support_tickets set created_at = now() - interval '2 hours' where id = '${id}'`);
    await db.run("service_role", `update public.support_tickets set status = 'resolved' where id = '${id}'`);
    const [{ figures }] = await db.rows<{ figures: unknown }>("service_role", "select public.support_overview() as figures");
    assert.deepEqual(figures, {
      counts: { feedback: { new: 2, in_progress: 0, resolved: 0 }, issue: { new: 1, in_progress: 0, resolved: 1 } },
      open_categories: { audio: 1 },
      stars: [0, 1, 0, 0, 1],
      topics: [{ id: "qcm", n: 2 }, { id: "copilot", n: 1 }],
      resolve_minutes: 120,
    });
  });

  test("the migration can be run again without losing anything, and undone", async () => {
    const kept = await db.rows("service_role", "select id, message, status from public.support_tickets order by id");
    assert.ok(kept.length > 0);
    // The line the SQL editor shows at the end.
    assert.equal((await db.run("owner", migration())).split("\n").at(-1), "t|t|f|f|t");
    assert.deepEqual(await db.rows("service_role", "select id, message, status from public.support_tickets order by id"), kept);
    const undo = migration().split("-- Retour en arrière")[1].split("\n").slice(1).map((line) => line.replace(/^--\s*/, "")).join("\n");
    await db.run("owner", undo);
    const [{ left }] = await db.rows<{ left: number }>("owner", `select (select count(*) from pg_class where relname like 'support_%') + (select count(*) from pg_proc where proname like 'support_%') as "left"`);
    assert.equal(left, 0);
    await db.run("owner", migration());
  });
});
