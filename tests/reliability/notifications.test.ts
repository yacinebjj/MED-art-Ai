import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

/** public/sw.js as a phone runs it: what it puts on the lock screen for a push. */
function phone() {
  const listeners: Record<string, (event: unknown) => void> = {};
  /** One line per tag, as Android and iOS do: the same tag replaces. */
  const screen = new Map<string, string>();
  const self = {
    addEventListener: (type: string, listener: (event: unknown) => void) => (listeners[type] = listener),
    registration: {
      showNotification: (title: string, options: { body: string; tag: string }) => {
        screen.set(options.tag, `${title} ${options.body}`);
        return Promise.resolve();
      },
    },
    location: { origin: "https://app.test" },
    clients: {},
  };
  const nothing = () => Promise.resolve();
  runInContext(readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8"), createContext({ self, caches: { open: nothing, keys: async () => [], delete: nothing, match: nothing }, clients: {}, URL, fetch: nothing, setTimeout, clearTimeout, console, Response, Request, Headers }));
  return {
    screen,
    receive: (payload: object) => listeners.push({ data: { json: () => payload, text: () => JSON.stringify(payload) }, waitUntil: () => undefined }),
  };
}

test("a payment answer and a flashcard both stay on the screen", () => {
  const { screen, receive } = phone();
  receive({ title: "Paiement confirmé", body: "Ton accès est ouvert.", url: "/dashboard/billing", tag: "medart:/dashboard/billing" });
  receive({ title: "Rappel", body: "Carte 1", url: "/dashboard/study", tag: "medart-flashcard-reminder" });
  assert.equal(screen.size, 2);
});

test("cards replace one another, whatever version of the server sent them", () => {
  const { screen, receive } = phone();
  receive({ title: "Rappel", body: "Carte 1", url: "/dashboard/study" });
  receive({ title: "Rappel", body: "Carte 2", url: "/dashboard/study", tag: "medart-flashcard-reminder" });
  assert.deepEqual([...screen.values()], ["Rappel Carte 2"]);
});

test("every sender names its subject", () => {
  const dispatch = readFileSync(new URL("../../lib/push/dispatch.ts", import.meta.url), "utf8");
  assert.match(dispatch, /tag: message\.tag \?\? `medart:\$\{message\.url\}`/);
  assert.match(dispatch, /tag: "medart-flashcard-reminder"/);
});
