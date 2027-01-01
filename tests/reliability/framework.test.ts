import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import config from "../../next.config.mjs";

/**
 * Next.js 14 is no longer maintained: what its team repairs, it repairs in
 * later versions. Those repairs are about parts of Next.js the app does
 * without, and has to go on doing without until it moves to a supported
 * version. Then, this file is to be read again against the release notes.
 */

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const files = (folder: string, pattern: RegExp): string[] =>
  readdirSync(new URL(folder, root), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && pattern.test(entry.name))
    .map((entry) => `${entry.parentPath}/${entry.name}`.replace(root.pathname, ""));
const code = ["app", "components", "hooks", "lib", "providers", "store"].flatMap((folder) => files(folder, /\.tsx?$/));

test("no server action: what a page receives is never read as an order", () => {
  assert.ok(code.length > 500);
  assert.deepEqual(code.filter((file) => /^\s*["']use server["']/m.test(read(file))), []);
});

test("the server transforms no image, passes no request on to another site, and runs nothing experimental", () => {
  assert.equal(config.images?.unoptimized, true);
  for (const part of ["rewrites", "i18n", "output"]) assert.equal(part in config, false, part);
  assert.deepEqual(Object.keys(config.experimental ?? {}).sort(), ["optimizePackageImports", "outputFileTracingIncludes", "serverComponentsExternalPackages", "staleTimes"]);
  for (const folder of ["pages", "src"]) assert.equal(existsSync(new URL(folder, root)), false, folder);
});

test("what runs before the app is written in the code, never made from what a student sends", () => {
  const early = code.filter((file) => read(file).includes('"beforeInteractive"'));
  assert.deepEqual(early, ["app/layout.tsx"]);
  const layout = read("app/layout.tsx");
  const scripts = layout.match(/<Script [^>]*beforeInteractive[^>]*>/g) ?? [];
  assert.equal(scripts.length, 4);
  assert.equal(layout.match(/<Script [^>]*beforeInteractive[^>]*>\s*\{[A-Z_]+\}\s*<\/Script>/g)?.length, scripts.length);
});

test("each route asks by itself who is signed in: the middleware is no one's only door", () => {
  const open = files("app/api", /^route\.ts$/).filter((file) => !/\b(getAuthenticatedUser|getSessionUser|requireAdmin)\(/.test(read(file)));
  assert.deepEqual(open.sort(), [
    "app/api/announcement/route.ts", // the banner everyone sees
    "app/api/auth/form-post/route.ts", // a sign-in form sent before the page was ready
    "app/api/chargily/webhook/route.ts", // signed by Chargily
    "app/api/cron/billing-pools/route.ts", // CRON_SECRET
    "app/api/curriculum/modules/[id]/route.ts", // the public programme, and the next three
    "app/api/curriculum/route.ts",
    "app/api/curriculum/specialties/route.ts",
    "app/api/curriculum/years/route.ts",
    "app/api/health/route.ts", // yes or no, for a monitor
    "app/api/push/dispatch/route.ts", // CRON_SECRET
  ]);
});
