import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { noPostgres, quote, SqlError, startPostgres, type Database } from "../support/postgres";
import { PLANS, type PlanId } from "@/lib/pricing";

/**
 * Time added to a subscription: the real functions, on a real database, as
 * they are in force and then once 20270106 has run.
 */
const sql = (name: string) => readFileSync(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8");
const PAID = (Object.keys(PLANS) as PlanId[]).filter((id) => id !== "freemium");
const CODES = ["individual_monthly", "individual_quad", "individual_annual"] as const;
const COUNTERS = { courses_created_used: 12, exams_used: 3, syntheses_used: 2, generations_used: 40, chat_messages_used: 7 };

let db: Database;
let n = 0;

/** A student with this plan (`days` left, negative: ended), the month's counters used and 5 regenerations used. */
async function student(plan: string, days: number | null): Promise<string> {
  const id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const end = days === null ? "null" : `now() + interval '${days} days'`;
  await db.run(
    "owner",
    `insert into profiles (id, module_exam_regenerations_used) values ('${id}', 5);
     insert into subscriptions (user_id, plan, status, period_start, period_end, generations_period_start, ${Object.keys(COUNTERS).join(", ")})
     values ('${id}', '${plan}', 'active', now() - interval '10 days', ${end}, now() - interval '10 days', ${Object.values(COUNTERS).join(", ")});`
  );
  return id;
}

const CHARS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
function newCode(): string {
  const digits = (value: number, length: number) => Array.from({ length }, (_, i) => CHARS[Math.floor(value / CHARS.length ** i) % CHARS.length]).join("");
  return `MED-${digits(++n, 4)}-${digits(n * 7, 4)}-${digits(n * 13, 4)}`;
}
/** A code on sale. */
async function code(plan: string): Promise<string> {
  const text = newCode();
  const months = PLANS[plan as PlanId].durationMonths;
  await db.run(
    "owner",
    `with lot as (insert into activation_code_batches (name, partner, created_by) values ('lot', 'librairie', 'test') returning id)
     insert into activation_codes (batch_id, code, plan, duration_months, seq) select id, '${text}', '${plan}', ${months}, 1 from lot;`
  );
  return text;
}

const redeem = async (who: string, text: string, ip = "10.0.0.1") =>
  (await db.rows<{ r: Record<string, unknown> }>("service_role", `select activation_redeem_code(${quote(text)}, ${quote(who)}, 'a@b.dz', 'Amina', ${quote(ip)}, 'tel') as r`))[0].r;
const pay = async (who: string, key: string, plan: string, end: string | null = null) =>
  (await db.rows<{ r: Record<string, unknown> }>("service_role", `select subscription_apply_grant(${quote(who)}, ${quote(key)}, ${quote(plan)}, ${PLANS[plan as PlanId].durationMonths}, null, ${end ?? "null"}) as r`))[0].r;

/** What the student has now: plan, days left, the month's counters, regenerations used. */
async function account(who: string) {
  const [row] = await db.rows<Record<string, unknown>>(
    "service_role",
    `select s.plan, s.status, round(extract(epoch from s.period_end - now()) / 86400)::int as days, s.courses_created_used, s.exams_used, s.syntheses_used, s.generations_used, s.chat_messages_used,
            round(extract(epoch from now() - s.generations_period_start) / 86400)::int as month_started, p.module_exam_regenerations_used as regenerations
     from subscriptions s join profiles p on p.id::text = s.user_id where s.user_id = ${quote(who)}`
  );
  return row;
}
/** Days from now to `months` after an end in `days` days, as PostgreSQL counts months. */
const daysAfter = async (days: number, months: number) =>
  Number((await db.rows<{ d: number }>("owner", `select round(extract(epoch from (now() + interval '${days} days') + make_interval(months => ${months}) - now()) / 86400)::int as d`))[0].d);

before(async () => {
  if (noPostgres) return;
  db = await startPostgres("renewal", { migrated: false });
  await db.run(
    "owner",
    `create table profiles (id uuid primary key);
     create table subscriptions (user_id text primary key, email text, plan text not null, status text not null, period_start timestamptz, period_end timestamptz, chargily_checkout_id text, updated_at timestamptz);
     grant all on profiles, subscriptions to service_role;
     ${sql("20261004_module_exam_regenerations.sql")}
     ${sql("20261208_activation_codes.sql")}
     ${sql("20261211_subscription_grants.sql")}`
  );
});
after(() => db?.stop());

test("before the migration, a shorter code lowers the plan: the fault being closed", { skip: noPostgres }, async () => {
  const who = await student("individual_annual", 200);
  await redeem(who, await code("individual_monthly"));
  assert.equal((await account(who)).plan, "individual_monthly");
});

test("the migration runs, then runs again", { skip: noPostgres }, async () => {
  await db.run("owner", sql("20270106_renewal_keeps_everything.sql"));
  await db.run("owner", sql("20270106_renewal_keeps_everything.sql"));
});

test("a running plan keeps its courses a month, whatever is added to it", { skip: noPostgres }, async () => {
  for (const current of PAID) {
    for (const bought of CODES) {
      const best = PLANS[current].coursesPerMonth > PLANS[bought].coursesPerMonth ? current : bought;
      for (const way of ["code", "payment"] as const) {
        const who = await student(current, 20);
        const answer = way === "code" ? await redeem(who, await code(bought)) : await pay(who, `p${n}`, bought);
        const label = `${current} + ${bought} (${way})`;
        assert.equal(answer.ok, true, label);
        assert.equal(way === "code" ? answer.plan_in_force : answer.plan, best, label);
        if (way === "code") assert.equal(answer.plan, bought, label);
        assert.deepEqual(
          await account(who),
          { plan: best, status: "active", days: await daysAfter(20, PLANS[bought].durationMonths), ...COUNTERS, month_started: 10, regenerations: 0 },
          label
        );
      }
    }
  }
});

test("an ended subscription or a free account starts on what was bought, counters at zero", { skip: noPostgres }, async () => {
  for (const [plan, days] of [["individual_annual", -3], ["promo_quad", 0], ["freemium", null]] as const) {
    for (const way of ["code", "payment"] as const) {
      const who = await student(plan, days);
      if (way === "code") await redeem(who, await code("individual_monthly"));
      else await pay(who, `p${n}`, "individual_monthly");
      const zero = Object.fromEntries(Object.keys(COUNTERS).map((key) => [key, 0]));
      assert.deepEqual(await account(who), { plan: "individual_monthly", status: "active", days: await daysAfter(0, 1), ...zero, month_started: 0, regenerations: 0 }, `${plan} (${way})`);
    }
  }
});

test("the same payment counts once, and gives nothing back a second time", { skip: noPostgres }, async () => {
  const who = await student("individual_quad", 20);
  assert.equal((await pay(who, "checkout-1", "individual_annual")).applied, true);
  const once = await account(who);
  await db.run("owner", `update profiles set module_exam_regenerations_used = 2 where id = '${who}'`);
  assert.equal((await pay(who, "checkout-1", "individual_annual")).applied, false);
  assert.deepEqual(await account(who), { ...once, regenerations: 2 });
});

test("a code serves once, and its own plan stays written on it", { skip: noPostgres }, async () => {
  const [who, other] = [await student("group_annual", 60), await student("freemium", null)];
  const text = await code("individual_monthly");
  assert.equal((await redeem(who, text)).ok, true);
  assert.equal((await redeem(who, text)).reason, "already_yours");
  assert.equal((await redeem(other, text)).reason, "used");
  const [kept] = await db.rows<Record<string, unknown>>("service_role", `select plan, status, redeemed_by, redeemed_email from activation_codes where code = ${quote(text)}`);
  assert.deepEqual(kept, { plan: "individual_monthly", status: "redeemed", redeemed_by: who, redeemed_email: "a@b.dz" });
  assert.equal((await account(who)).plan, "group_annual");
});

test("group packs: refused until their migration has run, which refuses to run alone", { skip: noPostgres }, async () => {
  await assert.rejects(code("group_monthly"), (error: unknown) => error instanceof SqlError && error.code === "23514");
  for (const file of ["20270106_renewal_keeps_everything.sql", "20270107_group_codes.sql", "20270107_group_codes.sql"]) await db.run("owner", sql(file));
  await assert.rejects(code("freemium"), (error: unknown) => error instanceof SqlError && error.code === "23514");
  await db.run("owner", "alter function subscription_better_plan(text, text) rename to set_aside");
  await assert.rejects(db.run("owner", sql("20270107_group_codes.sql")), /20270106_renewal_keeps_everything/);
  await db.run("owner", "alter function set_aside(text, text) rename to subscription_better_plan");
});

test("a pack: each friend activates one ticket at once, nobody uses two of the same pack", { skip: noPostgres }, async () => {
  for (const [plan, size] of [["group_quad", 5], ["promo_annual", 10]] as const) {
    const tickets = Array.from({ length: size * 2 }, newCode);
    const months = PLANS[plan].durationMonths;
    const [batch] = await db.rows<{ id: string }>(
      "service_role",
      `select activation_create_batch('packs', 'librairie', 'test', ${quote(JSON.stringify(tickets.map((text, i) => ({ code: text, plan, seq: i + 1, duration_months: months }))))}::jsonb) as id`
    );
    assert.ok(batch.id);
    const friends = [];
    for (let i = 0; i < size; i++) friends.push(await student("freemium", null));
    for (const [i, friend] of friends.entries()) {
      assert.equal((await redeem(friend, tickets[i])).ok, true, `${plan} n° ${i + 1}`);
      const now = await account(friend);
      assert.deepEqual([now.plan, now.status, now.days], [plan, "active", await daysAfter(0, months)]);
    }
    // A second ticket of the same pack on one account: refused, and still good for somebody else.
    const greedy = await student("freemium", null);
    assert.equal((await redeem(greedy, tickets[size])).ok, true);
    const before = await account(greedy);
    const refused = await redeem(greedy, tickets[size + 1]);
    assert.deepEqual([refused.ok, refused.reason], [false, "pack"]);
    assert.deepEqual(await account(greedy), before);
    assert.equal((await redeem(await student("freemium", null), tickets[size + 1])).ok, true);
    // Another pack, later: it adds its months.
    assert.equal((await redeem(friends[0], tickets[2 * size - 1])).ok, true);
  }
});

test("a seat in a group already paid takes the group's end date", { skip: noPostgres }, async () => {
  const who = await student("freemium", null);
  await pay(who, "seat:1", "group_annual", "now() + interval '45 days'");
  const now = await account(who);
  assert.deepEqual([now.plan, now.days], ["group_annual", 45]);
});

test("a counter that cannot be reset never stops a payment", { skip: noPostgres }, async () => {
  await db.run("owner", `insert into subscriptions (user_id, plan, status, period_start) values ('not-a-uuid', 'freemium', 'active', now())`);
  assert.equal((await pay("not-a-uuid", "p-odd", "individual_monthly")).applied, true);
});

test("a shared mobile address lets honest students in, a guesser is still stopped", { skip: noPostgres }, async () => {
  const shared = "41.100.0.7";
  await db.run("owner", `insert into activation_code_attempts (user_id, ip, code_tried, outcome) select 'student-' || (i % 60), ${quote(shared)}, 'MED-2222-2222-2222', 'invalid' from generate_series(1, 290) i`);
  assert.equal((await redeem(await student("freemium", null), await code("individual_monthly"), shared)).ok, true);

  const guesser = await student("freemium", null);
  for (let i = 0; i < 8; i++) assert.equal((await redeem(guesser, "MED-2222-2222-2222", "10.9.9.9")).attempts_left, 7 - i);
  const locked = await redeem(guesser, await code("individual_monthly"), "10.9.9.9");
  assert.deepEqual([locked.ok, locked.reason, locked.scope], [false, "locked", undefined]);

  await db.run("owner", `insert into activation_code_attempts (user_id, ip, code_tried, outcome) select 'robot-' || i, ${quote(shared)}, 'MED-2222-2222-2222', 'invalid' from generate_series(1, 10) i`);
  const network = await redeem(await student("freemium", null), await code("individual_monthly"), shared);
  assert.deepEqual([network.ok, network.reason, network.scope], [false, "locked", "network"]);
});

test("no browser can call them", { skip: noPostgres }, async () => {
  const closed = (error: unknown) => error instanceof SqlError && error.code === "42501";
  for (const sender of ["anon", { student: "11111111-1111-4111-8111-111111111111" }] as const) {
    for (const call of [
      "activation_redeem_code('MED-2222-2222-2222', 'x')",
      "subscription_apply_grant('x', 'k', 'individual_annual', 8)",
      "subscription_renew_regenerations('x')",
      "subscription_better_plan('a', 'b')",
    ])
      await assert.rejects(db.run(sender, `select ${call}`), closed, call);
  }
});
