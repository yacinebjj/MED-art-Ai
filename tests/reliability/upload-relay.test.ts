import "./request.mjs";
import { SUPABASE } from "../support/cloud";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { beforeEach, test } from "node:test";
import { session } from "../explication/session";

const AMINA = "11111111-1111-4111-8111-111111111111";
const KARIM = "22222222-2222-4222-8222-222222222222";
const MB = 1024 * 1024;
const TOKEN = "signed-token-of-the-storage";
const FILE = Buffer.alloc(2.5 * MB, 0).map((_, index) => index % 251);
const sha256 = createHash("sha256").update(FILE).digest("hex");

// The storage, in memory: private buckets, signed sending, one file per address.
let files = new Map<string, { body: Buffer; at: number }>();
let tokens = new Set<string>([TOKEN]);
let down = false;
globalThis.fetch = async (input, init) => {
  const request = new Request(input as string, { ...init, ...(init?.body ? { duplex: "half" } : {}) } as RequestInit);
  const url = new URL(request.url);
  assert.equal(url.origin, SUPABASE);
  const path = decodeURIComponent(url.pathname.replace("/storage/v1", ""));
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const missing = () => json({ statusCode: "404", error: "not_found", message: "Object not found" }, 400);
  if (down) return json({ statusCode: "500", error: "Internal", message: "Internal Server Error" }, 500);
  const body = Buffer.from(await request.arrayBuffer());
  if (path === "/bucket") return json(request.method === "GET" ? [] : { name: "upload-relay-parts" });
  const [, listed] = /^\/object\/list\/([^/]+)$/.exec(path) ?? [];
  if (listed) {
    const { prefix } = JSON.parse(body.toString()) as { prefix: string };
    const inside = Array.from(files).filter(([name]) => name.startsWith(`${listed}/${prefix}/`)).map(([name, file]) => [name.slice(`${listed}/${prefix}/`.length), file] as const);
    const folders = new Set(inside.filter(([name]) => name.includes("/")).map(([name]) => name.split("/")[0]));
    return json([
      ...Array.from(folders, (name) => ({ name, id: null, updated_at: null, metadata: null })),
      ...inside.filter(([name]) => !name.includes("/")).map(([name, file]) => ({ name, id: name, updated_at: new Date(file.at).toISOString(), metadata: { size: file.body.length } })),
    ]);
  }
  const [, landing] = /^\/object\/upload\/sign\/(.+)$/.exec(path) ?? [];
  if (landing) {
    if (!tokens.has(url.searchParams.get("token") ?? "")) return json({ statusCode: "400", error: "InvalidJWT", message: '"exp" claim timestamp check failed: jwt expired' }, 400);
    if (files.has(landing)) return json({ statusCode: "409", error: "Duplicate", message: "The resource already exists" }, 400);
    files.set(landing, { body, at: Date.now() });
    return json({ Key: landing });
  }
  const [, described] = /^\/object\/info\/(.+)$/.exec(path) ?? [];
  if (described) return files.has(described) ? json({ name: described, size: files.get(described)!.body.length }) : missing();
  if (request.method === "DELETE") {
    const { prefixes } = JSON.parse(body.toString()) as { prefixes: string[] };
    return json(prefixes.filter((file) => files.delete(`${path.replace("/object/", "")}/${file}`)).map((name) => ({ name })));
  }
  const file = path.replace("/object/", "");
  if (request.method === "POST") {
    files.set(file, { body, at: Date.now() });
    return json({ Id: file, Key: file });
  }
  return files.has(file) ? new Response(new Uint8Array(files.get(file)!.body)) : missing();
};
beforeEach(() => {
  files = new Map();
  tokens = new Set([TOKEN]);
  down = false;
  session.userId = AMINA;
});

type Answer = { status: number; body: { success: boolean; error?: string; code?: string; parts?: { index: number; size: number }[] } };
async function relay(mode: string, headers: Record<string, string>, body: Buffer | object): Promise<Answer> {
  const { POST } = await import("@/app/api/upload/relay/route");
  const { NextRequest } = await import("next/server");
  const bytes = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
  const response = await POST(new NextRequest(`http://localhost/api/upload/relay?mode=${mode}`, { method: "POST", headers: { ...headers, "content-length": String(bytes.length) }, body: new Uint8Array(bytes) }));
  return { status: response.status, body: await response.json() };
}
const piece = (uploadId: string, index: number, parts = 3) =>
  relay("part", { "x-upload-id": uploadId, "x-upload-part": String(index), "x-upload-parts": String(parts) }, FILE.subarray(index * MB, (index + 1) * MB));
const target = (student = AMINA) => ({ bucket: "course-sources", path: `${student}/${randomUUID()}-cours.pdf`, token: TOKEN });
const complete = (uploadId: string, to: object, more: object = {}) => relay("complete", {}, { ...to, uploadId, parts: 3, size: FILE.length, contentType: "application/pdf", sha256, ...more });
/** What runs after the answer. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 50));
const waiting = () => Array.from(files.keys()).filter((name) => name.startsWith("upload-relay-parts/"));

test("a file cut in the middle goes on with what is missing, and arrives exactly as it was", async () => {
  const uploadId = randomUUID();
  await piece(uploadId, 0);
  await piece(uploadId, 2);
  const there = await relay("status", {}, { uploadId });
  assert.deepEqual(there.body.parts!.sort((a, b) => a.index - b.index), [{ index: 0, size: MB }, { index: 2, size: 0.5 * MB }]);

  const to = target();
  const early = await complete(uploadId, to);
  assert.deepEqual([early.status, early.body.code], [400, "incomplete"]);
  assert.equal(waiting().length, 2, "nothing is thrown away");

  await piece(uploadId, 1);
  assert.equal((await complete(uploadId, to)).status, 200);
  assert.ok(files.get(`course-sources/${to.path}`)!.body.equals(FILE));
  await settled();
  assert.deepEqual(waiting(), []);
  // The answer got lost: the same question gets the same answer.
  assert.equal((await complete(uploadId, to)).status, 200);
});

test("an authorization that ran out, or a storage that is down, costs nothing already sent", async () => {
  const uploadId = randomUUID();
  for (const index of [0, 1, 2]) assert.equal((await piece(uploadId, index)).status, 200);
  tokens.clear();
  const late = await complete(uploadId, target());
  assert.deepEqual([late.status, late.body.code], [400, "expired"]);
  down = true;
  assert.equal((await complete(uploadId, target())).status, 503);
  down = false;
  await settled();
  assert.equal(waiting().length, 3);
  tokens.add(TOKEN);
  assert.equal((await complete(uploadId, target())).status, 200);
});

test("pieces that no longer make this file are refused and cleared", async () => {
  const uploadId = randomUUID();
  for (const index of [0, 1, 2]) await piece(uploadId, index);
  const other = await complete(uploadId, target(), { sha256: "0".repeat(64) });
  assert.deepEqual([other.status, other.body.code], [400, "corrupt"]);
  await settled();
  assert.deepEqual(Array.from(files.keys()), []);
});

test("nobody sees or uses another student's pieces", async () => {
  const uploadId = randomUUID();
  for (const index of [0, 1, 2]) await piece(uploadId, index);
  session.userId = KARIM;
  assert.deepEqual((await relay("status", {}, { uploadId })).body.parts, []);
  assert.equal((await complete(uploadId, target(KARIM))).body.code, "incomplete");
  assert.equal((await complete(uploadId, target(AMINA))).status, 400);
  session.userId = null;
  assert.equal((await relay("status", {}, { uploadId })).status, 401);
});

test("what was abandoned long ago is cleared, what waits since yesterday is not", async () => {
  const [old, recent, current] = [randomUUID(), randomUUID(), randomUUID()];
  for (const [id, hours] of [[old, 40], [recent, 20]] as const) {
    await piece(id, 0);
    files.get(`upload-relay-parts/${AMINA}/${id}/0`)!.at = Date.now() - hours * 3600 * 1000;
  }
  files.set(`upload-relay-parts/${KARIM}/${old}/0`, { body: Buffer.from("x"), at: 0 });
  for (const index of [0, 1, 2]) await piece(current, index);
  assert.equal((await complete(current, target())).status, 200);
  await settled();
  assert.deepEqual(waiting().sort(), [`upload-relay-parts/${AMINA}/${recent}/0`, `upload-relay-parts/${KARIM}/${old}/0`].sort());
});

test("a page opened before this version still sends its larger parts", async () => {
  const uploadId = randomUUID();
  const big = (index: number) => relay("part", { "x-upload-id": uploadId, "x-upload-part": String(index), "x-upload-parts": "2" }, FILE.subarray(index * 1.5 * MB, (index + 1) * 1.5 * MB));
  for (const index of [0, 1]) assert.equal((await big(index)).status, 200);
  const to = target();
  assert.equal((await complete(uploadId, to, { parts: 2, sha256: undefined })).status, 200);
  assert.ok(files.get(`course-sources/${to.path}`)!.body.equals(FILE));
});
