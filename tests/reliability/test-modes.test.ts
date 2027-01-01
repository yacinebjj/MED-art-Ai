import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, mock, test } from "node:test";

mock.method(console, "error", () => {});
const before = { ...process.env };
afterEach(() => {
  for (const name of Object.keys(process.env)) if (!(name in before)) delete process.env[name];
  Object.assign(process.env, before);
  mock.restoreAll();
  mock.method(console, "error", () => {});
});

let copy = 0;
async function chargily(env: Record<string, string>) {
  for (const name of ["VERCEL_ENV", "CHARGILY_API_BASE", "CHARGILY_SECRET_KEY"]) delete process.env[name];
  Object.assign(process.env, env);
  return (await import(`../../lib/chargily.ts?copy=${++copy}`)) as typeof import("@/lib/chargily");
}
const asked = () => {
  const calls: string[] = [];
  mock.method(globalThis, "fetch", async (url: string) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ id: "c1", checkout_url: "https://pay.chargily.net/x" }), { status: 200 });
  });
  return calls;
};
const order = { amount: 2000, successUrl: "https://medartai.com/ok" };
const signed = (key: string, body: string) => createHmac("sha256", key).update(body).digest("hex");

test("production with a live key and no address pays at the live address", async () => {
  const pay = await chargily({ VERCEL_ENV: "production", CHARGILY_SECRET_KEY: "live_sk_x" });
  const calls = asked();
  await pay.createChargilyCheckout(order);
  assert.deepEqual(calls, ["https://pay.chargily.net/api/v2/checkouts"]);
  assert.equal(pay.verifyChargilySignature("{}", signed("live_sk_x", "{}")), true);
});

for (const [name, env] of Object.entries({
  "a test key": { CHARGILY_SECRET_KEY: "test_sk_x", CHARGILY_API_BASE: "https://pay.chargily.net/api/v2" },
  "the test address": { CHARGILY_SECRET_KEY: "live_sk_x", CHARGILY_API_BASE: "https://pay.chargily.net/test/api/v2" },
})) {
  test(`production with ${name}: no checkout, and no test confirmation opens a plan`, async () => {
    const pay = await chargily({ VERCEL_ENV: "production", ...env });
    const calls = asked();
    await assert.rejects(pay.createChargilyCheckout(order), (error: Error) => error.name === "ChargilyUnavailableError");
    assert.deepEqual(await pay.getChargilyCheckout("c1"), { ok: false, status: 0 });
    assert.equal(pay.verifyChargilySignature("{}", signed(env.CHARGILY_SECRET_KEY, "{}")), false);
    assert.deepEqual(calls, [], "Chargily is never asked");
  });
}

test("a preview and a developer's machine keep test payments", async () => {
  for (const VERCEL_ENV of ["preview", "development"]) {
    const pay = await chargily({ VERCEL_ENV, CHARGILY_SECRET_KEY: "test_sk_x" });
    const calls = asked();
    await pay.createChargilyCheckout(order);
    assert.deepEqual(calls, ["https://pay.chargily.net/test/api/v2/checkouts"]);
    assert.equal(pay.verifyChargilySignature("{}", signed("test_sk_x", "{}")), true);
    mock.restoreAll();
    mock.method(console, "error", () => {});
  }
});

test("canned answers are ignored in production only", async () => {
  process.env.USE_MOCK_AI = "true";
  process.env.VERCEL_ENV = "production";
  assert.equal((await import(`../../lib/ai/openrouter.ts?copy=${++copy}`)).USE_MOCK_AI, false);
  process.env.VERCEL_ENV = "preview";
  assert.equal((await import(`../../lib/ai/openrouter.ts?copy=${++copy}`)).USE_MOCK_AI, true);
});

test("every setting the code reads is documented", () => {
  const root = new URL("../../", import.meta.url).pathname;
  const files = (folder: string): string[] =>
    readdirSync(folder).flatMap((name) => {
      const path = join(folder, name);
      return statSync(path).isDirectory() ? files(path) : /\.(?:tsx?|mjs)$/.test(name) ? [path] : [];
    });
  const sources = [...["app", "lib", "components", "hooks", "providers", "scripts"].flatMap((folder) => files(join(root, folder))), join(root, "middleware.ts"), join(root, "next.config.mjs")];
  const read = new Set(sources.flatMap((file) => [...readFileSync(file, "utf8").matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)].map((match) => match[1])));
  const guide = readFileSync(join(root, ".env.local.example"), "utf8");
  // NODE_ENV and CI come from the machine: nobody sets them.
  const missing = [...read].filter((name) => !["NODE_ENV", "CI"].includes(name) && !new RegExp(`\\b${name}\\b`).test(guide));
  assert.deepEqual(missing, []);
});
