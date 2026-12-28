import { answers, calls, down, files, resetCloud, routes, tables, texts, units } from "./cloud";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { POST as finalize } from "@/app/api/studio/generate/explication-finalize/route";
import { POST as part } from "@/app/api/studio/generate/explication-part/route";
import { POST as start } from "@/app/api/studio/generate/explication-start/route";
import { POST as stitch } from "@/app/api/studio/generate/explication-stitch/route";
import { GET as readPictures, POST as drawPictures } from "@/app/api/studio/explication/images/route";
import { useLessonPictures, type LessonPictures } from "@/lib/explication-pictures/client";
import { generateExplicationInParts } from "@/lib/studio-explication-client";
import { COURSE } from "./fixtures";
import type { Request as Asked } from "./plan-model";
import { session } from "./session";

/** The student's click, from end to end: the browser code, the real routes, the models imitated. */

Object.assign(routes, {
  "/api/studio/generate/explication-start": start,
  "/api/studio/generate/explication-part": part,
  "/api/studio/generate/explication-stitch": stitch,
  "/api/studio/generate/explication-finalize": finalize,
  "/api/studio/explication/images": (request: Request) => (request.method === "GET" ? readPictures(request) : drawPictures(request)),
});

const STORY = [
  "Tout commence dans un tissu tranquille où une bactérie vient d'entrer. Les cellules de garde la touchent, la reconnaissent et donnent aussitôt l'alerte autour d'elles, parce que chaque minute perdue laisse à l'intrus le temps de se multiplier.",
  "Cette alerte passe dans le sang et voyage jusqu'au foie. Le foie change alors de travail : il fabrique des protéines de défense, et ces protéines rendent le sang plus épais, ce qui colle les globules rouges les uns aux autres.",
  "Chez le patient, la température monte, la fatigue s'installe et l'endroit touché devient rouge, chaud et douloureux. Le médecin demande une prise de sang, et il y lit la réponse du foie : la vitesse à laquelle les globules rouges tombent est plus grande.",
  "Il cherche alors la cause, la traite, et surveille la chute de ces protéines : quand elles redescendent, il sait que le feu s'éteint et que le tissu peut enfin se réparer.",
].join("\n\n");

const isStory = ({ system }: Asked) => system.startsWith("Tu es le professeur de médecine que tout étudiant");
const isPart = ({ system }: Asked) => /PARTIE \d+\/\d+|rédigé d'un seul tenant/.test(system);
const partNumber = ({ system }: Asked) => Number(/PARTIE (\d+)\/\d+/.exec(system)?.[1] ?? 1);

let count = 0;
/** What the writer gives for a part: enough blocks for the pictures, and every figure of its course extract. */
const chapters = (request: Asked) => {
  const n = partNumber(request);
  const figures = Array.from(new Set(request.user.match(/\d+(?:[.,]\d+)?/g) ?? [])).join(", ");
  return Array.from({ length: 4 }, (_, i) =>
    [
      `## ${n}.${i + 1} Chapitre ${i + 1} de la partie ${n}`,
      ...Array.from({ length: 4 }, (_, k) => `Au temps ${k + 1} du chapitre ${i + 1} de la partie ${n}, le tissu enflammé laisse passer un liquide riche en protéines et la suite en découle directement.`),
      i === 3 ? `Les valeurs du cours, toutes reprises ici : ${figures}.` : "",
    ].join("\n\n")
  ).join("\n\n");
};
const teacher = (story: string) => (request: Asked) => (isStory(request) ? story : JSON.stringify({ explication: chapters(request) }));

/** A two-part course: CRP and VS come back in the second one. */
const longCourse = (seed: number) =>
  Array.from({ length: 90 }, (_, i) => `Paragraphe ${i + 1} du cours ${seed} : la CRP est élevée et la VS est accélérée au jour ${i + 1}, car le fibrinogène colle les hématies entre elles.`).join("\n\n");

function student(rawText: string): number {
  count += 1;
  const id = `00000000-0000-4000-a000-${String(count).padStart(12, "0")}`;
  tables.set("studio_courses", [...(tables.get("studio_courses") ?? []), { id: 500 + count, user_id: id, raw_text: rawText, title: "Cours", explication: null, curriculum_module_id: null, explication_reservation_pending: false }]);
  session.userId = id;
  return 500 + count;
}
const saved = (course: number) => tables.get("studio_courses")!.find(({ id }) => id === course)!.explication as string;
const used = () => units.get(session.userId!) ?? 0;

async function generate(course: number): Promise<string> {
  const result = await generateExplicationInParts(course);
  assert.equal(result.success, true, "error" in result ? String(result.error) : "");
  const text = (result as unknown as { data: string }).data;
  assert.equal(text, saved(course));
  return text;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** What the reader of this lesson would show at its first rendering. */
function shown(course: number, lesson: string): LessonPictures {
  let view: LessonPictures | null = null;
  renderToStaticMarkup(createElement(() => ((view = useLessonPictures(course, lesson)), null)));
  return view!;
}
async function settled(course: number, lesson: string): Promise<LessonPictures> {
  for (let i = 0; i < 400 && (i < 3 || shown(course, lesson).drawing); i += 1) await pause(20);
  return shown(course, lesson);
}

/** The Explications any other student with the same course would be given. */
const sharedLessons = () => (tables.get("studio_content_cache") ?? []).length;

beforeEach(() => {
  resetCloud();
  tables.delete("studio_content_cache");
  answers.text = [teacher(STORY)];
});

test("un clic : l'histoire ouvre la leçon, le texte est livré, ses 20 images arrivent ensuite, une unité comptée", async () => {
  const course = student(longCourse(101));
  const lesson = await generate(course);
  assert.ok(lesson.startsWith(`## Le film du cours\n\n${STORY}\n\n## 1.1 `));
  assert.match(lesson, /## 2\.4 /);
  assert.equal(lesson.split("## Le film du cours").length, 2);
  assert.doesNotMatch(lesson, /IMG_/);
  assert.equal(used(), 1);

  const { pictures } = await settled(course, lesson);
  assert.deepEqual(pictures.map(({ n }) => n), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.ok(pictures.every(({ at }) => at > lesson.indexOf("## 1.1 ")));
  assert.equal(calls.images, 1);
  assert.equal(used(), 1);

  // The second part is told what the first one has already explained.
  const second = texts.find((request) => isPart(request) && partNumber(request) === 2)!;
  assert.ok(second.system.includes("TERMES DÉJÀ EXPLIQUÉS PLUS HAUT DANS LE DOCUMENT : CRP, VS, fibrinogène."));
  assert.ok(texts.filter((request) => isPart(request) && partNumber(request) === 1).every(({ system }) => !system.includes("TERMES DÉJÀ EXPLIQUÉS")));
});

test("le même cours chez un autre étudiant : la même leçon et les mêmes images, sans aucun appel", async () => {
  const first = student(longCourse(102));
  const lesson = await generate(first);
  await settled(first, lesson);
  assert.equal(calls.images, 1);
  assert.equal(sharedLessons(), 1);
  const before = [texts.length, calls.images, calls.checks];
  const second = student(longCourse(102));
  assert.equal(await generate(second), lesson);
  assert.equal((await settled(second, lesson)).pictures.length, 20);
  assert.deepEqual([texts.length, calls.images, calls.checks], before);
});

test("pas d'histoire exploitable : la leçon est livrée sans elle, et rien n'est partagé", async () => {
  answers.text = [teacher("# Titre\n\n- une liste\n- à la place d'une histoire")];
  const course = student(longCourse(103));
  const lesson = await generate(course);
  assert.ok(lesson.startsWith("## 1.1 "));
  assert.equal(texts.filter(isStory).length, 2);
  assert.equal(used(), 1);
  assert.equal(sharedLessons(), 0);
  // The next student with this course gets another try at the story: its parts are not written again.
  const parts = texts.filter(isPart).length;
  answers.text = [teacher(STORY)];
  assert.ok((await generate(student(longCourse(103)))).startsWith("## Le film du cours"));
  assert.equal(texts.filter(isPart).length, parts);
});

test("Muse Image, le contrôle ou le stockage en panne : la leçon est livrée pareil, sans marqueur ni attente", async () => {
  down.images = 500;
  const course = student(longCourse(104));
  const lesson = await generate(course);
  const view = await settled(course, lesson);
  assert.deepEqual([view.pictures.length, view.drawing], [0, false]);
  assert.doesNotMatch(lesson, /IMG_/);
  assert.equal(calls.images, 1);
  assert.equal(used(), 1);

  // The storage does not answer at all.
  resetCloud();
  answers.text = [teacher(STORY)];
  const reached = globalThis.fetch;
  globalThis.fetch = (input, init) => (String(input instanceof Request ? input.url : input).includes("/storage/v1/") ? Promise.resolve(new Response("{}", { status: 503 })) : reached(input, init));
  try {
    const other = student(longCourse(105));
    const text = await generate(other);
    assert.ok(text.startsWith("## Le film du cours"));
    assert.equal((await settled(other, text)).pictures.length, 0);
    assert.equal(calls.images, 0);
  } finally {
    globalThis.fetch = reached;
  }
});

test("cours court, écrit d'un seul tenant : l'histoire se place sous le titre", async () => {
  answers.text = [(request) => (isStory(request) ? STORY : JSON.stringify({ explication: `# Le syndrome inflammatoire\n\n*Un sous-titre.*\n\n## Sommaire\n\n- 1. Un\n\n${chapters(request)}` }))];
  const course = student(`${COURSE}\nCours numéro six de la série.`);
  const lesson = await generate(course);
  assert.ok(lesson.startsWith(`# Le syndrome inflammatoire\n\n*Un sous-titre.*\n\n## Le film du cours\n\n${STORY}\n\n## Sommaire`));
  assert.equal(Array.from(files.keys()).filter((name) => name.includes("ticket-1")).length > 0, true);
});
