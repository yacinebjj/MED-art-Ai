import "./request.mjs";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";

type Answer = { data: { user: { id: string } | null }; error: Error | null };
const play = (globalThis as unknown as { requestPlay: { cookies: Map<string, string>; written: { name: string; value: string; maxAge?: number }[]; getUser: () => Promise<Answer> } }).requestPlay;
let answers: Answer[] = [];
let asked = 0;
play.getUser = async () => {
  asked++;
  return answers.length > 1 ? answers.shift()! : answers[0];
};
// The app's own check: by its relative path, the alias gives the tests' stand-in.
const check = import("../../lib/supabase/session-server");
const signedIn = async () => (await check).getAuthenticatedUser();

const nobody = (error: Error): Answer => ({ data: { user: null }, error });
const down = nobody(new AuthRetryableFetchError("fetch failed", 0));
let visit = 0;
beforeEach(() => {
  // Another browser each time: a success is remembered 30 seconds.
  play.cookies = new Map([["sb-demo-auth-token", `visit-${++visit}`]]);
  play.written = [];
  asked = 0;
});

test("the sign-in service is down: refused, told why, and the session is kept", async () => {
  answers = [down];
  assert.equal(await signedIn(), null);
  assert.equal(asked, 2, "one retry");
  assert.deepEqual(play.written, [{ name: "medart-auth-outage", value: "1", maxAge: 15 }]);
});

test("an overloaded service is an outage too, for each of the requests that wait together", async () => {
  answers = [nobody(new AuthApiError("Too many requests", 429, "over_request_rate_limit"))];
  assert.deepEqual(await Promise.all([signedIn(), signedIn()]), [null, null]);
  assert.equal(asked, 2, "one check for both");
  assert.equal(play.written.filter(({ name }) => name === "medart-auth-outage").length, 2);
});

test("a cut of an instant changes nothing for the student", async () => {
  answers = [down, { data: { user: { id: "student" } }, error: null }];
  assert.equal((await signedIn())?.id, "student");
  assert.deepEqual(play.written, []);
});

test("a session that is really over still ends, without any talk of an outage", async () => {
  answers = [nobody(new AuthApiError("User from sub claim in JWT does not exist", 403, "user_not_found"))];
  assert.equal(await signedIn(), null);
  assert.deepEqual(play.written, [{ name: "sb-demo-auth-token", value: "", maxAge: 0 }]);
  play.written = [];
  answers = [nobody(new AuthApiError("invalid JWT", 401, "bad_jwt"))];
  assert.equal(await signedIn(), null);
  assert.deepEqual(play.written, []);
});

test("on the sign-in form, an outage is said in plain words, never as the library sums it up", async () => {
  const { translateAuthError } = await import("../../lib/auth");
  const plain = /^Le service de connexion ne répond pas pour le moment\. Ton compte n'a rien/;
  for (const raw of ["{}", "", "Unexpected token '<', \"<html>\" is not valid JSON", "JSON Parse error: Unrecognized token '<'", "The string did not match the expected pattern."]) {
    assert.match(translateAuthError(raw), plain, raw);
  }
  assert.equal(translateAuthError("Invalid login credentials"), "E-mail ou mot de passe incorrect.");
  assert.match(translateAuthError("Failed to fetch"), /vérifie ta connexion Internet/);
});

test("in the page: tried again once, then a plain sentence instead of « signed out »", async () => {
  const sent: string[] = [];
  const events: string[] = [];
  let statuses: number[] = [];
  const page = Object.assign(new EventTarget(), {
    location: { href: "https://site.test/dashboard", origin: "https://site.test" },
    localStorage: { getItem: () => "fr" },
    fetch: async (input: string) => (sent.push(input), new Response("{}", { status: statuses.length > 1 ? statuses.shift() : statuses[0] })),
  });
  page.dispatchEvent = (event: Event) => (events.push(event.type), true);
  const document = { cookie: "medart-auth-outage=1" };
  const random = Math.random;
  Math.random = () => 0;
  Object.assign(globalThis, { window: page, document });
  try {
    await import("@/components/billing/PaywallProvider");

    statuses = [401];
    const refused = await page.fetch("/api/courses");
    assert.equal(refused.status, 503);
    assert.match(((await refused.json()) as { error: string }).error, /Tu es toujours connecté/);
    assert.equal(sent.length, 2);

    sent.length = 0;
    statuses = [401, 200];
    assert.equal((await page.fetch("/api/courses")).status, 200);
    assert.equal(sent.length, 2);
    assert.deepEqual(events, [], "nothing told the page that the student is signed out");

    // A real « signed out » goes through at once, as before.
    sent.length = 0;
    document.cookie = "";
    statuses = [401];
    assert.equal((await page.fetch("/api/courses")).status, 401);
    assert.equal(sent.length, 1);
    assert.equal(events.length, 1);
  } finally {
    Math.random = random;
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
  }
});
