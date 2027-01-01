import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { cloud } from "./cloud";
import { noPostgres, quote, startPostgres, type Database } from "./postgres";
import { world } from "./stand-ins";
import { GET as invoices } from "@/app/api/billing/invoices/route";
import { buildPayments } from "@/lib/admin/data";
import { BARIDIMOB_RIP, receiptLane, type BaridiAdminRow, type BaridiReceiptRead } from "@/lib/baridimob";
import { activateReceipt, BaridiError } from "@/lib/baridimob-server";
import { PLANS, type PlanId } from "@/lib/pricing";

/** One money board: cards, BaridiMob transfers and cash codes, for the student and for the desk; a transfer pays once. */
const sql = (name: string) => readFileSync(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8");
const AMINA = "00000000-0000-4000-8000-00000000000a";
const BILAL = "00000000-0000-4000-8000-00000000000b";
const PRICE = (plan: PlanId) => PLANS[plan].priceDZD;

let db: Database;

interface Receipt {
  reference?: string;
  status?: string;
  plan?: string;
  activated?: string;
  sha?: string;
  read?: string;
  daysAgo?: number;
}
async function receipt(who: string, { reference, status = "pending", plan = "individual_monthly", activated, sha = crypto.randomUUID(), read, daysAgo = 0 }: Receipt): Promise<string> {
  const hash = Buffer.from(sha).toString("hex").padEnd(64, "0").slice(0, 64);
  const [row] = await db.rows<{ id: string }>(
    "owner",
    `insert into baridimob_payments (user_id, email, first_name, last_name, plan, amount_da, receipt_path, receipt_mime, receipt_bytes, receipt_sha256, reference, receipt_read, status, activated_plan, reviewed_at, created_at)
     values (${quote(who)}, 'a@b.dz', 'Amina', 'Test', '${plan}', ${PRICE(plan as PlanId)}, 'x', 'image/png', 1, '${hash}', ${reference ? quote(reference) : "null"}, ${read ? quote(JSON.stringify({ status: "done", reference: read })) : "null"},
             '${status}', ${activated ? quote(activated) : "null"}, ${activated ? "now()" : "null"}, now() - interval '${daysAgo} days') returning id`
  );
  return row.id;
}
const list = async () => (await (await invoices()).json()) as { success: boolean; partial?: boolean; invoices: { method: string; status: string; amount: number; planId: string; reference: string }[] };

before(async () => {
  if (noPostgres) return;
  db = await startPostgres("payments", { migrated: false });
  const payments = /create table if not exists payments \([\s\S]*?\n\);/.exec(readFileSync(new URL("../../supabase/schema.sql", import.meta.url), "utf8"))![0];
  await db.run(
    "owner",
    `create table profiles (id uuid primary key);
     create table subscriptions (user_id text primary key, email text, plan text not null, status text not null, period_start timestamptz, period_end timestamptz, chargily_checkout_id text, updated_at timestamptz);
     ${payments}
     ${sql("20261004_module_exam_regenerations.sql")}
     ${sql("20261208_activation_codes.sql")}
     ${sql("20261211_subscription_grants.sql")}
     insert into profiles (id) values ('${AMINA}'), ('${BILAL}');
     insert into subscriptions (user_id, plan, status) values ('${AMINA}', 'freemium', 'active'), ('${BILAL}', 'freemium', 'active');`
  );
  cloud.database = db;
  cloud.tables = /payments|baridimob|activation_|subscription/;
});
after(() => db?.stop());

test("the three ways of paying, in one list, newest first", { skip: noPostgres }, async () => {
  assert.equal((await invoices()).status, 401);
  world.user = { id: AMINA, email: "a@b.dz" };
  await db.run(
    "owner",
    `insert into payments (user_id, plan, amount, chargily_checkout_id, status, created_at) values
       ('${AMINA}', 'individual_annual', 2900, 'chk_1', 'paid', now() - interval '40 days'),
       ('${AMINA}', 'individual_monthly', 800, 'chk_2', 'failed', now() - interval '41 days'),
       ('${BILAL}', 'individual_monthly', 800, 'chk_3', 'paid', now());`
  );
  // BaridiMob is not set up yet: nobody has paid that way, the list is whole.
  const first = await list();
  assert.deepEqual([first.partial, first.invoices.map((line) => line.reference)], [false, ["chk_1", "chk_2"]]);

  await db.run("owner", sql("20261216_baridimob_payments.sql"));
  await receipt(AMINA, { reference: "REF1", status: "activated", activated: "individual_quad", daysAgo: 30 });
  await receipt(AMINA, { reference: "REF2", status: "replaced", daysAgo: 20 });
  await receipt(AMINA, { reference: "REF3", status: "rejected", daysAgo: 10 });
  await receipt(BILAL, { reference: "REF4" });
  await db.run(
    "owner",
    `with lot as (insert into activation_code_batches (name, partner, created_by) values ('lot', 'librairie', 'test') returning id)
     insert into activation_codes (batch_id, code, plan, duration_months, seq, status, redeemed_by, redeemed_at)
     select id, 'MED-2345-6789-ABCD', 'individual_monthly', 1, 1, 'redeemed', '${AMINA}', now() - interval '1 day' from lot;`
  );
  const all = await list();
  assert.equal(all.partial, false);
  assert.deepEqual(
    all.invoices.map((line) => [line.method, line.status, line.amount, line.planId, line.reference]),
    [
      ["code", "paid", PRICE("individual_monthly"), "individual_monthly", "MED-2345-6789-ABCD"],
      ["baridimob", "rejected", PRICE("individual_monthly"), "individual_monthly", "REF3"],
      ["baridimob", "paid", PRICE("individual_quad"), "individual_quad", "REF1"],
      ["card", "paid", 2900, "individual_annual", "chk_1"],
      ["card", "failed", 800, "individual_monthly", "chk_2"],
    ]
  );

  // One of the two others cannot be read: what is known is shown, and said to be incomplete.
  await db.run("owner", "revoke all on baridimob_payments from service_role");
  const some = await list();
  assert.deepEqual([some.partial, some.invoices.length], [true, 3]);
  await db.run("owner", "grant all on baridimob_payments to service_role; revoke all on payments from service_role");
  assert.equal((await invoices()).status, 500);
  await db.run("owner", "grant all on payments to service_role");
});

test("the desk counts the three ways in the money received", { skip: noPostgres }, async () => {
  const { totals, rows } = await buildPayments();
  const expected = { card: 2900 + 800, baridimob: PRICE("individual_quad"), code: PRICE("individual_monthly") };
  assert.deepEqual(totals.revenueBy, expected);
  assert.equal(totals.revenue, expected.card + expected.baridimob + expected.code);
  assert.deepEqual([totals.paid, totals.baridimob, totals.codes, totals.pending, totals.failed], [3, 1, 1, 1, 2]);
  assert.deepEqual(rows.map((row) => row.kind).sort(), ["baridimob", "baridimob", "baridimob", "chargily", "chargily", "chargily", "code"]);
});

test("a transfer already used activates nothing, unless the admin decides so", { skip: noPostgres }, async () => {
  await db.run("owner", "delete from baridimob_payments");
  const paid = await receipt(AMINA, { reference: "SAME1" });
  const first = await activateReceipt(paid, "individual_monthly", "admin@example.test", "https://app.test");
  assert.equal(first.row?.status, "activated");
  const plan = async (who: string) => (await db.rows<{ plan: string }>("owner", `select plan from subscriptions where user_id = '${who}'`))[0].plan;
  assert.equal(await plan(AMINA), "individual_monthly");

  const refused = (error: unknown) => error instanceof BaridiError && error.status === 409 && error.code === "duplicate" && /Rien n'a été activé/.test(error.message);
  // The same reference typed, then read on the picture only.
  const typed = await receipt(BILAL, { reference: "SAME1" });
  await assert.rejects(activateReceipt(typed, "individual_monthly", "admin@example.test", "https://app.test"), refused);
  await db.run("owner", `update baridimob_payments set reference = null, receipt_read = '{"status":"done","reference":"SAME1"}' where id = '${typed}'`);
  await assert.rejects(activateReceipt(typed, "individual_monthly", "admin@example.test", "https://app.test"), refused);
  assert.equal(await plan(BILAL), "freemium");
  assert.deepEqual(await db.rows("owner", `select status, activated_plan from baridimob_payments where id = '${typed}'`), [{ status: "pending", activated_plan: null }]);

  // The admin was shown it, and keeps the last word.
  const forced = await activateReceipt(typed, "individual_monthly", "admin@example.test", "https://app.test", true);
  assert.equal(forced.row?.status, "activated");
  assert.equal(await plan(BILAL), "individual_monthly");

  // A transfer of its own goes through at once, and a receipt is never activated twice.
  await db.run("owner", "delete from baridimob_payments");
  const alone = await receipt(AMINA, { reference: "OTHER9" });
  await activateReceipt(alone, "individual_monthly", "admin@example.test", "https://app.test");
  await assert.rejects(activateReceipt(alone, "individual_monthly", "admin@example.test", "https://app.test"), (error: unknown) => error instanceof BaridiError && error.code === undefined);
});

test("« Prêts à valider » holds only receipts where everything agrees", () => {
  const read: BaridiReceiptRead = { status: "done", at: "", model: "m", receipt: true, success: true, rip: BARIDIMOB_RIP, amount: 800, date: null, reference: "REF12345" } as BaridiReceiptRead;
  const row = { status: "pending", fraudLevel: "clean", read, amount: 800, reference: null } as Pick<BaridiAdminRow, "status" | "fraudLevel" | "read" | "amount" | "reference">;
  assert.equal(receiptLane(row), "ready");
  const other = (change: Partial<BaridiReceiptRead>) => receiptLane({ ...row, read: { ...read, ...change } });
  assert.equal(other({ success: null }), "ready");
  for (const change of [{ amount: 700 }, { amount: null }, { rip: null }, { rip: "00799999000000000000" }, { receipt: false }, { receipt: null }, { success: false }, { reference: null }, { status: "failed" }, { status: "off" }]) {
    assert.equal(other(change as Partial<BaridiReceiptRead>), "check", JSON.stringify(change));
  }
  assert.equal(receiptLane({ ...row, read: null }), "check");
  assert.equal(receiptLane({ ...row, fraudLevel: "warning" }), "check");
  assert.equal(receiptLane({ ...row, fraudLevel: "suspicious" }), "aside");
});
