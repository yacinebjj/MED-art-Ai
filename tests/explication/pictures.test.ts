import { answers, calls, down, files, orders, resetCloud, tables, texts } from "./cloud";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { IMAGE_MODEL } from "@/lib/ai/openrouter";
import { GET, POST } from "@/app/api/studio/explication/images/route";
import { withoutMarkers, type LessonPicture } from "@/lib/explication-pictures/markers";
import { sheetOrder } from "@/lib/explication-pictures/plan";
import { PICTURES_BUCKET, allowPictures, lessonKey } from "@/lib/explication-pictures/store";
import { LESSON } from "./fixtures";
import { session } from "./session";
import { sourceOf } from "./sheet-image";

/** From the lesson that has just been saved to its twenty pictures: who may ask, what is drawn, what a failure leaves. */

const URL_OF_ROUTE = "https://app.test/api/studio/explication/images";
const ONE_TO_TWENTY = Array.from({ length: 20 }, (_, i) => i + 1);

let count = 0;
/** A student with this explanation in their course. Each lesson of these tests is another text, so another folder. */
function student(lesson: string): { id: string; course: number } {
  count += 1;
  const id = `00000000-0000-4000-9000-${String(count).padStart(12, "0")}`;
  tables.set("studio_courses", [...(tables.get("studio_courses") ?? []), { id: 9_000 + count, user_id: id, explication: lesson }]);
  return { id, course: 9_000 + count };
}
const newLesson = () => `${LESSON}\n\nCours numéro ${(count += 1)} de la série de tests.`;

async function read(lesson: string): Promise<{ state: string; pictures: LessonPicture[] }> {
  const response = await GET(new Request(`${URL_OF_ROUTE}?lesson=${lessonKey(lesson)}`));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  return (await response.json()) as { state: string; pictures: LessonPicture[] };
}

async function ask(courseId: number): Promise<{ status: number; state?: string }> {
  const response = await POST(new Request(URL_OF_ROUTE, { method: "POST", body: JSON.stringify({ courseId }) }));
  // Heartbeats, then one last line: the result.
  const last = (await response.text()).trim().split("\n").at(-1)!;
  const body = JSON.parse(last) as { state?: string; data?: { state?: string }; result?: { state?: string } };
  return { status: response.status, state: body.state ?? body.data?.state ?? body.result?.state };
}

const stored = (picture: LessonPicture) => files.get(decodeURIComponent(new URL(picture.src).pathname.replace(/^\/storage\/v1\/object\/sign\//, "")))!;

beforeEach(() => {
  resetCloud();
  session.userId = null;
});

test("une seule image demandée, 20 images rangées : [IMG_N] reçoit la case N, à sa place", async () => {
  const lesson = newLesson();
  const { id, course } = student(lesson);
  session.userId = id;
  await allowPictures(lesson);
  assert.equal((await read(lesson)).state, "pending");
  assert.deepEqual(await ask(course), { status: 200, state: "ready" });

  assert.equal(calls.images, 1);
  assert.equal(orders[0].model, IMAGE_MODEL);
  assert.equal(orders[0].model, "meta/muse-image");
  assert.equal(orders[0].aspect_ratio, "4:5");
  const { illustrations } = JSON.parse(files.get(`${PICTURES_BUCKET}/${lessonKey(lesson)}/plan.json`)!.body.toString()) as { illustrations: { n: number; at: number; legende: string; description: string }[] };
  assert.equal(orders[0].prompt, sheetOrder(illustrations.map(({ description }) => description)));

  const { state, pictures } = await read(lesson);
  assert.equal(state, "ready");
  assert.deepEqual(pictures.map(({ n }) => n), ONE_TO_TWENTY);
  assert.deepEqual(pictures.map(({ at, alt }) => [at, alt]), illustrations.map(({ at, legende }) => [at, legende]));
  assert.deepEqual(await Promise.all(pictures.map((picture) => sourceOf(stored(picture).body))), ONE_TO_TWENTY);
  for (const picture of pictures) assert.equal(stored(picture).type, "image/webp");
  // The sheet itself is neither stored nor sent.
  const folder = Array.from(files.keys()).filter((name) => name.startsWith(`${PICTURES_BUCKET}/${lessonKey(lesson)}/`));
  assert.equal(folder.filter((name) => name.endsWith(".webp")).length, 20);
});

test("deux étudiants, le même texte : dessiné une fois, et une seule demande gagne", async () => {
  const lesson = newLesson();
  const [first, second] = [student(lesson), student(lesson)];
  await allowPictures(lesson);
  session.userId = first.id;
  const [a, b] = await Promise.all([ask(first.course), ask(first.course)]);
  assert.deepEqual([a.state, b.state].sort(), ["drawing", "ready"]);
  session.userId = second.id;
  assert.equal((await ask(second.course)).state, "ready");
  assert.equal((await read(lesson)).pictures.length, 20);
  assert.deepEqual([calls.images, texts.length], [1, 1]);
});

test("Muse Image en panne : un seul appel, la leçon reste en texte ; une nouvelle génération peut réessayer avec le même plan", async () => {
  const lesson = newLesson();
  const { id, course } = student(lesson);
  session.userId = id;
  for (const status of [500, 402]) {
    await allowPictures(lesson);
    down.images = status;
    const before = calls.images;
    assert.deepEqual(await ask(course), { status: 200, state: "failed" });
    assert.equal(calls.images, before + 1);
    assert.deepEqual(await read(lesson), { success: true, state: "failed", pictures: [] });
    // Opening the lesson again asks for nothing.
    assert.equal((await ask(course)).state, "failed");
    assert.equal(calls.images, before + 1);
  }
  delete down.images;
  await allowPictures(lesson);
  assert.equal((await ask(course)).state, "ready");
  assert.equal(texts.length, 1);
  assert.equal(calls.images, 3);
  assert.deepEqual(await Promise.all((await read(lesson)).pictures.map((picture) => sourceOf(stored(picture).body))), ONE_TO_TWENTY);
});

test("grille fausse, planche vide ou plan impossible : rien n'est montré", async () => {
  for (const [sheet, plan, images] of [
    [{ w: 800, h: 1000, cols: 5, rows: 4 }, null, 1],
    [{ w: 800, h: 1000, subject: (cell: number) => (cell < 9 ? cell : null) }, null, 1],
    [{ w: 800, h: 1000 }, "Désolé.", 0],
  ] as const) {
    resetCloud();
    answers.sheet = sheet;
    if (plan) answers.plan = [plan];
    const lesson = newLesson();
    const { id, course } = student(lesson);
    session.userId = id;
    await allowPictures(lesson);
    assert.equal((await ask(course)).state, "failed");
    assert.equal(calls.images, images);
    assert.deepEqual((await read(lesson)).pictures, []);
  }
});

test("une case qui montre autre chose n'est jamais affichée ni déplacée", async () => {
  const lesson = newLesson();
  const { id, course } = student(lesson);
  session.userId = id;
  await allowPictures(lesson);
  // Cells 3 and 9 exchanged, writing in cell 12, cell 15 unrecognisable.
  const wrong: Record<number, { subject: number; writing: boolean }> = { 3: { subject: 9, writing: false }, 9: { subject: 3, writing: false }, 12: { subject: 12, writing: true }, 15: { subject: 0, writing: false } };
  answers.readings = (cell) => wrong[cell] ?? { subject: cell, writing: false };
  assert.equal((await ask(course)).state, "ready");
  const { pictures } = await read(lesson);
  const shown = ONE_TO_TWENTY.filter((n) => ![3, 9, 12, 15].includes(n));
  assert.deepEqual(pictures.map(({ n }) => n), shown);
  assert.deepEqual(await Promise.all(pictures.map((picture) => sourceOf(stored(picture).body))), shown);
});

test("seul l'étudiant connecté, sur son propre cours, pour une leçon qui vient d'être générée", async () => {
  const lesson = newLesson();
  const [owner, other] = [student(lesson), student("Autre leçon.")];
  assert.equal((await GET(new Request(`${URL_OF_ROUTE}?lesson=${lessonKey(lesson)}`))).status, 401);
  assert.equal((await ask(owner.course)).status, 401);
  session.userId = other.id;
  assert.equal((await ask(owner.course)).status, 404);
  assert.equal((await GET(new Request(`${URL_OF_ROUTE}?lesson=../${"a".repeat(61)}`))).status, 400);
  assert.equal((await POST(new Request(URL_OF_ROUTE, { method: "POST", body: "{" }))).status, 400);
  // An explanation written before this feature: opened, never illustrated.
  session.userId = owner.id;
  assert.deepEqual(await read(lesson), { success: true, state: "none", pictures: [] });
  assert.deepEqual(await ask(owner.course), { status: 200, state: "none" });
  assert.deepEqual([calls.images, texts.length], [0, 0]);
});

test("des liens bientôt périmés sont signés à nouveau, les images restent les mêmes", async () => {
  const lesson = newLesson();
  const { id, course } = student(lesson);
  session.userId = id;
  await allowPictures(lesson);
  await ask(course);
  const folder = `${PICTURES_BUCKET}/${lessonKey(lesson)}/`;
  const [name, file] = Array.from(files).find(([path]) => path.startsWith(`${folder}pictures-`))!;
  files.delete(name);
  const soon = Math.floor(Date.now() / 1000) + 3600;
  files.set(`${folder}pictures-${soon}.json`, file);
  assert.equal((await read(lesson)).pictures.length, 20);
  const links = Array.from(files.keys()).filter((path) => path.startsWith(`${folder}pictures-`));
  assert.equal(links.length, 2);
  assert.equal((await read(lesson)).pictures.length, 20);
  assert.equal(Array.from(files.keys()).filter((path) => path.startsWith(`${folder}pictures-`)).length, 2);
  assert.equal(calls.images, 1);
});

test("le texte enregistré ne reçoit jamais de marqueur", async () => {
  const lesson = newLesson();
  const { id, course } = student(lesson);
  session.userId = id;
  await allowPictures(lesson);
  await ask(course);
  const row = tables.get("studio_courses")!.find((entry) => entry.id === course)!;
  assert.equal(row.explication, lesson);
  assert.equal(withoutMarkers(lesson), lesson);
});
