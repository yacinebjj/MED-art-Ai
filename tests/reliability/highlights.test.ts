import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { NextRequest } from "next/server";
import { routes, tables } from "../explication/cloud";
import { session } from "../explication/session";
import { refusedTables } from "../slides/fake-cloud";
import { GET as mine } from "@/app/api/highlights/mine/route";
import { DELETE, GET, PUT } from "@/app/api/user-sync/route";
import { setPresentAccount } from "@/lib/account-memory";
import { MAX_HIGHLIGHTS_PER_SURFACE, type HighlightColorId, type ReadingHighlight } from "@/lib/reading/highlight";
import { highlightChanges } from "@/lib/reading/highlight-changes";
import { highlightPlace } from "@/lib/reading/highlight-place";
import { myHighlights } from "@/lib/reading/my-highlights";
import { askForPassage, passageAskedIn, passageShown } from "@/lib/reading/passage-asked";
import type { MyHighlights } from "@/types/my-highlights";

/** The highlights of a student, from the phone to the account and back, over a network that fails: the real browser code, the real routes. */

const AMINE = "00000000-0000-4000-8000-00000000000a";
const SARA = "00000000-0000-4000-8000-00000000000b";
const START = Date.parse("2027-01-10T08:00:00.000Z");
const LESSON = "course-7:explication";

const store = new Map<string, string>();
const memory = {
  get length() {
    return store.size;
  },
  key: (index: number) => [...store.keys()][index] ?? null,
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
};
Object.assign(globalThis, { localStorage: memory, window: Object.assign(new EventTarget(), { localStorage: memory }), document: new EventTarget() });

const net = { online: true, loseReply: false, sent: [] as string[] };
const site = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (!String(input).startsWith("/")) return site(input, init);
  if (!net.online) throw new TypeError("Failed to fetch");
  if (init?.method) net.sent.push(init.method);
  const answer = await site(input, init);
  if (net.loseReply) throw new TypeError("network error");
  return answer;
};
routes["/api/user-sync"] = (request) => ({ GET, PUT, DELETE })[request.method as "GET" | "PUT" | "DELETE"](new NextRequest(request));
routes["/api/highlights/mine"] = () => mine();

interface Row {
  user_id: string;
  namespace: string;
  doc_key: string;
  data: ReadingHighlight | null;
  deleted: boolean;
  updated_at: string;
}
const rows = () => (tables.get("user_sync_documents") ?? []) as unknown as Row[];
const onAccount = (surface = LESSON) => rows().filter((row) => row.namespace === `hl:${surface}` && !row.deleted).map((row) => row.doc_key);
const signIn = (account: string | null) => {
  session.userId = account;
  setPresentAccount(account);
};
const passage = (id: string, at = 0, color: HighlightColorId = "yellow"): ReadingHighlight => ({ id, color, text: `passage ${id}`, start: at * 20, end: at * 20 + 10, prefix: "avant ", suffix: " après", createdAt: START + at });
const save = (account: string, surface: string, highlight: ReadingHighlight, rest: Partial<Row> = {}) =>
  tables.set("user_sync_documents", [...rows(), { user_id: account, namespace: `hl:${surface}`, doc_key: highlight.id, data: highlight, deleted: false, updated_at: new Date(highlight.createdAt).toISOString(), ...rest }] as never);

let visits = 0;
/** The site opened again, on this phone or (with nothing kept) on another: what was in the page's memory is gone. */
async function visit(): Promise<typeof import("@/lib/reading/highlight-store")> {
  return import(new URL(`../../lib/reading/highlight-store.ts?visit=${++visits}`, import.meta.url).href);
}
/** The lesson opened, once the account has answered. */
async function open(account: string, surface = LESSON) {
  const page = await visit();
  await new Promise<void>((resolve) => {
    page.subscribeHighlights(account, surface, resolve);
    page.ensureHighlightsLoaded(account, surface);
    if (!net.online) setTimeout(resolve, 20);
  });
  return page;
}
const ids = (page: Awaited<ReturnType<typeof open>>, account = AMINE, surface = LESSON) => page.getHighlights(account, surface).map((highlight) => highlight.id);

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: START });
  store.clear();
  tables.clear();
  refusedTables.clear();
  Object.assign(net, { online: true, loseReply: false, sent: [] });
  signIn(AMINE);
});
afterEach(() => mock.timers.reset());

test("a highlight reaches the account at once, and its removal too", async () => {
  const page = await open(AMINE);
  assert.equal(page.addHighlight(AMINE, LESSON, passage("a")), true);
  await highlightChanges.send();
  assert.deepEqual(onAccount(), ["a"]);
  page.removeHighlights(AMINE, LESSON, ["a"]);
  await highlightChanges.send();
  assert.deepEqual([onAccount(), rows().length, highlightChanges.waiting().length], [[], 1, 0]);
});

test("one removed without network does not come back, neither before nor after the account is told", async () => {
  save(AMINE, LESSON, passage("a"));
  save(AMINE, LESSON, passage("b", 1));
  const page = await open(AMINE);
  assert.deepEqual(ids(page), ["a", "b"]);
  net.online = false;
  page.removeHighlights(AMINE, LESSON, ["a"]);
  await highlightChanges.send();
  assert.deepEqual(onAccount(), ["a", "b"]);

  // The lesson is opened again before anything could leave, then once it has.
  net.online = true;
  assert.deepEqual(ids(await open(AMINE)), ["b"]);
  await highlightChanges.send();
  assert.deepEqual(onAccount(), ["b"]);
  assert.deepEqual(ids(await open(AMINE)), ["b"]);
  // And on a phone that has nothing of this lesson.
  store.clear();
  assert.deepEqual(ids(await open(AMINE)), ["b"]);
});

test("one made without network reaches the account without its lesson being opened again", async () => {
  net.online = false;
  const page = await open(AMINE);
  page.addHighlight(AMINE, LESSON, passage("a"));
  await highlightChanges.send();
  assert.deepEqual(onAccount(), []);
  net.online = true;
  await highlightChanges.send();
  assert.deepEqual(onAccount(), ["a"]);
});

test("made then removed without network: only the last word is sent, even when an answer was lost", async () => {
  const page = await open(AMINE);
  net.loseReply = true;
  page.addHighlight(AMINE, LESSON, passage("a"));
  await highlightChanges.send();
  assert.deepEqual(onAccount(), ["a"]);
  net.loseReply = false;
  net.online = false;
  page.removeHighlights(AMINE, LESSON, ["a"]);
  page.addHighlight(AMINE, LESSON, passage("b"));
  page.removeHighlights(AMINE, LESSON, ["b"]);
  net.online = true;
  net.sent.length = 0;
  await highlightChanges.send();
  assert.deepEqual([onAccount(), net.sent], [[], ["DELETE", "DELETE"]]);
});

test("taken off then put back: it is there again", async () => {
  save(AMINE, LESSON, passage("a"));
  const page = await open(AMINE);
  page.removeHighlights(AMINE, LESSON, ["a"]);
  page.addHighlight(AMINE, LESSON, passage("a"));
  await highlightChanges.send();
  assert.deepEqual(onAccount(), ["a"]);
  assert.deepEqual(ids(await open(AMINE)), ["a"]);
});

test("what one student did never reaches the account of another", async () => {
  const page = await open(AMINE);
  net.online = false;
  page.addHighlight(AMINE, LESSON, passage("a"));
  net.online = true;
  // This tab still believes it is Amine's; Sara has signed in next door.
  session.userId = SARA;
  await highlightChanges.send();
  assert.deepEqual([rows().length, highlightChanges.waiting().length], [0, 1]);
  session.userId = AMINE;
  await highlightChanges.send();
  assert.deepEqual(rows().map((row) => row.user_id), [AMINE]);
});

test("hundreds in one lesson are all kept, whatever was removed since", async () => {
  tables.set("user_sync_documents", [
    ...Array.from({ length: 1400 }, (_, i) => ({ user_id: AMINE, namespace: `hl:${LESSON}`, doc_key: `gone-${i}`, data: null, deleted: true, updated_at: new Date(START + 10_000 + i).toISOString() })),
    ...Array.from({ length: 640 }, (_, i) => ({ user_id: AMINE, namespace: `hl:${LESSON}`, doc_key: `h${i}`, data: passage(`h${i}`, i), deleted: false, updated_at: new Date(START + i).toISOString() })),
  ] as never);
  // Still on this phone, removed from another one long ago.
  store.set(`medart:hl:${AMINE}:${LESSON}`, JSON.stringify([passage("gone-0")]));
  const page = await open(AMINE);
  assert.equal(ids(page).length, 640);
  assert.equal(ids(page)[0], "h0");
});

test("at the most a lesson holds, a new one is refused and none disappears", async () => {
  tables.set("user_sync_documents", Array.from({ length: MAX_HIGHLIGHTS_PER_SURFACE }, (_, i) => ({ user_id: AMINE, namespace: `hl:${LESSON}`, doc_key: `h${i}`, data: passage(`h${i}`, i), deleted: false, updated_at: new Date(START + i).toISOString() })) as never);
  const page = await open(AMINE);
  assert.equal(page.addHighlight(AMINE, LESSON, passage("new", 5000)), false);
  assert.equal(ids(page).length, MAX_HIGHLIGHTS_PER_SURFACE);
  // Another colour for one of them is no new highlight.
  assert.equal(page.addHighlight(AMINE, LESSON, passage("h3-green", 3, "green"), ["h3"]), true);
  assert.equal(ids(page).includes("h0"), true);
  await highlightChanges.send();
  assert.equal(onAccount().length, MAX_HIGHLIGHTS_PER_SURFACE);
});

test("« Mes surlignages » gathers every passage of the student, with the names of its lessons", async () => {
  tables.set("studio_courses", [
    { id: 7, user_id: AMINE, title: "Infarctus du myocarde", curriculum_module_id: 41 },
    { id: 9, user_id: SARA, title: "Le cours de Sara", curriculum_module_id: 41 },
  ]);
  tables.set("curriculum_modules", [
    { id: 41, title: "Cardiologie" },
    { id: 42, title: "Pneumologie" },
  ]);
  tables.set("course_highlights", [
    { id: 5, user_id: AMINE, course_slug: "studio-course-7", selected_text: "un ancien passage", color: "#fef08a", created_at: "2026-11-01T10:00:00.000Z" },
    { id: 6, user_id: SARA, course_slug: "studio-course-7", selected_text: "à Sara", color: "red", created_at: "2026-11-02T10:00:00.000Z" },
  ]);
  save(AMINE, LESSON, passage("a", 1));
  save(AMINE, "chat:studio-course-7", passage("b", 2, "blue"));
  save(AMINE, "module-42:synthesis:abc", passage("c", 3));
  save(AMINE, "course-8:resume", passage("deleted-course", 4));
  save(AMINE, "course-9:resume", passage("not-his-course", 5));
  save(AMINE, "demo:explication", passage("demo", 6));
  save(AMINE, LESSON, passage("removed", 7), { deleted: true, data: null });
  save(SARA, LESSON, passage("sara", 8));
  save(AMINE, "reading-pos", passage("position", 9), { namespace: "reading-pos" });

  const { success, ...book } = (await (await mine()).json()) as MyHighlights & { success: boolean };
  assert.equal(success, true);
  assert.deepEqual(book.highlights.map(({ id, surface, color }) => [id, surface, color]), [
    ["c", "module-42:synthesis:abc", "yellow"],
    ["b", "chat:studio-course-7", "blue"],
    ["a", LESSON, "yellow"],
    ["older-5", "slug:studio-course-7", "yellow"],
  ]);
  assert.deepEqual([book.complete, book.courses], [true, [{ id: 7, title: "Infarctus du myocarde", moduleId: 41 }]]);
  assert.deepEqual(book.modules.sort((a, b) => a.id - b.id), [{ id: 41, title: "Cardiologie" }, { id: 42, title: "Pneumologie" }]);

  signIn(null);
  assert.equal((await mine()).status, 401);
});

test("the page counts what was done without network, and says when it cannot answer", async () => {
  tables.set("studio_courses", [{ id: 7, user_id: AMINE, title: "Infarctus du myocarde", curriculum_module_id: 41 }]);
  save(AMINE, LESSON, passage("a", 1));
  save(AMINE, LESSON, passage("b", 2));
  net.online = false;
  const page = await open(AMINE);
  page.removeHighlights(AMINE, LESSON, ["a"]);
  assert.equal(await myHighlights.refresh(AMINE), false);
  assert.equal(myHighlights.read(AMINE), null);
  net.online = true;
  assert.equal(await myHighlights.refresh(AMINE), true);
  assert.deepEqual(myHighlights.read(AMINE)?.highlights.map(({ id }) => id), ["b"]);
  refusedTables.set("studio_courses", "57014");
  assert.equal((await mine()).status, 500);
  setPresentAccount(null);
  assert.equal(myHighlights.read(AMINE), null);
});

test("without the older table, or before either exists, the page still opens", async () => {
  refusedTables.set("course_highlights", "42P01");
  refusedTables.set("user_sync_documents", "PGRST205");
  const answer = await mine();
  assert.deepEqual([answer.status, ((await answer.json()) as MyHighlights).highlights], [200, []]);
});

test("more than one answer can hold is said, never cut in silence", async () => {
  tables.set("studio_courses", [{ id: 7, user_id: AMINE, title: "Long", curriculum_module_id: null }]);
  const text = "é".repeat(3900);
  tables.set("user_sync_documents", Array.from({ length: 900 }, (_, i) => ({ user_id: AMINE, namespace: `hl:${LESSON}`, doc_key: `h${i}`, data: { ...passage(`h${i}`, i), text }, deleted: false, updated_at: new Date(START + i).toISOString() })) as never);
  const body = await (await mine()).text();
  const book = JSON.parse(body) as MyHighlights;
  assert.equal(book.complete, false);
  assert.ok(Buffer.byteLength(body) < 4_000_000);
  assert.equal(book.highlights[0].id, "h899");
});

test("where a passage was made, from the name of its surface", () => {
  assert.deepEqual(highlightPlace("course-12:lab-matrix"), { kind: "course", courseId: 12, part: "lab-matrix" });
  assert.deepEqual(highlightPlace("slug:studio-course-12"), { kind: "course", courseId: 12, part: null });
  assert.deepEqual(highlightPlace("chat:module-4"), { kind: "chat", moduleId: 4 });
  assert.deepEqual(highlightPlace("module-4:exam:18"), { kind: "exam", moduleId: 4 });
  for (const other of ["demo:explication", "slug:gastrite:resume", "course-x:resume", ""]) assert.equal(highlightPlace(other), null);
});

test("a lesson opens on the passage asked for, once, and not long after", () => {
  const { text, start, prefix, suffix } = passage("a", 3);
  askForPassage(LESSON, { text, start, prefix, suffix });
  assert.equal(passageAskedIn("course-7:resume"), null);
  assert.equal(passageAskedIn(LESSON)?.text, "passage a");
  passageShown(LESSON);
  assert.equal(passageAskedIn(LESSON), null);
  askForPassage(LESSON, { text, start, prefix, suffix });
  mock.timers.setTime(START + 10 * 60_000);
  assert.equal(passageAskedIn(LESSON), null);
});
