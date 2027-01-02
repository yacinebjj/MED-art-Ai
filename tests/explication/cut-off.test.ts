import { answers, calls, resetCloud, tables, texts, units } from "./cloud";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { POST as part } from "@/app/api/studio/generate/explication-part/route";
import { POST as start } from "@/app/api/studio/generate/explication-start/route";
import { giveBackUnfinishedExplications, openExplicationReservation } from "@/lib/explication-reservation";
import { session } from "./session";

/** What the server does for a student whose connection went, or who never came back. */

const STORY = Array.from({ length: 4 }, (_, i) => `Au temps ${i + 1}, une bactérie entre dans un tissu tranquille, les cellules de garde donnent l'alerte, et le foie fabrique aussitôt des protéines de défense qui rendent le sang plus épais, ce que le médecin lit dans la prise de sang du patient.`).join("\n\n");
const LESSON = `## Chapitre\n\n${"Le tissu enflammé laisse passer un liquide riche en protéines. ".repeat(30).trim()}`;
const COURSE = 900;
const STUDENT = "00000000-0000-4000-a000-000000000900";
const HOUR = 60 * 60_000;

const ask = (route: typeof part, body: Record<string, unknown>) =>
  route(new Request("https://app.test/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as Parameters<typeof part>[0]);
const lastLine = async (response: Response) => JSON.parse((await response.text()).trim().split("\n").at(-1)!) as { success: boolean; partMarkdown: string };
const reservations = () => (tables.get("ai_generation_ledger") ?? []).filter(({ namespace }) => namespace === "explication-run");
const course = () => tables.get("studio_courses")!.find(({ id }) => id === COURSE)!;
const used = () => units.get(STUDENT) ?? 0;

beforeEach(() => {
  resetCloud();
  units.clear();
  tables.delete("ai_generation_ledger");
  tables.set("studio_courses", [{ id: COURSE, user_id: STUDENT, raw_text: "La CRP est élevée et la vitesse de sédimentation est accélérée, car le fibrinogène colle les hématies entre elles. ".repeat(30), title: "Cours", explication: null, curriculum_module_id: null, explication_reservation_pending: false }]);
  session.userId = STUDENT;
  answers.text = [({ system }) => (system.startsWith("Tu es le professeur de médecine que tout étudiant") ? STORY : JSON.stringify({ explication: LESSON }))];
});

test("l'étudiant coupé au milieu d'une partie : elle se termine quand même, et sa demande suivante la reçoit sans nouvel appel", async () => {
  assert.equal((await (await ask(start, { courseId: COURSE })).json()).success, true);
  const cut = await ask(part, { courseId: COURSE, partIndex: 0 });
  await cut.body!.cancel();
  for (let look = 0; look < 100 && !(tables.get("ai_generation_ledger") ?? []).some(({ namespace, status }) => namespace !== "explication-run" && status === "ready"); look++) await pause(10);
  await pause(30);
  const asked = texts.length;
  assert.ok(asked > 0);
  const again = await lastLine(await ask(part, { courseId: COURSE, partIndex: 0 }));
  assert.equal(again.success, true);
  assert.ok(again.partMarkdown.endsWith(LESSON));
  assert.equal(texts.length, asked);
  assert.equal(calls.images, 0);
});

test("une leçon jamais terminée rend son unité après trois heures, une seule fois", async () => {
  await ask(start, { courseId: COURSE });
  assert.equal(used(), 1);
  assert.equal(reservations().length, 1);
  assert.equal(course().explication_reservation_pending, true);

  // Still being written: untouched.
  reservations()[0].created_at = new Date(Date.now() - 2 * HOUR).toISOString();
  assert.equal(await giveBackUnfinishedExplications(), 0);
  assert.equal(used(), 1);

  reservations()[0].created_at = new Date(Date.now() - 4 * HOUR).toISOString();
  assert.equal(await giveBackUnfinishedExplications(), 1);
  assert.equal(used(), 0);
  assert.equal(reservations().length, 0);
  assert.equal(course().explication_reservation_pending, false);

  assert.equal(await giveBackUnfinishedExplications(), 0);
  assert.equal(used(), 0);
});

test("deux réservations du même cours : chacune rend la sienne", async () => {
  units.set(STUDENT, 2);
  for (let tab = 0; tab < 2; tab++) await openExplicationReservation(STUDENT, COURSE);
  for (const row of reservations()) row.created_at = new Date(Date.now() - 5 * HOUR).toISOString();
  assert.equal(await giveBackUnfinishedExplications(), 2);
  assert.equal(used(), 0);
});
