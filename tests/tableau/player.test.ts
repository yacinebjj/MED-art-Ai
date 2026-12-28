import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { allowSound, playSound, releaseSound, type StopReason } from "@/lib/voice/backup/player";
import { BACKUP_RATE } from "@/lib/voice/backup/pico";
import { wavFile } from "@/lib/voice/backup/wav";
import { world } from "./world";

/** The one <audio> of the page, from the first refusal to the last lesson: these tests follow one another, as a visit does. */

const sound = (seconds: number) => URL.createObjectURL(new Blob([wavFile(new Int16Array(seconds * BACKUP_RATE), BACKUP_RATE)]));
const run = async (seconds: number) => {
  for (const until = world.now + seconds; world.now < until; ) await world.tick(1 / 30);
};
function play(seconds = 1) {
  const log: string[] = [];
  const playing = playSound(sound(seconds), { started: () => log.push("started"), ended: () => log.push("ended"), stopped: (reason: StopReason) => log.push(reason) });
  return { log, playing };
}

test("avant tout tap, un téléphone refuse : c'est dit, jamais tu", async () => {
  const { log } = play();
  await run(0.2);
  assert.deepEqual(log, ["blocked"]);
});

test("dans le tap, le lecteur est débloqué tout de suite, avant toute attente", async () => {
  const [audio] = world.elements;
  audio.calls.length = 0;
  world.tap(() => {
    allowSound();
    // Nothing was awaited: it is done before the tap ends.
    assert.deepEqual(audio.calls.map(({ what, tap }) => [what, tap]), [["load", true]]);
  });
  const { log } = play();
  await run(1.5);
  assert.deepEqual(log, ["started", "ended"], "then it plays outside a tap");
  assert.deepEqual([audio.attributes.get("playsinline"), audio.attributes.get("webkit-playsinline"), audio.preload], ["", "", "auto"]);
});

test("quand la voix de secours va parler, le tap joue vraiment un son (silencieux)", async () => {
  const [audio] = world.elements;
  audio.calls.length = 0;
  world.tap(() => {
    allowSound(true);
    assert.deepEqual(audio.calls.map(({ what, tap }) => [what, tap]), [["play", true]]);
  });
  // The voice takes over at once: the silent file is dropped without a word.
  const { log } = play();
  await run(1.5);
  assert.deepEqual(log, ["started", "ended"]);
});

test("deux phrases : l'une remplace l'autre, et les événements en retard de la première ne comptent pas", async () => {
  const first = play(3);
  await run(0.5);
  assert.ok(first.playing.at > 0.3);
  const second = play(1);
  await run(1.5);
  assert.deepEqual(first.log, ["started"]);
  assert.deepEqual(second.log, ["started", "ended"]);
  assert.equal(first.playing.at, 0);
  first.playing.stop();
  assert.deepEqual(second.log, ["started", "ended"]);
});

test("un tap pendant une phrase ne la coupe pas", async () => {
  const { log } = play(1);
  await run(0.3);
  world.tap(() => {
    allowSound(true);
    allowSound();
  });
  await run(1);
  assert.deepEqual(log, ["started", "ended"]);
});

test("arrêtée par la leçon : silence, sans événement ; coupée par l'appareil : c'est dit", async () => {
  const mine = play(2);
  await run(0.3);
  mine.playing.stop();
  await run(0.5);
  assert.deepEqual(mine.log, ["started"]);
  assert.equal(world.elements[0].paused, true);
  const call = play(2);
  await run(0.3);
  world.elements[0].interrupt();
  await run(0.5);
  assert.deepEqual(call.log, ["started", "held"]);
});

test("un fichier illisible est signalé une fois", async () => {
  const { log } = play(2);
  world.elements[0].onerror?.();
  await run(0.5);
  assert.deepEqual(log, ["failed"]);
});

test("fermeture : plus de son, l'élément est gardé pour la leçon suivante, et il n'y en a toujours qu'un", async () => {
  const { log } = play(2);
  await run(0.3);
  releaseSound();
  await run(0.5);
  assert.deepEqual(log, ["started"]);
  assert.equal(world.elements[0].src, "");
  const next = play();
  await run(1.5);
  assert.deepEqual(next.log, ["started", "ended"], "what the taps allowed still holds");
  assert.equal(world.elements.length, 1);
});

test("chaque tap qui mène à une réponse lue débloque le son avant la requête", () => {
  const launcher = readFileSync("components/tableau/useTableauLauncher.tsx", "utf8");
  for (const request of ["TableauSession.start(request", "TableauSession.replay(key"]) {
    const before = launcher.slice(0, launcher.indexOf(request));
    const tap = before.slice(before.lastIndexOf("useCallback("));
    assert.match(tap, /allowSound\(\);/);
    assert.doesNotMatch(tap, /await/);
  }
  const overlay = readFileSync("components/tableau/TableauOverlay.tsx", "utf8");
  const submit = overlay.slice(overlay.indexOf("const onAskSubmit"), overlay.indexOf("void askQuestion(text);", overlay.indexOf("const onAskSubmit")));
  assert.match(submit, /allowSound\(\)/);
  const mic = overlay.slice(overlay.indexOf('if (mic === "recording")'), overlay.indexOf("micRef.current?.stop()"));
  assert.match(mic, /allowSound\(\)/);
});
