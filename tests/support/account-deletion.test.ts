import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { cloud } from "./cloud";
import { noPostgres, quote, SqlError, startPostgres, type Database } from "./postgres";

const migration = (file: string) => readFileSync(new URL(`../../supabase/migrations/${file}`, import.meta.url), "utf8");
const AMINA = "11111111-1111-4111-8111-111111111111";
const KARIM = "22222222-2222-4222-8222-222222222222";
const skip = noPostgres;

let db: Database;
before(async () => {
  if (skip) return;
  db = await startPostgres("deletion", { migrated: false });
  await db.run("owner", "create table subscriptions (user_id text primary key, email text)");
  await db.run("owner", "create table tableau_lessons (id serial primary key, user_id text not null, title text)");
  await db.run("owner", migration("20261208_activation_codes.sql").split("-- Les compteurs qu'une activation")[0]);
  await db.run("owner", "grant select on activation_codes, activation_code_attempts to service_role");
  await db.run("owner", migration("20261216_baridimob_payments.sql"));
  cloud.database = db;
  cloud.tables = /^(rpc\/activation_forget_account|subscriptions|tableau_lessons|baridimob_payments|studio_live_chapters)$/;
  let serial = 0;
  for (const student of [AMINA, KARIM]) {
    await db.run("owner", `insert into subscriptions values (${quote(student)}, 'someone@example.test')`);
    await db.run("owner", `insert into tableau_lessons (user_id, title) values (${quote(student)}, 'Leçon')`);
    for (const status of ["activated", "rejected", "replaced"]) {
      const file = `${student}/${status}.png`;
      await db.run(
        "owner",
        `insert into baridimob_payments (user_id, email, first_name, last_name, plan, amount_da, receipt_path, receipt_mime, receipt_bytes, receipt_sha256, reference, status, activated_plan, reviewed_at)
         values (${quote(student)}, 'someone@example.test', 'Amina', 'B', 'individual_monthly', 800, ${quote(file)}, 'image/png', 10, ${quote(String(++serial).repeat(64).slice(0, 64))}, ${quote(`REF${serial}000`)}, ${quote(status)}, ${status === "activated" ? "'individual_monthly', now()" : "null, null"})`
      );
      cloud.files.set(`baridimob-receipts/${file}`, { body: Buffer.from("x"), type: "image/png" });
    }
    cloud.files.set(`vocal-sessions/${student}/job-1/part-000.mp3`, { body: Buffer.from("x"), type: "audio/mpeg" });
    cloud.files.set(`avatars/${student}/p.jpg`, { body: Buffer.from("x"), type: "image/jpeg" });
  }
  await db.run(
    "owner",
    `with lot as (insert into activation_code_batches (name, partner, created_by) values ('Lot', 'Librairie', 'admin') returning id)
     insert into activation_codes (batch_id, code, plan, duration_months, seq, status, redeemed_at, redeemed_by, redeemed_email, redeemed_name, redeemed_ip, redeemed_user_agent)
     select id, 'MED-AAAA-BBBB-CCC' || n, 'individual_monthly', 1, n, 'redeemed', now(), case n when 2 then ${quote(AMINA)} else ${quote(KARIM)} end, 'someone@example.test', 'Someone', '192.0.2.1', 'Browser' from lot, generate_series(2, 3) n`
  );
  await db.run("owner", `insert into activation_code_attempts (user_id, ip, outcome, created_at) values (${quote(AMINA)}, '192.0.2.1', 'invalid', now() - interval '2 days'), (${quote(AMINA)}, '192.0.2.1', 'invalid', now()), (${quote(KARIM)}, '192.0.2.2', 'invalid', now() - interval '2 days')`);
});
after(() => db?.stop());

const deletion = () => import("@/lib/account-deletion");
const admin = async () => (await import("@/lib/supabase/server")).getSupabaseAdmin();

test("a receipt the team is still checking holds the deletion back, and only that", { skip }, async () => {
  const { deletionBlocker } = await deletion();
  assert.equal(await deletionBlocker(await admin(), AMINA), null);
  await db.run("owner", `update baridimob_payments set status = 'pending' where user_id = ${quote(AMINA)} and status = 'rejected'`);
  const blocker = await deletionBlocker(await admin(), AMINA);
  assert.equal(blocker?.code, "payment_pending");
  assert.match(blocker!.message, /en cours de vérification/);
  assert.equal(await deletionBlocker(await admin(), KARIM), null);
  await db.run("owner", `update baridimob_payments set status = 'rejected' where user_id = ${quote(AMINA)} and status = 'pending'`);
});

test("before the migration is run, the account still goes, and the log says the code keeps a name", { skip }, async () => {
  const { cleanUpAfterDeletion } = await deletion();
  const logged: string[] = [];
  const { error } = console;
  console.error = (...words: unknown[]) => void logged.push(words.join(" "));
  try {
    assert.equal(await cleanUpAfterDeletion(await admin(), "33333333-3333-4333-8333-333333333333", new Map()), false);
  } finally {
    console.error = error;
  }
  assert.match(logged.join("\n"), /activation_codes/);
});

test("nothing personal stays behind, payments made do, and nobody else loses anything", { skip }, async () => {
  await db.run("owner", migration("20270104_account_deletion.sql"));
  await db.run("owner", migration("20270104_account_deletion.sql"));
  const { cleanUpAfterDeletion } = await deletion();
  assert.equal(await cleanUpAfterDeletion(await admin(), AMINA, new Map()), true);

  assert.deepEqual(Array.from(cloud.files.keys()).filter((file) => file.includes(AMINA)), [`baridimob-receipts/${AMINA}/activated.png`]);
  assert.equal(Array.from(cloud.files.keys()).filter((file) => file.includes(KARIM)).length, 5);

  const receipts = await db.rows<Record<string, string | null>>("owner", "select user_id, status, first_name, last_name, email, reference from baridimob_payments order by reference");
  for (const receipt of receipts) {
    const erased = receipt.user_id === AMINA && receipt.status !== "activated";
    assert.equal(receipt.first_name, erased ? "Compte" : "Amina");
    assert.equal(receipt.last_name, erased ? "supprimé" : "B");
    assert.equal(receipt.email, erased ? null : "someone@example.test");
    assert.ok(receipt.reference, "the reference still protects against a second use");
  }
  assert.deepEqual(await db.rows("owner", "select user_id from subscriptions"), [{ user_id: KARIM }]);
  assert.deepEqual(await db.rows("owner", "select user_id from tableau_lessons"), [{ user_id: KARIM }]);

  const codes = await db.rows<Record<string, string | null>>("owner", "select redeemed_by, status, redeemed_at, redeemed_email, redeemed_name, redeemed_ip, redeemed_user_agent from activation_codes order by seq");
  assert.deepEqual([codes[0].status, codes[0].redeemed_by, codes[0].redeemed_email, codes[0].redeemed_name, codes[0].redeemed_ip, codes[0].redeemed_user_agent], ["redeemed", AMINA, null, null, null, null]);
  assert.ok(codes[0].redeemed_at);
  assert.equal(codes[1].redeemed_name, "Someone");
  // The last hour's attempt still counts for the address; nothing says whose it was.
  assert.deepEqual(await db.rows("owner", "select user_id, ip from activation_code_attempts order by ip"), [
    { user_id: "deleted", ip: "192.0.2.1" },
    { user_id: KARIM, ip: "192.0.2.2" },
  ]);
});

test("a browser can't ask for it", { skip }, async () => {
  for (const sender of ["anon", { student: KARIM }] as const) {
    await assert.rejects(db.run(sender, `select activation_forget_account(${quote(KARIM)})`), (error: unknown) => error instanceof SqlError && error.code === "42501");
  }
});
