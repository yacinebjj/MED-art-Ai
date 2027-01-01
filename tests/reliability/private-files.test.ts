import "./request.mjs";
import { SUPABASE } from "../support/cloud";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { session } from "../explication/session";
import { noPostgres, startPostgres } from "../support/postgres";
import { isOwnPath, mayOpen, storedFile } from "@/lib/stored-file";

// Loaded once the stand-ins of request.mjs are in place.
const links = import("@/lib/file-links");
const MIGRATION = readFileSync(new URL("../../supabase/migrations/20270103_private_files.sql", import.meta.url), "utf8");
const AMINA = "11111111-1111-4111-8111-111111111111";
const KARIM = "22222222-2222-4222-8222-222222222222";
const at = (bucket: string, path: string) => `${SUPABASE}/storage/v1/object/public/${bucket}/${path}`;
const course = at("course-sources", `${AMINA}/a-cours..final.pdf`);

// The storage: signs what exists, and a new link each time it is asked.
let signed: { path: string; seconds: number }[] = [];
let gone: string[] = [];
let down = false;
let serial = 0;
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const target = url.pathname.replace("/storage/v1/object/sign/", "");
  const asked = JSON.parse(String(init?.body)) as { expiresIn: number; paths?: string[] };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (down) return json({ statusCode: "500", error: "Internal", message: "Internal Server Error" }, 500);
  const link = (path: string) => (signed.push({ path, seconds: asked.expiresIn }), `/object/sign/${path}?token=t${++serial}`);
  if (asked.paths) return json(asked.paths.map((path) => (gone.includes(path) ? { path, signedURL: null, error: "Either the object does not exist or you do not have access to it" } : { path, signedURL: link(`${target}/${path}`), error: null })));
  return gone.includes(target) ? json({ statusCode: "404", error: "not_found", message: "Object not found" }, 400) : json({ signedURL: link(target) });
};
beforeEach(() => {
  signed = [];
  gone = [];
  down = false;
  session.userId = AMINA;
});

const ask = async (address: string, more = "") => {
  const { GET } = await import("@/app/api/files/route");
  const { NextRequest } = await import("next/server");
  const response = await GET(new NextRequest(`http://localhost/api/files?file=${encodeURIComponent(address)}${more}`));
  return { status: response.status, cache: response.headers.get("cache-control"), body: (await response.json()) as { url?: string; opensFor?: number; error?: string } };
};

test("a student's own file opens through a link that stops working, and is the same for a few hours", async () => {
  const first = await ask(course);
  assert.equal(first.status, 200);
  assert.equal(first.cache, "private, no-store");
  assert.match(first.body.url!, new RegExp(`^${SUPABASE}/storage/v1/object/sign/course-sources/${AMINA}/a-cours\\.\\.final\\.pdf\\?token=`));
  assert.ok(first.body.opensFor! > 6 * 3600 - 2 && first.body.opensFor! <= 12 * 3600);
  assert.equal((await ask(course)).body.url, first.body.url);
  assert.deepEqual(signed, [{ path: `course-sources/${AMINA}/a-cours..final.pdf`, seconds: 12 * 3600 }]);
  // The link failed: another one.
  assert.notEqual((await ask(course, "&fresh=1")).body.url, first.body.url);
});

test("nobody gets another student's file, and nothing tells them it exists", async () => {
  session.userId = KARIM;
  const other = await ask(course);
  const nothing = await ask(at("course-sources", `${KARIM}/never.pdf`).replace("course-sources", "somewhere-else"));
  assert.deepEqual([other.status, other.body], [nothing.status, nothing.body]);
  assert.equal(other.status, 404);
  session.userId = null;
  assert.equal((await ask(course)).status, 401);
  assert.deepEqual(signed, []);
});

test("no path leads out of the student's folder", () => {
  for (const path of [`${AMINA}/../${KARIM}/b.pdf`, `${AMINA}/%2e%2e/${KARIM}/b.pdf`, `${AMINA}/..\\${KARIM}\\b.pdf`, `${AMINA}//b.pdf`, `${AMINA}/./b.pdf`, `${AMINA}/`, `${KARIM}/b.pdf`, "b.pdf"]) {
    assert.equal(isOwnPath(path, AMINA), false, path);
    const file = storedFile(at("course-sources", path));
    assert.ok(file === null || !mayOpen(file, AMINA), path);
  }
  assert.ok(isOwnPath(`${AMINA}/a-cours..final_2.pdf`, AMINA));
  assert.equal(isOwnPath("/b.pdf", ""), false);
});

test("a course's sheet and audio lesson open for anyone signed in, with a link that lasts for days", async () => {
  session.userId = KARIM;
  const sheet = await ask(at("studio-infographics", "fiche-synthese/fiche-synthese-v3-abc.png"));
  assert.equal(sheet.status, 200);
  assert.ok(sheet.body.opensFor! > 24 * 3600 - 2);
  assert.equal((await ask(at("studio-podcasts", "abc-en-darija.mp3"))).status, 200);
  assert.deepEqual(signed.map(({ seconds }) => seconds), [7 * 86400, 7 * 86400]);
});

test("a file that is gone is said to be gone, an outage is not", async () => {
  gone = [`course-sources/${AMINA}/gone.pdf`];
  assert.equal((await ask(at("course-sources", `${AMINA}/gone.pdf`))).status, 404);
  down = true;
  const outage = await ask(at("course-sources", `${AMINA}/other.pdf`));
  assert.equal(outage.status, 502);
  assert.match(outage.body.error!, /réessaie/);
  down = false;
  // The failure was not kept.
  assert.equal((await ask(at("course-sources", `${AMINA}/other.pdf`))).status, 200);
});

test("the profile photo and the recordings: this student's only, a Google photo as it is", async () => {
  const { fileLink, shownAddress, shownRecordings } = await links;
  const google = "https://lh3.googleusercontent.com/a/photo";
  assert.equal(await shownAddress(google, AMINA), google);
  assert.equal(await shownAddress(null, AMINA), null);
  assert.match((await shownAddress(at("avatars", `${AMINA}/p.jpg`), AMINA))!, /\/object\/sign\/avatars\//);
  // An address written by hand in one's own profile.
  assert.equal(await shownAddress(course, KARIM), null);
  const lesson = [0, 1, 2].map((index) => at("lecture-recordings", `${AMINA}/lesson-1/chunk-${index}.wav`));
  gone = [`${AMINA}/lesson-1/chunk-1.wav`];
  const opened = await shownRecordings([...lesson, at("lecture-recordings", `${KARIM}/x/chunk-0.wav`), course, 12], AMINA);
  assert.deepEqual(opened.map((link) => /chunk-\d/.exec(link)![0]), ["chunk-0", "chunk-2"]);
  assert.deepEqual(await shownRecordings(null, AMINA), []);
  gone = [`avatars/${AMINA}/gone.jpg`];
  await assert.rejects(fileLink({ bucket: "avatars", path: `${AMINA}/gone.jpg` }), /not found/);
  assert.equal(await shownAddress(at("avatars", `${AMINA}/gone.jpg`), AMINA), null);
});

test("the migration closes the six stores, leaves the others, and can be played again", { skip: noPostgres }, async () => {
  const db = await startPostgres("files", { migrated: false });
  try {
    await db.run("owner", `insert into storage.buckets (id, name, public) select id, id, true from unnest(array['course-sources','avatars','studio-podcasts','chat_media']) id`);
    for (let played = 0; played < 2; played++) await db.run("owner", MIGRATION);
    const open = await db.rows<{ id: string }>("owner", "select id from storage.buckets where public");
    assert.deepEqual(open, [{ id: "chat_media" }]);
  } finally {
    await db.stop();
  }
});
