import assert from "node:assert/strict";
import { test } from "node:test";
import { ARABIC, ENGLISH, ENGLISH_TEXT, FRENCH, Lesson, TEXT, sentences, speech, visit, voice, world } from "./lesson";
import { filesOpen } from "./world";

/** The board is never silent without a reason the student can see: every way a voice fails, and what is heard then. */

const ALL = sentences(TEXT);
const HARD = { timeout: 60_000 };

/** The whole lesson was heard: each sentence once, in order, one voice at a time. */
function heardOnce(texts = world.texts(), expected = ALL): void {
  assert.deepEqual(texts, expected);
  assert.deepEqual(world.overlaps(), []);
}

test("la voix de l'appareil marche : elle lit tout, rien n'est téléchargé", HARD, async () => {
  for (const engine of ["reads", "streams"] as const) {
    visit([FRENCH, ENGLISH], engine);
    const lesson = new Lesson();
    lesson.start(TEXT);
    await lesson.finish();
    heardOnce(world.texts("device"));
    assert.deepEqual(world.downloads, []);
    assert.deepEqual(lesson.problems, [null]);
    lesson.close();
  }
});

for (const [name, engine, wait] of [
  ["listée mais qui ne démarre jamais", "mute", 5],
  ["listée mais pas installée (tablette Android) : finie sans avoir parlé", "instant", 1],
  ["en erreur", "error", 1],
] as const) {
  test(`voix française ${name} : la voix de secours dit la même phrase, puis toute la leçon`, HARD, async () => {
    visit([FRENCH, ENGLISH], engine);
    const lesson = new Lesson();
    lesson.start(TEXT);
    assert.ok((await lesson.run(10, () => world.heard.length > 0)) < wait, "heard soon");
    await lesson.finish();
    heardOnce(world.texts("backup"));
    assert.deepEqual(world.downloads, ["fr.wasm"]);
    // The next lesson of the visit does not wait for that voice again.
    lesson.close();
    const next = new Lesson();
    next.start(TEXT);
    assert.ok((await next.run(10, () => world.heard.length > ALL.length)) < 0.5);
    next.close();
  });
}

test("voix qui annonce sa fin tout de suite et parle encore : elle est arrêtée, jamais deux voix à la fois", HARD, async () => {
  visit([FRENCH, ENGLISH], "early");
  const lesson = new Lesson();
  lesson.start(TEXT);
  await lesson.finish();
  heardOnce(world.texts("backup"));
  lesson.close();
});

test("aucune synthèse vocale (navigateur intégré), ou aucune voix française : la voix de secours lit dès la première phrase", HARD, async () => {
  for (const voices of [null, [ENGLISH, ARABIC]]) {
    visit(voices);
    const lesson = new Lesson();
    // Fetched as soon as the lesson says its language: ready when it starts.
    await lesson.run(1);
    assert.deepEqual(world.downloads, ["fr.wasm"]);
    lesson.start(TEXT);
    assert.ok((await lesson.run(5, () => world.heard.length > 0)) < 0.3);
    await lesson.finish();
    heardOnce(world.texts("backup"));
    assert.equal(world.elements.length, 1, "one <audio> for the whole visit");
    lesson.close();
  }
});

test("Chrome donne sa liste de voix après coup : sans français dedans, la voix de secours est prête", HARD, async () => {
  visit([]);
  const lesson = new Lesson();
  await lesson.run(0.5);
  assert.deepEqual(world.downloads, []);
  speech.load([ENGLISH]);
  await lesson.run(0.5);
  assert.deepEqual(world.downloads, ["fr.wasm"]);
  lesson.close();
});

test("voix en ligne sans connexion : une voix installée passe avant la voix de secours", HARD, async () => {
  visit([voice("Google français", "fr-FR", false), FRENCH]);
  world.voices.set("Google français", "error");
  const lesson = new Lesson();
  lesson.start(TEXT);
  await lesson.finish();
  heardOnce(world.texts("device"));
  assert.deepEqual(world.downloads, []);
  lesson.close();
});

test("une lecture coupée par autre chose sur la page est reprise par la même voix", HARD, async () => {
  visit([FRENCH]);
  const lesson = new Lesson();
  lesson.start(TEXT);
  await lesson.run(1);
  speech.cancel();
  await lesson.finish();
  assert.deepEqual(world.texts("device"), [ALL[0], ...ALL]);
  assert.deepEqual(world.overlaps(), []);
  assert.deepEqual(world.downloads, []);
  lesson.close();
});

test("une voix qui ne finit jamais ses phrases : la voix de secours prend la suite, sans trou", HARD, async () => {
  visit([FRENCH], "endless");
  const lesson = new Lesson();
  lesson.start(TEXT);
  await lesson.finish();
  assert.deepEqual(world.texts("device"), ALL.slice(0, 2));
  assert.deepEqual(world.texts("backup"), ALL.slice(2));
  assert.deepEqual(world.overlaps(), []);
  lesson.close();
});

test("iPhone, iPad : la réponse arrive hors d'un tap et le son est refusé → « Activer le son », puis tout est dit", HARD, async () => {
  visit([FRENCH], "locked");
  world.audioRefused = true;
  const lesson = new Lesson();
  lesson.say(TEXT);
  await lesson.run(3);
  assert.deepEqual(world.texts(), []);
  assert.equal(lesson.problems.at(-1), "blocked");
  const before = lesson.caption;
  await lesson.run(3);
  assert.notEqual(lesson.caption, before, "the captions go on meanwhile");
  world.audioRefused = false;
  lesson.tap(() => lesson.narr.again());
  await lesson.finish();
  assert.equal(lesson.problems.at(-1), null);
  heardOnce(world.texts("device"), ALL.slice(ALL.indexOf(world.texts()[0])));
  lesson.close();
});

test("le navigateur laisse play() sans réponse : jamais plus de quelques secondes sans le dire", HARD, async () => {
  visit(null);
  const lesson = new Lesson();
  await lesson.run(1);
  world.audioStuck = true;
  lesson.start(TEXT);
  assert.ok((await lesson.run(20, () => lesson.problems.at(-1) === "blocked")) < 6);
  await lesson.finish();
  // The next passage does not freeze again: it waits for a tap.
  const from = world.now;
  lesson.say(TEXT);
  await lesson.finish();
  const alone = world.now - from;
  assert.ok(alone > 6 && alone < 14, `${alone} s: the captions keep the lesson's pace`);
  lesson.close();
});

test("connexion lente : les sous-titres continuent, et la voix les rejoint dès qu'elle est là", HARD, async () => {
  visit(null);
  Object.assign(world, { network: "slow", download: 9 });
  const lesson = new Lesson();
  lesson.start(TEXT);
  assert.equal(lesson.problems.at(-1), "loading");
  await lesson.finish();
  assert.ok(world.texts().length > 0 && world.texts().length < ALL.length);
  heardOnce(world.texts(), ALL.slice(-world.texts().length));
  assert.equal(lesson.problems.at(-1), null);
  assert.deepEqual(world.downloads, ["fr.wasm"]);
  lesson.close();
});

test("hors ligne : la leçon le dit, continue en sous-titres, et parle dès le retour du réseau", HARD, async () => {
  visit(null);
  world.network = "none";
  const lesson = new Lesson();
  lesson.start(TEXT);
  await lesson.finish();
  assert.deepEqual(world.texts(), []);
  assert.equal(lesson.problems.at(-1), "failed");
  world.network = "fast";
  lesson.start(TEXT);
  await lesson.finish();
  heardOnce();
  assert.equal(lesson.problems.at(-1), null);
  lesson.close();
});

test("leçon en arabe : sa voix la lit ; sans elle, le tableau le dit et ne se fige pas à chaque passage", HARD, async () => {
  const text = "القلب مضخة. عندما يضعف ينخفض النتاج القلبي.";
  visit([ARABIC, FRENCH]);
  const heard = new Lesson("ar");
  heard.start(text);
  await heard.finish();
  assert.deepEqual(world.texts("device"), sentences(text, "ar"));
  heard.close();

  visit([FRENCH]);
  const none = new Lesson("ar");
  none.start(text);
  await none.finish();
  assert.deepEqual(world.texts(), []);
  assert.deepEqual(none.problems, ["none"]);
  assert.deepEqual(world.downloads, [], "no backup voice speaks Arabic");
  none.close();

  visit([ARABIC], "mute");
  const mute = new Lesson("ar");
  mute.start(text);
  await mute.finish();
  assert.equal(mute.problems.at(-1), "none");
  mute.say(text);
  assert.ok((await mute.finish()) < 6, "not waited for again");
  mute.close();
});

test("pause et reprise : silence pendant la pause, la phrase est redite, avec les deux voix", HARD, async () => {
  for (const by of ["device", "backup"] as const) {
    visit(by === "device" ? [FRENCH] : null);
    const lesson = new Lesson();
    lesson.start(TEXT);
    await lesson.run(3, () => world.heard.length === 2);
    lesson.pause();
    const at = world.now;
    await lesson.run(5);
    assert.ok(world.heard.every((h) => h.to <= at + 0.05), "silent during the pause");
    lesson.resume();
    await lesson.finish();
    const texts = world.texts(by);
    assert.deepEqual(texts.slice(-ALL.length), ALL.slice(-texts.length));
    assert.equal(new Set(texts).size, ALL.length, "nothing was skipped");
    assert.deepEqual(world.overlaps(), []);
    lesson.close();
  }
});

test("un appel ou un casque débranché coupe le son : la leçon attend, puis redit la phrase", HARD, async () => {
  visit(null);
  const lesson = new Lesson();
  lesson.start(TEXT);
  await lesson.run(3, () => world.heard.length === 2);
  await lesson.run(0.5);
  world.elements[0].interrupt();
  assert.equal(lesson.held, 1);
  assert.equal(world.elements[0].src, "", "the lock screen cannot start it again without the lesson");
  await lesson.run(3);
  assert.equal(world.heard.length, 2);
  lesson.resume();
  await lesson.finish();
  heardOnce(world.texts(), [ALL[0], ALL[1], ...ALL.slice(1)]);
  lesson.close();
});

test("« Pas de son ? » : la phrase est redite par la voix de secours, et ce choix est retenu", HARD, async () => {
  visit([FRENCH]);
  const lesson = new Lesson();
  lesson.start(TEXT);
  await lesson.run(1);
  assert.equal(lesson.voice.other(), "backup");
  lesson.tap(() => {
    assert.equal(lesson.voice.change("backup"), true);
    lesson.voice.unlock();
    lesson.narr.again();
  });
  await lesson.finish();
  assert.deepEqual(world.texts("backup"), ALL);
  assert.deepEqual(world.overlaps(), []);
  lesson.close();
  // The next lesson, and back to the device's voice.
  const next = new Lesson();
  assert.equal(next.voice.reader(), "backup");
  assert.equal(next.voice.other(), "device");
  next.voice.change("device");
  assert.equal(new Lesson().voice.reader(), "device");
  next.close();
});

test("couper puis remettre la voix, passer un passage, fermer : plus aucun son ne reste", HARD, async () => {
  for (const voices of [[FRENCH], null]) {
    visit(voices);
    const lesson = new Lesson();
    lesson.start(TEXT);
    await lesson.run(3, () => world.heard.length === 1);
    await lesson.run(0.4);
    lesson.voice.enabled = false;
    lesson.narr.mute(true);
    let at = world.now;
    await lesson.run(1);
    assert.equal(world.heard.length, 1);
    assert.ok(world.heard[0].to <= at + 0.05);
    lesson.voice.enabled = true;
    lesson.tap(() => lesson.narr.mute(false));
    await lesson.run(3, () => world.heard.length === 2);
    await lesson.run(0.4);
    lesson.close();
    at = world.now;
    await lesson.run(3);
    assert.ok(world.heard.every((h) => h.to <= at + 0.05), "silent once closed");
    assert.equal(world.heard.length, 2);
  }
  // Only the silent file that unlocks the player is kept.
  assert.ok(filesOpen() <= 1, `${filesOpen()} sound files left`);
});

test("plusieurs réponses à la suite, dans deux langues : chacune par sa voix, sans coupure ni superposition", HARD, async () => {
  for (const voices of [[FRENCH, ENGLISH], [FRENCH], null]) {
    visit(voices);
    const lesson = new Lesson();
    lesson.start(TEXT);
    await lesson.run(3, () => world.heard.length === 1);
    await lesson.run(0.5);
    // A question: the lesson is held, two answers follow one another, then it goes on.
    const first = lesson.narr;
    first.pause();
    lesson.voice.speakIn("en");
    lesson.say(ENGLISH_TEXT);
    await lesson.finish();
    lesson.voice.speakIn(null);
    lesson.say("Bonne question. Voici la suite.");
    await lesson.finish();
    lesson.host.current = first;
    first.resume();
    await lesson.finish();
    assert.deepEqual(world.texts(), [ALL[0], ...sentences(ENGLISH_TEXT, "en"), ...sentences("Bonne question. Voici la suite."), ...ALL]);
    assert.deepEqual(world.overlaps(), []);
    const english = world.heard.filter((h) => sentences(ENGLISH_TEXT, "en").includes(h.text)).map((h) => h.by);
    assert.deepEqual(new Set(english), new Set([voices?.includes(ENGLISH) ? "device" : "backup"]));
    lesson.close();
  }
});
