import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { CHAT_SYSTEM_PROMPT_BASE, COURSE_UNREAD_RULE } from "@/lib/chat-system-prompt";

/**
 * A course prepared for the Copilot's questions: guaranteed at its creation,
 * repaired at the first question, and an answer written without it says so.
 * The database and the embeddings service are played here; nothing leaves.
 */
process.env.SUPABASE_URL = "https://db.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
process.env.OPENROUTER_API_KEY = "key";
const { coursePieces, isWholeIndex, prepareCourse } = await import("@/lib/studio-course-index");
const { clearChunkCacheForTests, retrieveRelevantContext } = await import("@/lib/chat-context-retrieval");
const { buildSourceChunks } = await import("@/lib/search/source-chunking");

interface Row {
  course_id: number;
  chunk_index: number;
  content: string;
  embedding: number[];
  university_tag: string | null;
}
const world = { texts: new Map<number, string>(), rows: [] as Row[], asked: [] as string[], refuse: (_piece: string, _time: number): boolean => false, hold: 0, readsOfText: 0 };
/** One direction per subject, so that the passage about the question comes first. */
const vector = (text: string) => ["fièvre", "insuline", "fracture"].map((word) => (text.toLowerCase().includes(word) ? 1 : 0.01));

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const method = init?.method ?? "GET";
  if (url.pathname.endsWith("/embeddings")) {
    const piece = (JSON.parse(String(init?.body)) as { input: string }).input;
    world.asked.push(piece);
    const time = world.asked.filter((other) => other === piece).length;
    if (world.hold > 0) await new Promise((resolve) => setTimeout(resolve, world.hold));
    return world.refuse(piece, time) ? json({ error: { message: "busy" } }, 429) : json({ data: [{ embedding: vector(piece) }] });
  }
  assert.equal(url.origin, "https://db.test", `outside: ${url}`);
  const table = url.pathname.split("/").pop();
  const id = Number((url.searchParams.get("course_id") ?? url.searchParams.get("id") ?? "").replace("eq.", ""));
  if (table === "studio_course_chunks") {
    if (method === "GET") return json(world.rows.filter((row) => row.course_id === id));
    for (const row of JSON.parse(String(init?.body)) as Row[]) {
      world.rows = world.rows.filter((other) => other.course_id !== row.course_id || other.chunk_index !== row.chunk_index);
      world.rows.push(row);
    }
    return json(null, 201);
  }
  if (table === "studio_courses") {
    world.readsOfText += 1;
    const text = world.texts.get(id);
    return json(text === undefined ? [] : [{ raw_text: text, user_id: "u1" }]);
  }
  if (table === "profiles") return json([{ university: "Alger" }]);
  if (table === "studio_course_explication_chapters") return json([]);
  throw new Error(`outside: ${url}`);
}) as typeof fetch;

let nextId = 0;
/** A course of `n` pieces, each about its own subject. */
function course(n: number): { id: number; text: string } {
  const text = Array.from({ length: n }, (_, i) => `Paragraphe ${i}. ${i === 1 ? "La fièvre" : i === n - 1 ? "L'insuline" : "La fracture"} ${"est décrite ici avec ses signes et sa conduite à tenir. ".repeat(37)}`).join("\n\n");
  const id = ++nextId;
  world.texts.set(id, text);
  assert.equal(coursePieces(text).length, n, "one piece per paragraph");
  return { id, text };
}
const saved = (id: number) => world.rows.filter((row) => row.course_id === id).map((row) => row.chunk_index).sort((a, b) => a - b);
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);

beforeEach(() => {
  Object.assign(world, { rows: [], asked: [], refuse: () => false, hold: 0, readsOfText: 0 });
  clearChunkCacheForTests();
  mock.method(console, "error", () => undefined);
});

test("a new course is prepared whole, to its last page", async () => {
  const { id, text } = course(40);
  assert.equal(await prepareCourse(id, { rawText: text, userId: "u1" }).whole, true);
  assert.deepEqual(saved(id), upTo(40), "no longer stopped at 25 pieces");
  assert.equal(world.rows[0].university_tag, "Alger");
  assert.ok((await retrieveRelevantContext("parle-moi de l'insuline", { studioCourseId: id }))?.includes("Paragraphe 39"), "its last page is found");
});

test("one refused piece no longer loses the course", async () => {
  const { id, text } = course(12);
  world.refuse = (piece, time) => piece.startsWith("Paragraphe 4.") && time === 1;
  assert.equal(await prepareCourse(id, { rawText: text, userId: "u1" }).whole, true);
  assert.deepEqual(saved(id), upTo(12));
  assert.equal(world.asked.length, 13, "only the refused one is asked for again");
});

test("whatever stops the work leaves a hole that is seen, and the next question fills it", async (t) => {
  const { id, text } = course(20);
  // The first eight pass (the last pieces), then the service goes down.
  world.refuse = () => world.asked.length > 8;
  assert.equal(await prepareCourse(id, { rawText: text, userId: "u1" }).whole, false);
  assert.deepEqual(saved(id), upTo(20).slice(12), "from the last piece down");
  assert.equal(isWholeIndex(saved(id)), false);

  world.refuse = () => false;
  world.asked = [];
  // The same minute: the question is answered with what is there, without another wait.
  assert.ok(await retrieveRelevantContext("la fièvre", { studioCourseId: id }));
  assert.equal(world.asked.length, 1, "the question alone");
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 61_000 });
  assert.ok((await retrieveRelevantContext("la fièvre", { studioCourseId: id }))?.includes("Paragraphe 1."), "found in the piece that was missing");
  assert.deepEqual(saved(id), upTo(20));
  assert.equal(world.asked.length, 2 + 12, "the missing ones alone");
});

test("without its last piece nothing is kept: a beginning must never pass for the whole course", async () => {
  const { id, text } = course(10);
  world.refuse = (piece) => piece.startsWith("Paragraphe 9.");
  assert.equal(await prepareCourse(id, { rawText: text, userId: "u1" }).whole, false);
  assert.deepEqual(saved(id), []);
});

test("a course never prepared is, at its first question", async () => {
  const { id } = course(6);
  const context = await retrieveRelevantContext("la fièvre", { studioCourseId: id });
  assert.ok(context?.includes("Paragraphe 1."));
  assert.deepEqual(saved(id), upTo(6));
  const before = world.asked.length;
  await retrieveRelevantContext("la fièvre", { studioCourseId: id });
  assert.equal(world.asked.length, before + 1, "once whole, only the question");
});

test("a long course prepared by the former version gets its missing end, once", async () => {
  const { id, text } = course(31);
  const former = buildSourceChunks(text);
  assert.equal(former.length, 25);
  world.rows = former.map((content, chunk_index) => ({ course_id: id, chunk_index, content, embedding: vector(content), university_tag: null }));
  assert.ok((await retrieveRelevantContext("l'insuline", { studioCourseId: id }))?.includes("Paragraphe 30."));
  assert.deepEqual(saved(id), upTo(31));
  assert.equal(world.asked.length, 1 + 6, "what was there is not paid twice");
});

test("a course of exactly 25 pieces is compared with its text once, and nothing is redone", async () => {
  const { id, text } = course(25);
  world.rows = coursePieces(text).map((content, chunk_index) => ({ course_id: id, chunk_index, content, embedding: vector(content), university_tag: null }));
  await retrieveRelevantContext("la fièvre", { studioCourseId: id });
  await retrieveRelevantContext("la fièvre", { studioCourseId: id });
  assert.equal(world.readsOfText, 1);
  assert.equal(world.asked.length, 2);
});

test("questions asked together share the same preparation", async () => {
  const { id } = course(6);
  world.hold = 20;
  await Promise.all([1, 2, 3].map(() => retrieveRelevantContext("la fièvre", { studioCourseId: id })));
  assert.equal(world.asked.length, 3 + 6);
});

test("an answer waits six seconds at most, and the course is finished all the same", async () => {
  const { id } = course(40);
  world.hold = 2_500;
  const started = Date.now();
  const context = await retrieveRelevantContext("l'insuline", { studioCourseId: id });
  const waited = Date.now() - started;
  assert.ok(waited > 5_500 && waited < 7_000, `${waited} ms`);
  assert.ok(context?.includes("Paragraphe 39."), "already answered from what is ready");
  world.hold = 0;
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  assert.deepEqual(saved(id), upTo(40));
});

test("service down: no course in the answer, and the model is told not to claim it", async () => {
  const { id } = course(6);
  world.refuse = () => true;
  assert.equal(await retrieveRelevantContext("la fièvre", { studioCourseId: id }), null);
  assert.ok(COURSE_UNREAD_RULE.includes("N'écris jamais qu'une information vient de son cours"));
  assert.ok(!CHAT_SYSTEM_PROMPT_BASE.includes(COURSE_UNREAD_RULE), "only when the course could not be read");
});

test("a very long course is kept from its first page to its last", () => {
  const text = Array.from({ length: 200 }, (_, i) => `Page ${i}. ${"texte du cours, ligne après ligne. ".repeat(62)}`).join("\n\n");
  const pieces = coursePieces(text);
  assert.equal(pieces.length, 120);
  assert.ok(pieces[0].startsWith("Page 0."));
  assert.ok(pieces.at(-1)?.startsWith("Page 199."));
  assert.equal(new Set(pieces).size, 120);
});

test("the explanation's own cut is the same as before", () => {
  const { text } = course(40);
  assert.equal(buildSourceChunks(text).length, 25);
});
