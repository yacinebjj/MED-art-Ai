import { answers, calls, resetCloud, routes, tables, texts, units, type Request as Asked } from "./cloud";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { POST as finalize } from "@/app/api/studio/generate/explication-finalize/route";
import { POST as part } from "@/app/api/studio/generate/explication-part/route";
import { POST as start } from "@/app/api/studio/generate/explication-start/route";
import { POST as stitch } from "@/app/api/studio/generate/explication-stitch/route";
import { MedicalMarkdown } from "@/components/reader/MedicalMarkdown";
import { normalizeCallouts } from "@/lib/markdown";
import { generateExplicationInParts } from "@/lib/studio-explication-client";
import { computeExplicationSlices } from "@/lib/studio-explication-delta";
import { COURSE } from "./fixtures";
import { session } from "./session";

/** The student's click, from end to end: the browser code, the real routes, the models imitated. */

Object.assign(routes, {
  "/api/studio/generate/explication-start": start,
  "/api/studio/generate/explication-part": part,
  "/api/studio/generate/explication-stitch": stitch,
  "/api/studio/generate/explication-finalize": finalize,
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
/** What the writer gives for a part, with every figure of its course extract. */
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

/** Two parts again, but three titled chapters: the second one starts in the first part and ends in the other. */
const titledCourse = (seed: number) => {
  const paragraphs = longCourse(seed).split("\n\n");
  return ["I. LE MÉCANISME", ...paragraphs.slice(0, 30), "II. LES SIGNES", ...paragraphs.slice(30, 60), "III. LE TRAITEMENT", ...paragraphs.slice(60, 80)].join("\n\n");
};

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

/** The lesson as the reader puts it on screen. */
const shown = (lesson: string) => renderToStaticMarkup(createElement(MedicalMarkdown, { markdown: normalizeCallouts(lesson) }));

/** The Explications any other student with the same course would be given. */
const sharedLessons = () => (tables.get("studio_content_cache") ?? []).length;

beforeEach(() => {
  resetCloud();
  tables.delete("studio_content_cache");
  answers.text = [teacher(STORY)];
});

test("un clic : l'histoire ouvre la leçon, le texte seul est livré, une unité comptée", async () => {
  const course = student(longCourse(101));
  const lesson = await generate(course);
  assert.ok(lesson.startsWith(`## Le film du cours\n\n${STORY}\n\n## 1.1 `));
  assert.match(lesson, /## 2\.4 /);
  assert.equal(lesson.split("## Le film du cours").length, 2);
  assert.equal(used(), 1);

  // Text alone: no picture is ordered, none is announced on screen.
  assert.deepEqual([calls.images, calls.checks], [0, 0]);
  assert.doesNotMatch(shown(lesson), /<(?:figure|img)\b/);
  assert.match(shown(lesson), /Tout commence dans un tissu tranquille/);

  // The second part is told what the first one has already explained.
  const second = texts.find((request) => isPart(request) && partNumber(request) === 2)!;
  assert.ok(second.system.includes("TERMES DÉJÀ EXPLIQUÉS PLUS HAUT DANS LE DOCUMENT : CRP, VS, fibrinogène."));
  assert.ok(texts.filter((request) => isPart(request) && partNumber(request) === 1).every(({ system }) => !system.includes("TERMES DÉJÀ EXPLIQUÉS")));
});

test("le même cours chez un autre étudiant : la même leçon, sans aucun appel", async () => {
  const first = student(longCourse(102));
  const lesson = await generate(first);
  assert.equal(sharedLessons(), 1);
  const before = texts.length;
  const second = student(longCourse(102));
  assert.equal(await generate(second), lesson);
  assert.equal(texts.length, before);
});

test("chaque morceau sait quels sujets les autres expliquent, et la leçon se retrouve entière pour l'étudiant suivant", async () => {
  await generate(student(titledCourse(107)));
  const told = [1, 2].map((n) => {
    const { system } = texts.find((request) => isPart(request) && partNumber(request) === n)!;
    return /PLAN DU COURS — .*/.exec(system)?.[0].replace(/^.* sans se voir\. /, "");
  });
  const rule = "Ne leur consacre ni chapitre ni paragraphe : quand ton contenu en touche un, nomme-le en quelques mots, sans l'expliquer ni l'annoncer, et poursuis.";
  assert.deepEqual(told, [`Sujets réservés aux morceaux SUIVANTS : LE TRAITEMENT. ${rule}`, `Sujets expliqués AVANT ce morceau : LE MÉCANISME. ${rule}`]);
  // The end of the pipeline asks the ledger for the very same requests: the lesson is whole, so it is shared.
  assert.equal(sharedLessons(), 1);
});

test("la longueur demandée est celle d'avant : 0,55 mot par caractère du cours, de 900 à 3 300 mots", async () => {
  const budget = ({ system }: Asked) => /environ (\d+) mots, plafond (\d+) mots/.exec(system)!.slice(1).map(Number);
  const course = titledCourse(108);
  await generate(student(course));
  const expected = computeExplicationSlices(course).map(({ length }) => {
    const target = Math.min(3_300, Math.max(900, Math.round(length * 0.55)));
    return [target, Math.round(target * 1.35)];
  });
  assert.equal(expected.length, 2);
  assert.deepEqual(texts.filter(isPart).map(budget).sort(([a], [b]) => a - b), expected.sort(([a], [b]) => a - b));
  resetCloud();
  answers.text = [(request) => (isStory(request) ? STORY : JSON.stringify({ explication: `# Titre\n\n${chapters(request)}` }))];
  await generate(student(`${COURSE}\nCours numéro huit de la série.`));
  assert.deepEqual(texts.filter(isPart).map(budget), [[900, 1215]]);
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

test("cours court, écrit d'un seul tenant : l'histoire se place sous le titre", async () => {
  answers.text = [(request) => (isStory(request) ? STORY : JSON.stringify({ explication: `# Le syndrome inflammatoire\n\n*Un sous-titre.*\n\n## Sommaire\n\n- 1. Un\n\n${chapters(request)}` }))];
  const course = student(`${COURSE}\nCours numéro six de la série.`);
  const lesson = await generate(course);
  assert.ok(lesson.startsWith(`# Le syndrome inflammatoire\n\n*Un sous-titre.*\n\n## Le film du cours\n\n${STORY}\n\n## Sommaire`));
});
