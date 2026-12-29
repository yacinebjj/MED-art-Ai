import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BACKUP_PACE, BACKUP_RATE, Pico, spelled, type BackupLang } from "@/lib/voice/backup/pico";
import { wavFile } from "@/lib/voice/backup/wav";

/** The backup voice itself: the two files the students' browsers fetch. */

const file = (lang: BackupLang) => readFileSync(`lib/voice/backup/${lang}.wasm`);
const loud = (pcm: Int16Array) => Math.sqrt(pcm.reduce((sum, x) => sum + x * x, 0) / pcm.length);
const TEXTS: Record<BackupLang, string> = {
  fr: "Le débit cardiaque dépend de la précharge, de la contractilité et de la postcharge : si l'un baisse, les autres compensent.",
  en: "Cardiac output depends on preload, contractility and afterload: when one of them falls, the others make up for it.",
};

for (const lang of ["fr", "en"] as const) {
  test(`${lang} : une phrase de cours est dite, au rythme d'un professeur, sans blanc autour`, async () => {
    const pico = await Pico.open(file(lang), lang);
    const pcm = pico.say(TEXTS[lang]);
    const seconds = pcm.length / BACKUP_RATE;
    const pace = TEXTS[lang].length / seconds;
    assert.ok(pace > BACKUP_PACE[lang] * 0.75 && pace < BACKUP_PACE[lang] * 1.25, `${pace} characters a second`);
    assert.ok(loud(pcm) > 3000, "as loud as a phone's own voice");
    assert.ok(loud(pcm.slice(0, BACKUP_RATE * 0.25)) > 300, "starts at once");
    assert.ok(loud(pcm.slice(-BACKUP_RATE * 0.25)) > 100, "ends with its last word");
    assert.ok(pico.say(TEXTS[lang], 0.8).length > pcm.length * 1.1, "slower when asked");
  });

  test(`${lang} : aucun texte ne la casse, et elle parle encore ensuite`, async () => {
    const pico = await Pico.open(file(lang), lang);
    for (const text of ["", "   ", "…", "قلب المريض", "🫀", "\u0000\u0001", "<speed level=\"9\">", "&amp; <break/>", "—"]) pico.say(text);
    assert.equal(pico.say("قلب").length, 0);
    // Longer than its memory: refused, never half said.
    assert.throws(() => pico.say("a".repeat(9000)));
    assert.ok(pico.say(TEXTS[lang]).length > BACKUP_RATE);
  });
}

test("ce qu'elle lirait de travers lui est écrit autrement", () => {
  assert.equal(spelled("Le cœur d’un œdème « aigu »…", "fr"), "Le coeur d'un oedème aigu .");
  assert.equal(spelled("Le CO₂ s'accumule", "fr"), "Le CO deux s'accumule");
  assert.equal(spelled("le pH baisse à 7,35", "fr"), "le P H baisse à 7,35");
  assert.equal(spelled("ST elevation in leads V2 and V3", "en"), "S T elevation in leads V2 and V3");
  assert.equal(spelled("<speed level=\"400\">vite</speed>", "fr"), "speed level= 400 vite /speed");
});

test("le fichier son est un WAV 16 bits mono, lu par tous les navigateurs", () => {
  const view = new DataView(wavFile(Int16Array.of(0, 1000, -1000), BACKUP_RATE));
  const ascii = (at: number) => String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)));
  assert.deepEqual([ascii(0), ascii(8), ascii(12), ascii(36)], ["RIFF", "WAVE", "fmt ", "data"]);
  assert.deepEqual([view.getUint32(4, true), view.getUint16(20, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint32(28, true), view.getUint16(34, true), view.getUint32(40, true)], [42, 1, 1, 16000, 32000, 16, 6]);
  assert.deepEqual([0, 1, 2].map((i) => view.getInt16(44 + i * 2, true)), [0, 1000, -1000]);
});
