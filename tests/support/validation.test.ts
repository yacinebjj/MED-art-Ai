import assert from "node:assert/strict";
import test from "node:test";
import {
  SUPPORT_ABOUT_KINDS,
  SUPPORT_ABOUT_MAX,
  SUPPORT_CATEGORIES,
  SUPPORT_MAX_TOPICS,
  SUPPORT_MESSAGE_MAX,
  SUPPORT_MESSAGE_MIN,
  SUPPORT_NOTE_MAX,
  SUPPORT_REPLY_MAX,
  SUPPORT_STATUSES,
  SUPPORT_TOPICS,
  SUPPORT_TYPES,
  cleanContext,
  cleanText,
  countChars,
  cutAbout,
  readSupportInput,
  ticketReference,
} from "@/lib/support";
import { pageOf } from "@/lib/support-page";
import { MEDICAL_REPORTS, migration } from "./postgres";

const KEY = "3f0c7a52-4a7e-4c0e-9d55-0a5a3f6a1b2c";
const opinion = { type: "feedback", rating: 4, message: "Les QCM m'aident beaucoup.", clientKey: KEY };
const problem = { type: "issue", category: "audio", message: "Je n'entends pas la voix.", clientKey: KEY };
const reasonOf = (value: unknown) => {
  const read = readSupportInput(value);
  return read.ok ? null : read.reason;
};

test("each kind of message has what it needs, and only that", () => {
  assert.equal(reasonOf(opinion), null);
  assert.equal(reasonOf(problem), null);
  for (const type of [undefined, null, "", "bug", "FEEDBACK", 1, ["issue"]]) assert.equal(reasonOf({ ...opinion, type }), "type");
  for (const rating of [undefined, null, 0, 6, 2.5, "5", NaN, [5]]) assert.equal(reasonOf({ ...opinion, rating }), "rating");
  for (const category of [undefined, null, "", "urgent", 3]) assert.equal(reasonOf({ ...problem, category }), "category");
  for (const clientKey of [undefined, "", "1", `${KEY}0`, 12]) assert.equal(reasonOf({ ...opinion, clientKey }), "invalid");
  for (const nothing of [null, undefined, "x", 3, [], [opinion]]) assert.equal(reasonOf(nothing), "invalid");

  const read = readSupportInput({ ...opinion, category: "bug", status: "resolved", user_id: "someone", admin_note: "x" });
  assert.ok(read.ok);
  assert.deepEqual(Object.keys(read.input).sort(), ["category", "clientKey", "context", "message", "rating", "type"]);
  assert.equal(read.input.category, null);
  const other = readSupportInput({ ...problem, rating: 5 });
  assert.ok(other.ok);
  assert.equal(other.input.rating, null);
});

test("a message is measured as its author sees it", () => {
  const said = (message: unknown) => reasonOf({ ...opinion, message });
  assert.equal(said("a".repeat(SUPPORT_MESSAGE_MIN - 1)), "message_short");
  assert.equal(said("a".repeat(SUPPORT_MESSAGE_MIN)), null);
  assert.equal(said(`   ${"a".repeat(SUPPORT_MESSAGE_MIN - 1)}\n\n  `), "message_short");
  assert.equal(said("a".repeat(SUPPORT_MESSAGE_MAX)), null);
  assert.equal(said("a".repeat(SUPPORT_MESSAGE_MAX + 1)), "message_long");
  // An emoji is one character, for the student as for the database.
  assert.equal(said("🩺".repeat(SUPPORT_MESSAGE_MAX)), null);
  assert.equal(said("🩺".repeat(SUPPORT_MESSAGE_MIN - 1)), "message_short");
  assert.equal(said("التطبيق رائع جدا، شكرا لكم"), null);
  for (const nothing of [undefined, null, 12, {}, ["un message assez long"]]) assert.equal(said(nothing), "message_short");
  // Far too long is refused without being read.
  const started = performance.now();
  assert.equal(said(" ".repeat(3_000_000)), "message_long");
  assert.ok(performance.now() - started < 50);
});

test("the text is kept as typed, without what a database cannot store", () => {
  assert.equal(cleanText("Bonjour,\r\n\r\n\r\n\r\nle son   \rcoupe\u0000 \u0007ici.  "), "Bonjour,\n\nle son\ncoupe ici.");
  assert.equal(cleanText("a\ud83db\udc00c 🩺 é"), "abc 🩺 é");
  assert.equal(cleanText("\tune\tligne"), "une\tligne");
  assert.equal(countChars("🩺é"), 2);
  assert.equal(ticketReference("a3f9c2de-4a7e-4c0e-9d55-0a5a3f6a1b2c"), "#A3F9C2");
});

test("an address is reduced to the place it names", () => {
  assert.equal(pageOf("/dashboard/module/12?course=345&token=abc#x"), "/dashboard/module/12?course=345");
  assert.equal(pageOf("/dashboard/groups?join=SECRET"), "/dashboard/groups");
  assert.equal(pageOf("/dashboard/billing?code=MED-1234&status=success"), "/dashboard/billing");
  assert.equal(pageOf("/dashboard/study?tab=<script>"), "/dashboard/study");
  assert.equal(pageOf("/.//evil.example/x"), "/evil.example/x");
  assert.equal(pageOf(`/${"a".repeat(900)}`)!.length, 160);
  for (const outside of ["https://evil.example/", "//evil.example", "javascript:alert(1)", "", null, 4, "dashboard"]) assert.equal(pageOf(outside), undefined);
});

test("only the known facts of the context are kept, each in its own shape", () => {
  const context = cleanContext(
    {
      page: "/dashboard/module/12?course=345",
      place: "  Néphrologie \n › Le rein ",
      trail: ["/dashboard", "https://evil.example", "/dashboard/study?tab=qcm", "/a", "/b"],
      viewport: "390×844",
      screen: "grand",
      pixelRatio: 3.0004,
      theme: "dark",
      language: "ar",
      opened: "installed",
      touch: true,
      online: "yes",
      localTime: "2026-12-29 14:05",
      timeZone: "Africa/Algiers",
      error: "TypeError: x is not a function\u0000",
      failures: [{ path: "/api/studio/slides?key=secret", status: 502, ago: 61.4 }, { path: "/api/x", status: 200, ago: 1 }, { path: "https://evil.example/api", status: 500, ago: 1 }, null],
      reference: "2841726311",
      topics: ["qcm", "qcm", "free"],
      cookie: "sb-access-token",
      userAgent: "a claim of the browser",
      device: "another one",
    },
    "issue"
  );
  assert.deepEqual(context, {
    page: "/dashboard/module/12?course=345",
    place: "Néphrologie › Le rein",
    trail: ["/dashboard", "/dashboard/study?tab=qcm", "/a"],
    viewport: "390×844",
    pixelRatio: 3,
    theme: "dark",
    opened: "installed",
    touch: true,
    localTime: "2026-12-29 14:05",
    timeZone: "Africa/Algiers",
    error: "TypeError: x is not a function",
    failures: [{ path: "/api/studio/slides", status: 502, ago: 61 }],
    reference: "2841726311",
  });
  assert.deepEqual(cleanContext({ topics: ["qcm", "qcm", "free", ...SUPPORT_TOPICS] }, "feedback").topics, ["qcm", ...SUPPORT_TOPICS.filter((topic) => topic !== "qcm")].slice(0, SUPPORT_MAX_TOPICS));
  for (const nothing of [null, undefined, "x", 4, [1, 2]]) assert.deepEqual(cleanContext(nothing, "issue"), {});
});

test("the largest context a browser can send fits in the database", () => {
  for (const long of ["é🩺", "🩺", "ض", "\\\"", "€"].map((signs) => signs.repeat(5000))) {
    for (const type of SUPPORT_TYPES) {
      const context = cleanContext({ page: `/${long}`, place: long, trail: Array(9).fill(`/${long}?tab=${"a".repeat(48)}`), error: long, failures: Array(9).fill({ path: `/${long}`, status: 500, ago: 1e9 }), about: { kind: "question", text: long }, topics: SUPPORT_TOPICS, timeZone: long }, type);
      const stored = JSON.stringify({ ...context, device: "x".repeat(60), userAgent: "x".repeat(320), medical: true });
      // The database counts 8,000, with a space after each colon and each comma.
      const spaces = (stored.match(/[:,]/g) ?? []).length;
      assert.ok(Buffer.byteLength(stored) + spaces < 8000, `${Buffer.byteLength(stored) + spaces} bytes`);
    }
  }
});

test("a report keeps the words it points at, and only a report", () => {
  const about = { kind: "passage", text: "  L'aspirine est indiquée chez l'enfant fébrile.\u0000\r\n\n\n\nDose : 10 mg/kg  ", html: "<b>" };
  assert.deepEqual(cleanContext({ about }, "issue").about, { kind: "passage", text: "L'aspirine est indiquée chez l'enfant fébrile.\n\nDose : 10 mg/kg" });
  assert.equal(cleanContext({ about }, "feedback").about, undefined);
  for (const kind of SUPPORT_ABOUT_KINDS) assert.equal(cleanContext({ about: { kind, text: "x" } }, "issue").about?.kind, kind);
  for (const nothing of [null, "x", 3, [], {}, { kind: "passage" }, { kind: "passage", text: "  \n " }, { kind: "passage", text: 4 }, { kind: "lesson", text: "x" }, { text: "x" }]) assert.equal(cleanContext({ about: nothing }, "issue").about, undefined, JSON.stringify(nothing));
});

test("long words are cut where it shows, once", () => {
  const weigh = (text: string) => Buffer.byteLength(JSON.stringify(text)) - 2;
  assert.equal(cutAbout("a".repeat(SUPPORT_ABOUT_MAX)), "a".repeat(SUPPORT_ABOUT_MAX));
  for (const signs of ["a", "é ", "ضغط ", "🩺", "\\", '"', "x\n", "€", "dose 5 mg\t"]) {
    const cut = cutAbout(signs.repeat(5000));
    assert.ok(cut.endsWith("…") && !/\s…$/.test(cut), signs);
    assert.ok(countChars(cut) <= SUPPORT_ABOUT_MAX + 1 && weigh(cut) <= 3603, `${signs}: ${countChars(cut)}, ${weigh(cut)}`);
    // No half of an emoji at the cut, and the server reading it again changes nothing.
    assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(cut));
    assert.equal(cutAbout(cut), cut, signs);
  }
  // A page of Arabic, the widest letters an ordinary lesson has, is kept to its last word.
  const arabic = "ضغط الدم ".repeat(190).trim();
  assert.equal(cutAbout(arabic), arabic);
});

test("the database holds the same words and the same limits", () => {
  const sql = migration();
  const words = (list: string) => Array.from(list.matchAll(/'(\w+)'/g), ([, value]) => value);
  const values = (column: string) => words(new RegExp(`${column} text[^,]*?check \\(${column} in \\(([^)]*)\\)`).exec(sql)![1]);
  assert.deepEqual(values("type"), [...SUPPORT_TYPES]);
  assert.deepEqual(values("status"), [...SUPPORT_STATUSES]);
  // « medical » came later: its own migration gives the whole list again.
  assert.deepEqual(values("category"), SUPPORT_CATEGORIES.filter((category) => category !== "medical"));
  assert.deepEqual(words(/^ {2}check \(category in \(([^)]*)\)/m.exec(migration(MEDICAL_REPORTS))![1]), [...SUPPORT_CATEGORIES]);
  assert.ok(sql.includes(`>= ${SUPPORT_MESSAGE_MIN} and char_length(message) <= ${SUPPORT_MESSAGE_MAX})`));
  assert.ok(sql.includes(`char_length(admin_note) <= ${SUPPORT_NOTE_MAX})`));
  assert.ok(sql.includes(`char_length(admin_reply) <= ${SUPPORT_REPLY_MAX})`));
});
