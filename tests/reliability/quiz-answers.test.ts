import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { NextRequest } from "next/server";
import { routes, tables } from "../explication/cloud";
import { session } from "../explication/session";
import { refusedTables } from "../slides/fake-cloud";
import { POST as attempt } from "@/app/api/srs/attempt/route";
import { setPresentAccount } from "@/lib/account-memory";
import { questionsAnsweredHere, quizAnswers, recordQuizAnswer } from "@/lib/quiz-answers";

/** An answer to a question, from the student's phone to the database, over a network that fails: the real browser code, the real route. */

const AMINE = "00000000-0000-4000-8000-00000000000a";
const SARA = "00000000-0000-4000-8000-00000000000b";
const MINUTE = 60_000;
const DAY = 86_400_000;
const START = Date.parse("2027-01-10T08:00:00.000Z");

const store = new Map<string, string>();
const memory = {
  full: false,
  get length() {
    return store.size;
  },
  key: (index: number) => [...store.keys()][index] ?? null,
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (memory.full) throw new Error("QuotaExceededError");
    store.set(key, value);
  },
  removeItem: (key: string) => void store.delete(key),
};
Object.assign(globalThis, { localStorage: memory, window: Object.assign(new EventTarget(), { localStorage: memory }), document: new EventTarget() });

/** The network between the phone and the site. */
const net = { online: true, loseReply: false, requests: 0 };
const site = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (!String(input).startsWith("/")) return site(input, init);
  if (!net.online) throw new TypeError("Failed to fetch");
  net.requests += 1;
  const answer = await site(input, init);
  if (net.loseReply) throw new TypeError("network error");
  return answer;
};
routes["/api/srs/attempt"] = (request) => attempt(new NextRequest(request));

interface Row {
  user_id: string;
  course_slug: string;
  qcm_id: string;
  is_correct: boolean;
  leitner_box: number;
  next_review_at: string;
  attempted_at: string;
}
const rows = () => (tables.get("qcm_attempts") ?? []) as unknown as Row[];
const signIn = (account: string | null) => {
  session.userId = account;
  setPresentAccount(account);
};
const answer = (qcmId: string, isCorrect: boolean, courseSlug = "studio-course-7") => recordQuizAnswer({ courseSlug, qcmId, isCorrect });

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: START });
  store.clear();
  tables.clear();
  refusedTables.clear();
  Object.assign(net, { online: true, loseReply: false, requests: 0 });
  memory.full = false;
  signIn(AMINE);
});
afterEach(() => mock.timers.reset());

test("with a network, an answer leaves at once and nothing stays on the phone", async () => {
  assert.equal(await answer("qcm-1", true), "taken");
  const [row] = rows();
  assert.deepEqual([row.user_id, row.course_slug, row.qcm_id, row.is_correct, row.leitner_box], [AMINE, "studio-course-7", "qcm-1", true, 2]);
  assert.equal(row.next_review_at, new Date(START + 3 * DAY).toISOString());
  assert.equal(quizAnswers.waiting().length, 0);
  assert.equal(store.size, 0);
});

test("without network it is kept, leaves by itself later, and counts from the moment it was given", async () => {
  net.online = false;
  assert.equal(await answer("qcm-1", false), "waiting");
  assert.equal(await answer("qroc-2", true), "waiting");
  assert.deepEqual([...questionsAnsweredHere()], ["studio-course-7|qcm-1", "studio-course-7|qroc-2"]);
  assert.equal(rows().length, 0);

  mock.timers.setTime(START + 2 * DAY);
  net.online = true;
  await quizAnswers.send();
  assert.deepEqual(rows().map((row) => [row.qcm_id, row.is_correct, row.attempted_at, row.next_review_at]), [
    ["qcm-1", false, new Date(START).toISOString(), new Date(START + DAY).toISOString()],
    ["qroc-2", true, new Date(START).toISOString(), new Date(START + 3 * DAY).toISOString()],
  ]);
  assert.equal(quizAnswers.waiting().length, 0);
});

test("an answer recorded whose reply was lost is sent again, and counted once", async () => {
  net.loseReply = true;
  assert.equal(await answer("qcm-1", true), "waiting");
  assert.equal(rows()[0].leitner_box, 2);
  net.loseReply = false;
  mock.timers.setTime(START + 10 * MINUTE);
  await quizAnswers.send();
  assert.equal(net.requests, 2);
  assert.equal(rows().length, 1);
  assert.deepEqual([rows()[0].leitner_box, rows()[0].attempted_at], [2, new Date(START).toISOString()]);
  assert.equal(quizAnswers.waiting().length, 0);
});

test("an older answer never replaces the one given since on another device", async () => {
  net.online = false;
  await answer("qcm-1", false);
  const since = { user_id: AMINE, course_slug: "studio-course-7", qcm_id: "qcm-1", is_correct: true, leitner_box: 4, next_review_at: new Date(START + 14 * DAY).toISOString(), attempted_at: new Date(START + 60 * MINUTE).toISOString() };
  tables.set("qcm_attempts", [{ ...since }]);
  mock.timers.setTime(START + DAY);
  net.online = true;
  await quizAnswers.send();
  assert.deepEqual(rows(), [since]);
  assert.equal(quizAnswers.waiting().length, 0);
});

test("what one account left waiting never counts for another", async () => {
  net.online = false;
  await answer("qcm-1", true);
  net.online = true;
  signIn(SARA);
  await quizAnswers.send();
  assert.equal(net.requests, 0);
  assert.equal(await answer("qcm-9", false), "taken");
  assert.deepEqual(rows().map((row) => [row.user_id, row.qcm_id]), [[SARA, "qcm-9"]]);

  // Another account signed in from another tab: this page does not know it yet, the server does.
  setPresentAccount(AMINE);
  await quizAnswers.send();
  assert.equal(quizAnswers.waiting().length, 1);
  assert.equal(rows().length, 1);

  session.userId = AMINE;
  await quizAnswers.send();
  assert.deepEqual(rows().map((row) => [row.user_id, row.qcm_id]), [[SARA, "qcm-9"], [AMINE, "qcm-1"]]);
});

test("a server in difficulty is left alone after three refusals, then everything leaves in order", async () => {
  net.online = false;
  for (let n = 1; n <= 5; n++) await answer(`qcm-${n}`, true);
  net.online = true;
  refusedTables.set("qcm_attempts", "57014");
  await quizAnswers.send();
  assert.equal(net.requests, 3);
  assert.equal(quizAnswers.waiting().length, 5);
  refusedTables.clear();
  await quizAnswers.send();
  assert.deepEqual(rows().map((row) => row.qcm_id), ["qcm-1", "qcm-2", "qcm-3", "qcm-4", "qcm-5"]);
  assert.equal(quizAnswers.waiting().length, 0);
});

test("an answer the server will never take is not sent for ever", async () => {
  assert.equal(await answer("qcm-1", true, " "), "refused");
  assert.equal(quizAnswers.waiting().length, 0);
});

test("a phone with no memory left sends the answer all the same, and says so when it cannot", async () => {
  memory.full = true;
  assert.equal(await answer("qcm-1", true), "taken");
  net.online = false;
  assert.equal(await answer("qcm-2", true), "refused");
  assert.deepEqual(rows().map((row) => row.qcm_id), ["qcm-1"]);
});

test("a page opened before this version still records its answers as it did", async () => {
  const post = (isCorrect: boolean) => fetch("/api/srs/attempt", { method: "POST", body: JSON.stringify({ courseSlug: "gastrite", qcmId: 3, isCorrect }) });
  assert.equal((await post(true)).status, 200);
  assert.deepEqual(await (await post(true)).json(), { success: true, leitnerBox: 3, nextReviewAt: new Date(START + 7 * DAY).toISOString() });
  assert.equal((await post(false)).status, 200);
  assert.deepEqual(rows().map((row) => [row.qcm_id, row.leitner_box]), [["3", 1]]);
});
