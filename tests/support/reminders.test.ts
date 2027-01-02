import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { cloud, SUPABASE } from "./cloud";
import { noPostgres, quote, SqlError, startPostgres, type Database } from "./postgres";
import { world } from "./stand-ins";
import { POST as ring } from "@/app/api/clock/route";
import { GET as myRefunds, POST as giveRip } from "@/app/api/billing/refunds/route";
import { BARIDIMOB_RIP } from "@/lib/baridimob";
import { listRefundRequests } from "@/lib/billing-pools";
import { isQuietHour } from "@/lib/hourly-jobs";
import { ccpKeyIsRight, readRefundDetails } from "@/lib/refund-details";
import { askForRefundDetails } from "@/lib/refund-details-server";
import { daysLeft, endDateLabel, endMomentLabel, reminderDue } from "@/lib/subscription-ending";
import { sendSubscriptionReminders } from "@/lib/subscription-reminders";

/** What the hourly jobs send: the end of a subscription, a refund waiting for an account number. Real functions, real database. */
const sql = (name: string) => readFileSync(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8");
const REMINDERS = sql("20270108_subscription_reminders.sql");
const REFUNDS = sql("20270109_refund_details.sql");

let db: Database;
let n = 0;
const appUrl = "https://app.test";
const soon = () => Date.now() + 20_000;

/** The e-mails that left, and the answer of the e-mail service. */
const mails: { to: string; subject: string; text: string; key: string }[] = [];
let mailAnswer = 200;
process.env.RESEND_API_KEY = "re_test";
const inner = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("https://api.resend.com/")) {
    const body = JSON.parse(String(init?.body)) as { to: string[]; subject: string; text: string };
    if (mailAnswer !== 200) return new Response(JSON.stringify({ message: "refused" }), { status: mailAnswer });
    mails.push({ to: body.to[0], subject: body.subject, text: body.text, key: new Headers(init?.headers).get("idempotency-key") ?? "" });
    return new Response(JSON.stringify({ id: "sent" }), { status: 200 });
  }
  const [, id] = new RegExp(`^${SUPABASE}/auth/v1/admin/users/([0-9a-f-]+)$`).exec(url) ?? [];
  if (id) return new Response(JSON.stringify({ id, aud: "authenticated", email: `${id.slice(-4)}@student.test`, user_metadata: { full_name: "Amina Test" } }), { status: 200, headers: { "content-type": "application/json" } });
  return inner(input, init);
};

/** A student whose subscription ends in `hours` hours. */
async function student(hours: number | null, plan = "individual_monthly", status = "active"): Promise<string> {
  const id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  await db.run(
    "owner",
    `insert into auth.users (id) values ('${id}');
     insert into subscriptions (user_id, plan, status, period_end) values ('${id}', '${plan}', '${status}', ${hours === null ? "null" : `now() + interval '${hours} hours'`});`
  );
  return id;
}
async function refund(who: string, amount: number, status = "pending"): Promise<string> {
  const [row] = await db.rows<{ id: string }>("owner", `insert into billing_refund_requests (user_id, amount, reason, status) values ('${who}', ${amount}, 'pool_expired', '${status}') returning id`);
  return row.id;
}
const run = () => sendSubscriptionReminders({ appUrl, deadline: soon() });
const reminded = () => world.pushes.map((push) => push.userId).sort();

before(async () => {
  if (noPostgres) return;
  db = await startPostgres("reminders", { migrated: false });
  const money = sql("20261007_monetization.sql");
  const tables = Array.from(money.matchAll(/create table if not exists (?:billing_pools|billing_pool_members|billing_refund_requests) \([\s\S]*?\n\);/g), ([text]) => text);
  assert.equal(tables.length, 3);
  await db.run(
    "owner",
    `create table subscriptions (user_id text primary key, email text, plan text not null, status text not null, period_end timestamptz);
     ${tables.join("\n")}`
  );
  cloud.database = db;
  cloud.tables = /subscription|billing_/;
});
after(() => db?.stop());
beforeEach(async () => {
  world.pushes.length = 0;
  world.user = null;
  mails.length = 0;
  mailAnswer = 200;
  if (!noPostgres) await db.run("owner", "delete from billing_refund_requests; delete from subscriptions;");
});

test("before the migrations nothing is sent, and nothing is asked of the student", { skip: noPostgres }, async () => {
  const who = await student(60);
  await refund(who, 650);
  assert.equal(await run(), 0);
  assert.equal(await askForRefundDetails({ appUrl, deadline: soon() }), 0);
  world.user = { id: who };
  assert.deepEqual(await (await myRefunds()).json(), { success: true, open: false, refunds: [] });
  assert.equal((await listRefundRequests("pending"))[0].details, undefined);
  assert.equal(mails.length + world.pushes.length, 0);
  for (const file of [REMINDERS, REMINDERS, REFUNDS, REFUNDS]) await db.run("owner", file);
});

test("each student is told once, at the step that has come", { skip: noPostgres }, async () => {
  const week = await student(6.5 * 24);
  const three = await student(2.5 * 24, "group_quad");
  const last = await student(10, "promo_annual");
  await student(8 * 24);
  await student(-5);
  await student(50, "freemium");
  await student(50, "individual_quad", "cancelled");
  await student(null, "individual_monthly");
  assert.equal(await run(), 3);
  assert.deepEqual(reminded(), [week, three, last]);
  assert.equal(mails.length, 3);
  const [{ period_end: end }] = await db.rows<{ period_end: string }>("owner", `select period_end from subscriptions where user_id = '${last}'`);
  const toLast = mails.find((mail) => mail.to.startsWith(last.slice(-4)))!;
  assert.match(toLast.subject, /moins de 24 heures/);
  assert.ok(toLast.text.includes(endMomentLabel(end, "fr")) && toLast.text.includes(`${appUrl}/dashboard/billing`));
  assert.match(mails.find((mail) => mail.to.startsWith(week.slice(-4)))!.subject, /dans 7 jours/);
  assert.match(mails.find((mail) => mail.to.startsWith(three.slice(-4)))!.subject, /dans 3 jours/);
  assert.match(world.pushes.find((push) => push.userId === three)!.title, /3 jours/);

  assert.equal(await run(), 0);
  assert.equal(mails.length, 3);

  // The days pass: this student had the first reminder when 7 days were left.
  const later = await student(60);
  await db.run("owner", `insert into subscription_reminders (user_id, period_end, days_before) select user_id, period_end, 7 from subscriptions where user_id = '${later}'`);
  assert.equal(await run(), 1);
  assert.deepEqual(await db.rows("owner", `select days_before from subscription_reminders where user_id = '${later}' order by days_before`), [{ days_before: 3 }, { days_before: 7 }]);

  // Renewed: nothing more for the old date, three new reminders for the new one.
  await db.run("owner", `update subscriptions set period_end = period_end + interval '30 days' where user_id = '${later}'`);
  assert.equal(await run(), 0);
  await db.run("owner", `update subscriptions set period_end = now() + interval '20 hours' where user_id = '${later}'`);
  assert.equal(await run(), 1);

  // The account goes, its reminders go with it.
  await db.run("owner", `delete from subscriptions where user_id = '${later}'`);
  assert.deepEqual(await db.rows("owner", `select * from subscription_reminders where user_id = '${later}'`), []);
});

test("two servers at once never write twice to the same student", { skip: noPostgres }, async () => {
  const all = [];
  for (let i = 0; i < 45; i++) all.push(await student(30 + i));
  await Promise.all([run(), run(), run()]);
  assert.deepEqual(reminded(), all);
  assert.equal(new Set(mails.map((mail) => mail.key)).size, 45);
  assert.equal(mails.length, 45);
});

test("an e-mail refused for now leaves later, without a second notification", { skip: noPostgres }, async () => {
  const [one, two] = [await student(40), await student(41)];
  mailAnswer = 429;
  assert.equal(await run(), 2);
  assert.deepEqual([mails.length, reminded()], [0, [one, two]]);
  assert.equal(await run(), 0);
  mailAnswer = 200;
  assert.equal(await run(), 0);
  assert.equal(mails.length, 2);
  assert.equal(world.pushes.length, 2);
  assert.equal(await run(), 0);
  assert.equal(mails.length, 2);

  // An address refused for good is not tried again.
  await student(42);
  mailAnswer = 422;
  assert.equal(await run(), 1);
  mailAnswer = 200;
  await run();
  assert.equal(mails.length, 2);
});

test("the bell, the notification and the database agree on the step", { skip: noPostgres }, async () => {
  for (const hours of [-1, 1, 23, 25, 47, 71, 73, 100, 167, 169, 400]) {
    const who = await student(hours);
    const [{ period_end: end }] = await db.rows<{ period_end: string }>("owner", `select period_end from subscriptions where user_id = '${who}'`);
    await run();
    const [kept] = await db.rows<{ days_before: number }>("owner", `select days_before from subscription_reminders where user_id = '${who}'`);
    assert.equal(reminderDue(end, new Date()), kept?.days_before ?? null, `${hours} h`);
  }
  const now = new Date("2027-01-01T12:00:00Z");
  assert.equal(daysLeft("2027-01-04T11:00:00Z", now), 3);
  assert.equal(daysLeft("2026-12-31T00:00:00Z", now), 0);
  assert.equal(daysLeft("n'importe quoi", now), 0);
  // Algiers is one hour ahead: the end of the 3rd there is still the 3rd in the sentence.
  assert.equal(endDateLabel("2027-01-03T23:30:00Z", "fr"), "4 janvier 2027");
  assert.equal(endDateLabel("2027-01-03T22:30:00Z", "en"), "3 January 2027");
  assert.match(endMomentLabel("2027-01-03T17:05:00Z", "fr"), /^3 janvier à 18:05$/);
});

test("a RIP: twenty digits however they are typed, and a wrong digit is seen", () => {
  assert.equal(ccpKeyIsRight(BARIDIMOB_RIP), true);
  for (let i = 8; i < 20; i++) {
    const wrong = BARIDIMOB_RIP.slice(0, i) + String((Number(BARIDIMOB_RIP[i]) + 1) % 10) + BARIDIMOB_RIP.slice(i + 1);
    assert.equal(ccpKeyIsRight(wrong), false, `digit ${i + 1}`);
  }
  assert.equal(ccpKeyIsRight("00200012345678901234"), null);
  const typed = BARIDIMOB_RIP.replace(/(\d{5})/g, "$1 ").trim();
  assert.deepEqual(readRefundDetails(typed, "  Amina   Test "), { details: { rip: BARIDIMOB_RIP, holder: "Amina Test" } });
  assert.deepEqual(readRefundDetails(BARIDIMOB_RIP.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d))), "أمينة"), { details: { rip: BARIDIMOB_RIP, holder: "أمينة" } });
  const problem = (rip: unknown, holder: unknown) => (readRefundDetails(rip, holder) as { problem?: string }).problem ?? "";
  assert.match(problem("", "Amina"), /20 chiffres/);
  assert.match(problem(BARIDIMOB_RIP.slice(0, 18), "Amina"), /2 de moins/);
  assert.match(problem(`${BARIDIMOB_RIP}1`, "Amina"), /1 de trop/);
  assert.match(problem("0079999900400630322O", "Amina"), /que des chiffres/);
  assert.match(problem(BARIDIMOB_RIP, " . "), /titulaire/);
  assert.match(problem(12, null), /20 chiffres/);
});

test("the student gives their RIP: kept for their waiting refunds only, and the desk reads it", { skip: noPostgres }, async () => {
  const [mine, other] = [await student(300), await student(300)];
  const [first, second] = [await refund(mine, 650), await refund(mine, 500)];
  const sent = await refund(mine, 400, "refunded");
  const theirs = await refund(other, 650);
  const post = (body: unknown) => giveRip(new NextRequest("https://app.test/api/billing/refunds", { method: "POST", body: JSON.stringify(body) }));
  assert.equal((await post({ rip: BARIDIMOB_RIP, holder: "Amina Test" })).status, 401);
  assert.equal((await myRefunds()).status, 401);

  world.user = { id: mine };
  const before = (await (await myRefunds()).json()) as { open: boolean; refunds: { id: string; amount: number; details: unknown }[] };
  assert.deepEqual([before.open, before.refunds.map((r) => [r.id, r.amount, r.details])], [true, [[first, 650, null], [second, 500, null]]]);
  assert.equal((await post({ rip: "123", holder: "Amina Test" })).status, 400);
  assert.equal((await post(null)).status, 400);
  const answer = await post({ rip: "00799 99900 40063 03227", holder: "Amina Test" });
  assert.deepEqual([answer.status, await answer.json()], [200, { success: true, details: { rip: BARIDIMOB_RIP, holder: "Amina Test" } }]);

  const desk = await listRefundRequests("all");
  const details = (id: string) => desk.find((request) => request.id === id)!.details;
  for (const id of [first, second]) assert.deepEqual([details(id)?.rip, details(id)?.holder], [BARIDIMOB_RIP, "Amina Test"]);
  assert.deepEqual([details(sent), details(theirs)], [null, null]);

  // Nothing waiting any more: said as such.
  await db.run("owner", `update billing_refund_requests set status = 'refunded' where user_id = '${mine}'`);
  assert.equal((await post({ rip: BARIDIMOB_RIP, holder: "Amina Test" })).status, 409);
  await assert.rejects(db.run("owner", `update billing_refund_requests set payout_rip = '123', payout_holder = 'Amina' where id = '${theirs}'`), (error: unknown) => error instanceof SqlError && error.code === "23514");
  for (const sender of ["anon", { student: mine }] as const) {
    for (const what of ["billing_refund_requests", "subscription_reminders", "subscription_reminders_take(5)"]) {
      await assert.rejects(db.rows(sender, `select * from ${what}`), (error: unknown) => error instanceof SqlError && error.code === "42501", what);
    }
  }
});

test("a refund without a RIP: one message per student, for the whole sum", { skip: noPostgres }, async () => {
  const [mine, other, done] = [await student(300), await student(300), await student(300)];
  await refund(mine, 650);
  await refund(mine, 500);
  await refund(other, 650);
  await refund(done, 400, "refunded");
  const ask = () => askForRefundDetails({ appUrl, deadline: soon() });
  mailAnswer = 503;
  assert.equal(await ask(), 0);
  assert.equal(world.pushes.length, 0);
  mailAnswer = 200;
  assert.equal(await ask(), 2);
  assert.deepEqual(reminded(), [mine, other]);
  assert.match(mails.find((mail) => mail.to.startsWith(mine.slice(-4)))!.subject, /1[\s  ]?150/);
  assert.equal(await ask(), 0);
  assert.equal(mails.length, 2);
});

test("the clock: one student starts the hour for everybody, nobody is woken at night", { skip: noPostgres }, async () => {
  const at = (time: string) => isQuietHour(new Date(`2027-01-10T${time}:00Z`));
  assert.deepEqual([at("06:59"), at("07:00"), at("20:59"), at("21:00"), at("23:30"), at("02:00")], [true, false, false, true, true, true]);

  // What runs after the answer, as Vercel keeps it: waited for here, before the database goes.
  const afterwards: Promise<unknown>[] = [];
  Object.assign(globalThis, { [Symbol.for("@vercel/request-context")]: { get: () => ({ waitUntil: (work: Promise<unknown>) => afterwards.push(work) }) } });

  const request = () => new NextRequest("https://app.test/api/clock", { method: "POST" });
  assert.equal((await ring(request())).status, 401);
  world.user = { id: await student(300) };
  const first = await ring(request());
  assert.deepEqual([first.status, await first.json()], [202, { success: true, started: true }]);
  const again = await ring(request());
  assert.deepEqual([again.status, await again.json()], [200, { success: true, started: false }]);
  assert.equal(afterwards.length, 1);
  await afterwards[0];
});
