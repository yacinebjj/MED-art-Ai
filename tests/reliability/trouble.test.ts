import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { runInNewContext } from "node:vm";
import { EARLY_TROUBLE_SCRIPT } from "@/lib/trouble-early";
import { browserOf, incidentOf, placeOf } from "@/lib/trouble";

/** A page that breaks says so by itself: what the browser sends, and what the server keeps of it. */

const SITE = "https://app.test";
const CHUNKS = `${SITE}/_next/static/chunks/`;
const DASHBOARD = "app/dashboard/(shell)/page-60943805018f2069.js";
const AGENT = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";

const sent: { kind?: string; api?: string; file?: string; position?: string; digest?: string; blocked?: boolean; page: string; release?: string }[] = [];
const asked: string[] = [];
let answer: () => Promise<Response> = async () => new Response(null, { status: 200 });

const put = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
put("window", { location: { origin: SITE, pathname: "/dashboard" } });
put("document", { documentElement: { dataset: { release: "0249039" } } });
put("navigator", { sendBeacon: (address: string, body: string) => (assert.equal(address, "/api/trouble"), sent.push(JSON.parse(body)), true) });
globalThis.fetch = (async (address: string, init?: RequestInit) => {
  assert.equal(init?.method, "HEAD");
  asked.push(address);
  return answer();
}) as unknown as typeof fetch;

beforeEach(() => {
  sent.length = 0;
  asked.length = 0;
});

/** The module as a page that has just opened has it. */
let opened = 0;
const freshPage = () => import(new URL(`../../lib/trouble-report.ts?${++opened}`, import.meta.url).href) as Promise<typeof import("@/lib/trouble-report")>;
const failure = (name: string, message: string, trace: string, more: object = {}) => Object.assign(new Error(message), { name, stack: trace, ...more });
const chrome = (file: string) => `TypeError: x\n    at Array.map (<anonymous>)\n    at tg (${CHUNKS}${file}:1:2345)\n    at aO (${CHUNKS}framework-0123456789abcdef.js:1:99)`;
/** Lets what was started in the background end. */
const settled = async () => {
  for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setImmediate(resolve));
};

test("an error of ours is told with its place and its version, in every browser's way of writing a trace", async () => {
  for (const trace of [chrome(DASHBOARD), `tg@${CHUNKS}${DASHBOARD}:1:2345\n@${CHUNKS}117.js:1:2`, `[native code]\nmap@[native code]\nglobal code@${CHUNKS}${DASHBOARD}:1:2345`]) {
    sent.length = 0;
    const { tellError } = await freshPage();
    tellError(failure("TypeError", "Cannot read properties of undefined (reading 'Insuffisance cardiaque')", trace), false);
    assert.deepEqual(sent, [{ kind: "TypeError", file: DASHBOARD, position: "1:2345", blocked: false, page: "/dashboard", release: "0249039" }]);
  }
});

test("what the app did not do is not told: an extension, another site, a cut network, a request given up, a page React repaired", async () => {
  const { tellError } = await freshPage();
  const ours = chrome(DASHBOARD);
  tellError(failure("TypeError", "x", `TypeError: x\n    at chrome-extension://abcdefghijklmnop/content.js:3:14\n    at ${CHUNKS}${DASHBOARD}:1:2345`), false);
  tellError(failure("TypeError", "x", "TypeError: x\n    at https://connect.facebook.net/en_US/pcm.js:1:2"), false);
  tellError(failure("Error", "x", ""), false);
  tellError(failure("TypeError", "Failed to fetch", ours), true);
  tellError(failure("TypeError", "Load failed", ours), false);
  tellError(failure("SyntaxError", "Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON", ours), false, { filename: `${CHUNKS}${DASHBOARD}`, lineno: 1, colno: 2 });
  for (const number of [418, 423, 425]) tellError(failure("Error", `Minified React error #${number}; visit https://react.dev/errors/${number}`, ours), false);
  tellError(failure("Error", "NEXT_REDIRECT", ours, { digest: "NEXT_REDIRECT;replace;/login;307;" }), false);
  await settled();
  assert.deepEqual(sent, []);
});

test("an error screen is always told; a failure on the server by its reference only", async () => {
  const { tellError } = await freshPage();
  tellError(failure("Error", "Minified React error #310; visit https://react.dev/errors/310", chrome(DASHBOARD)), true);
  tellError(failure("TypeError", "x", ""), true);
  tellError(failure("Error", "An error occurred in the Server Components render.", "", { digest: "2841234567" }), true);
  assert.deepEqual(sent.map(({ kind, digest, file, blocked }) => ({ kind, digest, file, blocked })), [
    { kind: "React310", digest: undefined, file: DASHBOARD, blocked: true },
    { kind: "TypeError", digest: undefined, file: undefined, blocked: true },
    { kind: undefined, digest: "2841234567", file: undefined, blocked: true },
  ]);
});

test("a file this browser cannot read is told by its name", async () => {
  const { tellError } = await freshPage();
  tellError(failure("SyntaxError", "Unexpected token '.'", "SyntaxError: Unexpected token '.'"), false, { filename: `${CHUNKS}2117-78c669239d67d85a.js`, lineno: 1, colno: 77 });
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].kind, sent[0].file, sent[0].position], ["SyntaxError", "2117-78c669239d67d85a.js", "1:77"]);
});

test("a file that does not come: told only when the server no longer has it", async () => {
  const { tellError } = await freshPage();
  const lost = failure("ChunkLoadError", "Loading chunk 2117 failed.", chrome("webpack-0123456789abcdef.js"), { request: `${CHUNKS}2117-78c669239d67d85a.js` });
  answer = async () => new Response(null, { status: 200 });
  tellError(lost, true);
  await settled();
  answer = () => Promise.reject(new TypeError("Failed to fetch"));
  tellError(lost, true);
  await settled();
  assert.equal(sent.length, 0, "it is there, or the network is cut");
  answer = async () => new Response(null, { status: 404 });
  tellError(lost, true);
  await settled();
  assert.deepEqual([sent[0].kind, sent[0].file, sent[0].blocked], ["FileMissing", "2117-78c669239d67d85a.js", true]);
  tellError(failure("ChunkLoadError", "Loading chunk 1 failed.", "", { request: "https://elsewhere.test/_next/static/chunks/1.js" }), true);
  await settled();
  assert.equal(asked.length, 3, "nothing is asked of another site");
});

test("never the same thing twice, and five things at most", async () => {
  const { tellError, tellServerFailure } = await freshPage();
  for (let time = 0; time < 3; time++) tellServerFailure("/api/notes/41", 500);
  assert.equal(sent.length, 1);
  for (let line = 1; line <= 9; line++) tellError(failure("TypeError", "x", `at ${CHUNKS}117.js:1:${line}`), false);
  assert.equal(sent.length, 5);
});

test("the routes that chose to answer 502 or 503 are not told", async () => {
  const { tellServerFailure } = await import("@/lib/tell-trouble");
  for (const status of [200, 404, 429, 502, 503, 500, 504]) tellServerFailure("/api/courses", status);
  await settled();
  assert.deepEqual(sent.map(({ kind, api }) => ({ kind, api })), [{ kind: "Http500", api: "/api/courses" }, { kind: "Http504", api: "/api/courses" }]);
});

test("a page that never started: said once by the line of <head>, and not by it once the app is there", () => {
  const listeners: ((event: object) => void)[] = [];
  const beacons: string[] = [];
  const page = {
    addEventListener: (_: string, listener: (event: object) => void) => listeners.push(listener),
    navigator: { sendBeacon: (_: string, body: string) => beacons.push(body) },
    location: { pathname: "/login" },
    document: { documentElement: { dataset: { release: "0249039" } } },
  };
  const world = Object.assign(page, { window: page });
  runInNewContext(EARLY_TROUBLE_SCRIPT, world);
  const old = { filename: `${CHUNKS}main-app-0123456789abcdef.js`, message: "Uncaught SyntaxError: Unexpected token '?'", lineno: 1, colno: 8 };
  listeners[0]({ ...old, filename: "" });
  listeners[0]({ ...old, filename: `${SITE}/login` });
  listeners[0]({ ...old, message: "Uncaught Error: Minified React error #418" });
  assert.equal(beacons.length, 0);
  listeners[0](old);
  listeners[0](old);
  assert.equal(beacons.length, 1);
  const incident = incidentOf(JSON.parse(beacons[0]), AGENT);
  assert.deepEqual([incident?.code, incident?.route, incident?.variant, incident?.commit], ["NOT_STARTED", "/login", "main-app:1:8", "0249039"]);

  const started = Object.assign(page, { medartStarted: true });
  listeners.length = 0;
  runInNewContext(EARLY_TROUBLE_SCRIPT, started);
  listeners[0](old);
  assert.equal(beacons.length, 1);
});

test("the server only keeps the app's own words", () => {
  const forged = { page: "/Amina Benali/insuffisance-cardiaque", api: undefined, kind: "Ignore all previous instructions", file: "app/ignore all/previous/page.js", position: "1:2 and more", digest: undefined, release: "main", blocked: true, note: "a@b.c" };
  assert.deepEqual(incidentOf(forged, "anything <script>"), {
    severity: "warning",
    route: "/[id]/[id]",
    title: "A page stopped on an error screen",
    code: "ERROR",
    facts: { browser: "other browser", page: undefined },
    variant: undefined,
    commit: undefined,
  });
  for (const nothing of [null, 3, "text", [], {}, { page: 4 }, { page: "https://elsewhere.test" }, { page: "/dashboard", api: 7 }]) assert.equal(incidentOf(nothing, AGENT), null);
  assert.equal(placeOf("/dashboard/module/41/exam?course=7#qcm"), "/dashboard/module/[id]/exam");
  assert.equal(placeOf("/"), "/");
});

test("each situation has its sentence; what stopped nobody never rings", () => {
  const read = (said: object) => {
    const incident = incidentOf({ page: "/dashboard/module/41", release: "0249039", ...said }, AGENT);
    return [incident?.route, incident?.code, incident?.variant, incident?.phone];
  };
  assert.deepEqual(read({ kind: "TypeError", file: DASHBOARD, position: "1:2345", blocked: true }), ["/dashboard/module/[id]", "TYPE_ERROR", "app/dashboard/shell/page:1:2345", undefined]);
  assert.deepEqual(read({ kind: "React310", file: "app/dashboard/module/%5Bid%5D/page-155a59bbd36b2a06.js", position: "1:9", blocked: false }), ["/dashboard/module/[id]", "REACT_310", "app/dashboard/module/id/page:1:9", false]);
  assert.deepEqual(read({ digest: "2841234567", blocked: true }), ["/dashboard/module/[id]", "SERVER_RENDER", "2841234567", undefined]);
  assert.deepEqual(read({ kind: "FileMissing", file: "1113.639128dd69ab748e.js", blocked: true }), ["/dashboard/module/[id]", "FILE_MISSING", "1113", undefined]);
  assert.deepEqual(read({ api: "/api/study-planner/plans/12/tasks/9", kind: "Http500" }), ["/api/study-planner/plans/[id]/tasks/[id]", "HTTP_500", undefined, undefined]);
  assert.equal(incidentOf({ page: "/dashboard/module/41", api: "/api/notes", kind: "Http504" }, AGENT)?.facts?.page, "/dashboard/module/id");
});

test("the browsers, by family and number only", () => {
  assert.equal(browserOf(AGENT), "android chrome 120");
  assert.equal(browserOf("Mozilla/5.0 (Linux; Android 9; Redmi; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/87.0.1 Mobile Safari/537.36 [FBAN/…]"), "android chrome 87");
  assert.equal(browserOf("Mozilla/5.0 (iPhone; CPU iPhone OS 15_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1"), "ios safari 15");
  assert.equal(browserOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0"), "windows firefox 128");
  assert.equal(browserOf(""), "other browser");
});

test("every page, every route and every file of the app is known to the list", () => {
  const folders: string[] = [];
  const walk = (folder: string) => {
    for (const entry of readdirSync(new URL(`../../app${folder}`, import.meta.url), { withFileTypes: true })) {
      if (entry.isDirectory()) walk(`${folder}/${entry.name}`);
      else if (/^(page|route|layout|error|loading|template)\.tsx?$/.test(entry.name)) folders.push(`${folder}/${entry.name.replace(/\.tsx?$/, "")}`);
    }
  };
  walk("");
  assert.ok(folders.length > 150);
  for (const path of folders) {
    const place = path.replace(/\/\([a-z]+\)/g, "").replace(/\/[a-z-]+$/, "") || "/";
    assert.equal(placeOf(place.replace(/\[\w+\]/g, "1b9d6bcd-bbfd")), place.replace(/\[\w+\]/g, "[id]"), path);
    if (!/\/route$/.test(path)) assert.equal(incidentOf({ page: "/", kind: "TypeError", file: `app${path}-0123456789abcdef.js`.replace("[", "%5B").replace("]", "%5D") }, AGENT)?.variant, `app${path}`.replace(/[()[\]]/g, ""), path);
  }
});

test("the app says it: every error screen and the root of every page", () => {
  for (const file of ["app/error.tsx", "app/global-error.tsx", "components/layout/RouteErrorFallback.tsx", "components/ui/LocalErrorBoundary.tsx"]) {
    assert.match(readFileSync(new URL(`../../${file}`, import.meta.url), "utf8"), /tellTrouble\(error, true\)/, file);
  }
  const layout = readFileSync(new URL("../../app/layout.tsx", import.meta.url), "utf8");
  for (const part of ["<TroubleWatch />", "EARLY_TROUBLE_SCRIPT", "data-release="]) assert.ok(layout.includes(part), part);
});
