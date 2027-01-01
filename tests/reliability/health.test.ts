import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { GET } from "@/app/api/health/route";

/** What an outside monitor reads: 200 when students can sign in and find their courses, 503 when they cannot. */

process.env.SUPABASE_URL = "https://db.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
const site = { database: 200, signIn: 200 };
const asked: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const { pathname } = new URL(String(input instanceof Request ? input.url : input));
  asked.push(pathname);
  const status = pathname === "/auth/v1/health" ? site.signIn : site.database;
  if (status === 0) throw new TypeError("fetch failed");
  return Response.json(status === 200 ? [] : { message: "down", code: "XX000" }, { status });
}) as typeof fetch;

let now = Date.now();
beforeEach(() => {
  // Each test looks again: the last look is no longer kept.
  now += 60_000;
  mock.method(Date, "now", () => now);
  Object.assign(site, { database: 200, signIn: 200 });
  asked.length = 0;
});
const ask = async () => {
  const response = await GET();
  return { status: response.status, kept: response.headers.get("cache-control"), ...((await response.json()) as { ok: boolean; database: boolean; signIn: boolean }) };
};

test("everything answers: 200, never kept by anyone on the way", async () => {
  const { status, kept, ok, database, signIn } = await ask();
  assert.deepEqual({ status, kept, ok, database, signIn }, { status: 200, kept: "no-store", ok: true, database: true, signIn: true });
});

test("the database or the sign-in down, in error or silent: 503, and which one", async () => {
  for (const [broken, seen] of [[{ database: 500 }, { database: false, signIn: true }], [{ signIn: 503 }, { database: true, signIn: false }], [{ database: 0, signIn: 0 }, { database: false, signIn: false }]] as const) {
    now += 60_000;
    Object.assign(site, { database: 200, signIn: 200 }, broken);
    const { status, ok, database, signIn } = await ask();
    assert.deepEqual({ status, ok, database, signIn }, { status: 503, ok: false, ...seen });
  }
});

test("asked a hundred times at once, it looks once; a moment later, it looks again", async () => {
  await Promise.all(Array.from({ length: 100 }, ask));
  assert.equal(asked.length, 2);
  now += 10_000;
  await ask();
  assert.equal(asked.length, 2);
  now += 10_000;
  site.database = 500;
  assert.equal((await ask()).status, 503);
  assert.equal(asked.length, 4);
});
