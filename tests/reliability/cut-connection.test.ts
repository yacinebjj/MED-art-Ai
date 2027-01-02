import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { generateExplicationInParts, type ExplicationGenerationProgress } from "@/lib/studio-explication-client";
import { readUnfinishedExplication } from "@/lib/studio-explication-resume";
import { unfinishedExplicationText } from "@/lib/translations/studio";

/**
 * A student's connection that drops while an Explication is being written: the
 * browser code for real, a network that can be cut, and a server that goes on
 * writing what it was asked, as app/api/studio/generate/explication-part does.
 * The clock is played, so that minutes of waiting take no time.
 */

const COURSE = 42;
const SECOND = 1_000;
const MINUTE = 60 * SECOND;

const store = new Map<string, string>();
const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
const browser = Object.assign(new EventTarget(), {
  localStorage: {
    get length() {
      return store.size;
    },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  },
});
Object.assign(globalThis, { window: browser, document: page });

/** What the site receives, and how it behaves. */
const site = {
  online: true,
  /** Every open answer is lost when this changes: the phone went from one network to another. */
  sockets: 0,
  /** How long the server needs to write each part. */
  parts: [] as number[],
  /** Parts whose writing was started (a paid model call), with the time they are ready. */
  written: new Map<number, number>(),
  asked: [] as string[],
  refusal: null as { status: number; error: string } | null,
  loseNext: null as string | null,
  saved: null as string | null,
};

/** Long enough for the two joints of a part not to touch. */
const partText = (index: number) => Array.from({ length: 400 }, (_, line) => `Partie ${index + 1}, ligne ${line + 1}.`).join("\n\n");
const wholeLesson = () => site.parts.map((_, index) => partText(index)).join("\n\n");

function connected<T>(answer: () => T): T {
  if (!site.online) throw new TypeError("Failed to fetch");
  return answer();
}

function writePart(index: number): Response {
  if (!site.written.has(index)) site.written.set(index, Date.now() + site.parts[index]);
  const socket = site.sockets;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const look = setInterval(() => {
        if (!site.online || socket !== site.sockets) {
          clearInterval(look);
          controller.error(new TypeError("network error"));
        } else if (Date.now() >= site.written.get(index)!) {
          clearInterval(look);
          controller.enqueue(new TextEncoder().encode(`${JSON.stringify({ type: "result", success: true, partMarkdown: partText(index) })}\n`));
          controller.close();
        }
      }, 250);
    },
  });
  return new Response(body, { status: 200 });
}

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const step = String(input).split("/").pop()!.replace("explication-", "");
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  return connected(() => {
    if (init?.method === "HEAD") return new Response(null, { status: 200 });
    site.asked.push(step === "part" ? `part ${body.partIndex}` : step);
    if (step === "start") return Response.json({ success: true, needsFinalize: true, reserved: true, totalParts: site.parts.length, sourceFingerprint: "course" });
    if (step === "part") return site.refusal ? Response.json({ success: false, error: site.refusal.error }, { status: site.refusal.status }) : writePart(body.partIndex);
    if (step === "finalize") site.saved = body.parts.join("\n\n");
    if (site.loseNext === step) {
      site.loseNext = null;
      throw new TypeError("Failed to fetch");
    }
    if (step === "stitch") return Response.json({ success: true, tail: body.tail, head: `[raccord] ${body.head}` });
    return Response.json({ success: true, data: site.saved });
  });
}) as typeof fetch;

/** Lets `ms` of the played clock go by, with everything that reacts to it. */
async function pass(ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 250) {
    mock.timers.tick(250);
    for (let turn = 0; turn < 8; turn++) await new Promise((resolve) => setImmediate(resolve));
  }
}

function cut(): void {
  site.online = false;
}
function back(): void {
  site.online = true;
  browser.dispatchEvent(new Event("online"));
}
function show(visibility: "visible" | "hidden"): void {
  page.visibilityState = visibility;
  page.dispatchEvent(new Event("visibilitychange"));
}

/** Starts a run; `seen` is what the screen was told, in order, and `end()` how it finished (null before). */
function run() {
  const seen: ExplicationGenerationProgress[] = [];
  let result: Awaited<ReturnType<typeof generateExplicationInParts>> | null = null;
  void generateExplicationInParts(COURSE, { language: "fr" }, (progress) => seen.push(progress)).then((ended) => {
    result = ended;
  });
  return { seen, end: () => result };
}
const timesAsked = (step: string) => site.asked.filter((asked) => asked === step).length;

beforeEach(() => {
  store.clear();
  Object.assign(site, { online: true, sockets: 0, parts: [20 * SECOND, 60 * SECOND, 70 * SECOND, 80 * SECOND], written: new Map(), asked: [], refusal: null, loseNext: null, saved: null });
  page.visibilityState = "visible";
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.parse("2027-01-05T10:00:00Z") });
  mock.method(console, "warn", () => {});
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

test("une coupure de 14 secondes : rien n'est perdu, rien n'est refait, et la leçon se termine toute seule", async () => {
  const { seen, end } = run();
  await pass(30 * SECOND);
  cut();
  await pass(14 * SECOND);
  const during = seen.at(-1)!;
  assert.deepEqual([during.waitingForConnection, during.completedParts, during.totalParts], [true, 1, 4]);
  assert.equal(end(), null);
  const sent = site.asked.length;
  back();
  await pass(2 * SECOND);
  assert.equal(seen.at(-1)!.waitingForConnection, false);
  await pass(60 * SECOND);
  assert.equal(end()?.success, true);
  assert.equal(site.saved?.replaceAll("[raccord] ", ""), wholeLesson());
  // The first part was never asked for again; the three others once more each, for a text the server was still writing.
  assert.equal(timesAsked("part 0"), 1);
  assert.deepEqual(site.asked.slice(sent).filter((asked) => asked.startsWith("part")), ["part 1", "part 2", "part 3"]);
  assert.equal(site.written.size, 4);
  assert.equal(timesAsked("start"), 1);
});

test("une connexion qui ne revient pas : la vraie raison est dite, les parties écrites servent à la reprise", async () => {
  const first = run();
  await pass(30 * SECOND);
  cut();
  await pass(8 * MINUTE);
  assert.equal(first.end(), null);
  await pass(2 * MINUTE);
  assert.equal(first.end()?.success, false);
  assert.match(first.end()!.error!, /^Ta connexion est coupée, j'ai mis la génération en pause\. 1\/4 partie est déjà prête et sauvegardée/);
  assert.deepEqual(readUnfinishedExplication(COURSE), { completedParts: 1, totalParts: 4, language: "fr" });

  back();
  const second = run();
  await pass(5 * SECOND);
  assert.equal(second.end()?.success, true);
  assert.equal(timesAsked("part 0"), 1);
  assert.equal(site.written.size, 4);
  assert.equal(readUnfinishedExplication(COURSE), null);
});

test("un réseau qui saute toutes les 15 secondes : la leçon arrive quand même", async () => {
  const { end } = run();
  for (let jump = 0; jump < 7; jump++) {
    await pass(15 * SECOND);
    site.sockets++;
  }
  await pass(30 * SECOND);
  assert.equal(end()?.success, true);
  assert.equal(site.written.size, 4);
});

test("le téléphone verrouillé une demi-heure : la génération repart au retour, sans accuser le service", async () => {
  const { end } = run();
  await pass(30 * SECOND);
  show("hidden");
  // A locked phone runs nothing and loses its connections.
  mock.timers.setTime(Date.now() + 30 * MINUTE);
  site.sockets++;
  await pass(SECOND);
  show("visible");
  await pass(20 * SECOND);
  assert.equal(end()?.success, true);
});

test("un service vraiment saturé n'est pas pris pour une coupure : sa réponse est dite telle quelle", async () => {
  site.refusal = { status: 503, error: "Le service est saturé" };
  const { end, seen } = run();
  await pass(12 * MINUTE);
  assert.match(end()!.error!, /saturé/);
  assert.doesNotMatch(end()!.error!, /connexion/);
  assert.ok(seen.every(({ waitingForConnection }) => !waitingForConnection));
});

test("la réponse de l'enregistrement perdue en route : il est redemandé, jamais deux leçons", async () => {
  site.loseNext = "finalize";
  const { end } = run();
  await pass(95 * SECOND);
  assert.equal(end()?.success, true);
  assert.equal(timesAsked("finalize"), 2);
  assert.equal(timesAsked("start"), 1);
  assert.equal(timesAsked("abandon"), 0);
});

test("un raccord perdu en route est redemandé une fois", async () => {
  site.loseNext = "stitch";
  const { end } = run();
  await pass(95 * SECOND);
  assert.equal(end()?.success, true);
  assert.equal(timesAsked("stitch"), 4);
  assert.equal(site.saved!.match(/\[raccord\]/g)!.length, 3);
});

test("ce que l'étudiant lit : combien de parties sont sauvegardées, et ce qui va se passer", () => {
  const said = (completedParts: number, waiting: boolean, language: "fr" | "en") => unfinishedExplicationText({ completedParts, totalParts: 4, waiting }, language);
  assert.equal(said(0, true, "fr"), "Ta connexion est coupée. Je continue dès qu'elle revient.");
  assert.equal(said(1, true, "fr"), "Ta connexion est coupée : 1 partie sur 4 est sauvegardée. Je continue dès qu'elle revient.");
  assert.equal(said(3, true, "fr"), "Ta connexion est coupée : 3 parties sur 4 sont sauvegardées. Je continue dès qu'elle revient.");
  assert.equal(said(1, false, "fr"), "1 partie sur 4 sauvegardée : appuie pour continuer");
  assert.equal(said(2, true, "en"), "Your connection dropped: 2 of 4 parts are saved. I'll carry on as soon as it's back.");
  assert.equal(said(2, false, "en"), "2 of 4 parts saved: tap to continue");
});
