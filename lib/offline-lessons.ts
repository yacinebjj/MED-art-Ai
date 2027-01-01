import { presentAccount } from "@/lib/account-memory";
import type { GastriteQcmsData, GastriteResumeCard, GastriteResumeMode, GastriteResumeTable } from "@/lib/course-slug-content";
import { LESSONS_DB, eraseKeptLessons, keptLessonsOwner, ownKeptLessons } from "@/lib/kept-lessons";
import { stripStudioVisuals } from "@/lib/studio-visuals";
import type { StudioCourseFull } from "@/types/studio-course";

/**
 * The lessons opened on this phone stay on it, so that they open again without
 * any network: public/offline.html lists and shows them. Written each time a
 * lesson is loaded or completed (app/dashboard/module/[id]/page.tsx), for the
 * account that is there, and erased when it leaves (lib/kept-lessons.ts) or
 * when the course is deleted. Texts only: no picture, no sound, no original
 * file.
 *
 * What MedArt wrote is kept as Markdown, the one thing the offline page knows
 * how to draw. It repeats the names below by hand.
 */
const DB_VERSION = 1;
/** One small line per lesson, for the list; its words are apart, read one lesson at a time. */
const LIST = "lessons";
const TEXTS = "texts";
/** The latest opened lessons: far more than a revision day, and a few megabytes. */
const MAX_LESSONS = 40;
/** A very long original text is cut here, and says so; what MedArt wrote is always whole. */
const MAX_COURSE_TEXT = 300_000;

export interface OfflinePart {
  title: string;
  text: string;
  /** The student's own document: shown as it is, never read as Markdown. */
  plain?: boolean;
}

interface KeptLesson {
  id: number;
  title: string;
  moduleId: number;
  module: string;
  /** When it was last opened. */
  savedAt: number;
}

const words = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const list = <T,>(value: T[] | null | undefined): T[] => (Array.isArray(value) ? value : []);
const blocks = (...parts: string[]): string => parts.filter(Boolean).join("\n\n");
const bullets = (items: string[]): string => items.map(words).filter(Boolean).map((item) => `- ${item.replace(/\n+/g, " ")}`).join("\n");
const heading = (level: number, title: unknown): string => (words(title) ? `${"#".repeat(level)} ${words(title)}` : "");
const why = (reason: unknown): string => (words(reason) ? `\n  *${words(reason).replace(/\n+/g, " ").replace(/\*/g, "")}*` : "");
const cell = (value: unknown): string => words(value).replace(/\n+/g, " ").replace(/\|/g, "/");

function table(headers: string[], rows: string[][]): string {
  if (rows.length === 0 || headers.length === 0) return "";
  const line = (cells: string[]) => `| ${headers.map((_, index) => cell(cells[index])).join(" | ")} |`;
  return [line(headers), `|${headers.map(() => "---").join("|")}|`, ...rows.map(line)].join("\n");
}

const cardText = (card: GastriteResumeCard): string => blocks(heading(4, card.titre), words(card.content), bullets(list(card.items)));
const tableText = (data: GastriteResumeTable | undefined): string => table(list(data?.headers), list(data?.rows));

function resumeModeText(mode: GastriteResumeMode): string {
  const { hero, ddx_table: ddx, pieges } = mode;
  return blocks(
    heading(2, mode.label),
    blocks(words(hero?.titre) && `**${words(hero.titre)}**`, words(hero?.intro)),
    ...list(mode.sections).map((section) => {
      const named = list(section.rows);
      const columns = Array.from(new Set(named.flatMap((row) => Object.keys(row))));
      return blocks(
        heading(3, section.titre),
        words(section.intro),
        bullets(list(section.items)),
        ...list(section.cards).map(cardText),
        tableText(section.table),
        table(columns, named.map((row) => columns.map((column) => row[column] ?? ""))),
        words(section.outro)
      );
    }),
    ...list(mode.cards).map(cardText),
    blocks(heading(3, list(ddx?.rows).length > 0 ? ddx.titre : ""), list(ddx?.rows).length > 0 ? words(ddx.intro) : "", tableText(ddx)),
    ...list(mode.steps).map((step) => blocks(heading(3, `${step.numero}. ${step.titre}`), words(step.content))),
    ...(list(pieges?.categories).length > 0
      ? [heading(3, pieges.titre), words(pieges.intro), ...pieges.categories.map((category) => blocks(heading(4, category.nom), bullets(list(category.items).map((item) => item.text))))]
      : []),
    ...list(mode.quotes).map((quote) => blocks(`> ${words(quote.text).replace(/\n+/g, " ")}`, words(quote.contexte))),
    bullets(list(mode.perles).map((perle) => perle.text)),
    ...list(mode.items).map((item) =>
      blocks(heading(3, item.titre), words(item.acronyme) && `**${words(item.acronyme)}**`, words(item.content), words(item.chiffres), words(item.image), words(item.citation) && `> ${words(item.citation).replace(/\n+/g, " ")}`, bullets(list(item.details)))
    )
  );
}

function caseText(data: NonNullable<StudioCourseFull["casClinique"]>): string {
  if (!("cases" in data)) return blocks(heading(2, data.titre), ...list(data.paragraphes).map(words));
  return blocks(
    ...list(data.cases).map((one) =>
      blocks(
        heading(2, one.titre),
        words(one.scene),
        bullets(list(one.vitals).map((vital) => `**${words(vital.label)}** : ${words(vital.value)}`)),
        heading(3, "Interrogatoire"),
        ...list(one.acte1_interrogatoire).map((line) => `**${words(line.name)}** : ${words(line.text)}`),
        heading(3, "Examen physique"),
        list(one.acte2_examen_physique).map((step) => `- ${words(step.action)}${why(step.pourquoi)}`).join("\n"),
        heading(3, "Examens complémentaires"),
        list(one.acte3_examens_complementaires).map((exam) => `- **${words(exam.label)}** : ${words(exam.result)}${why(exam.pourquoi)}`).join("\n"),
        heading(3, "Raisonnement"),
        list(one.acte4_raisonnement?.items).map((item) => `- **${words(item.maladie)}** : ${words(item.raisonnement)}${why(item.pourquoi)}`).join("\n"),
        words(one.acte4_raisonnement?.conclusion),
        heading(3, "Prise en charge"),
        list(one.acte5_prise_en_charge?.items).map((item) => `- ${words(item.ligne)}${why(item.pourquoi)}`).join("\n"),
        words(one.acte5_prise_en_charge?.surveillance)
      )
    )
  );
}

/** Questions first, every answer after the last one: reading on is no spoiler. */
function quizText(data: GastriteQcmsData): string {
  const qcms = list(data.qcms);
  const qrocs = list(data.qrocs);
  return blocks(
    ...qcms.map((qcm, index) => blocks(heading(3, `QCM ${index + 1}`), words(qcm.question), bullets(list(qcm.options).map((option) => `**${option.label}.** ${words(option.text)}`)))),
    ...qrocs.map((qroc, index) => blocks(heading(3, `QROC ${index + 1}`), words(qroc.question))),
    heading(2, "Réponses"),
    ...qcms.map((qcm, index) => blocks(heading(4, `QCM ${index + 1} : ${list(qcm.reponsesCorrectes).join(", ")}`), words(qcm.explication?.globale))),
    ...qrocs.map((qroc, index) => blocks(heading(4, `QROC ${index + 1}`), words(qroc.reponseOfficielle)))
  );
}

const DRAWING_RE = /^[ \t]*(`{3,}|~{3,})[ \t]*mermaid\b[\s\S]*?^[ \t]*\1[ \t]*$/gim;
const PICTURE_ONLY_ONLINE = "*(Schéma visible avec une connexion.)*";

/** A lesson without what needs the network or a drawing engine. */
const readable = (markdown: unknown): string => stripStudioVisuals(words(markdown).replace(DRAWING_RE, PICTURE_ONLY_ONLINE)).trim();

/** What the offline page shows of a course, in the order of the Studio. */
export function offlineParts(course: StudioCourseFull): OfflinePart[] {
  const source = words(course.rawText);
  const parts: OfflinePart[] = [
    { title: "Explication", text: readable(course.explication) },
    { title: "Résumé", text: blocks(...list(course.resume?.modes).map(resumeModeText)) },
    { title: "Cas clinique", text: course.casClinique ? caseText(course.casClinique) : "" },
    { title: "QCM", text: course.qcms ? quizText(course.qcms) : "" },
    { title: "Exemples", text: readable(course.exemplesAnalogies) },
    { title: "Texte du cours", text: source.length > MAX_COURSE_TEXT ? `${source.slice(0, MAX_COURSE_TEXT)}\n\n(La suite est trop longue pour être gardée ici.)` : source, plain: true },
  ];
  return parts.filter((part) => part.text);
}

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(LESSONS_DB, DB_VERSION);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(LIST, { keyPath: "id" });
        request.result.createObjectStore(TEXTS, { keyPath: "id" });
      };
      request.onsuccess = () => {
        // Another tab wants to erase it: never in its way.
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** One piece of work on the kept lessons: all of it is done, or nothing is. A phone that refuses storage keeps nothing. */
async function work(mode: IDBTransactionMode, steps: (lessons: IDBObjectStore, texts: IDBObjectStore) => void): Promise<void> {
  const db = await open();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const transaction = db.transaction([LIST, TEXTS], mode);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => resolve();
      steps(transaction.objectStore(LIST), transaction.objectStore(TEXTS));
    });
  } catch {
    // Storage unavailable.
  } finally {
    db.close();
  }
}

function eachLesson(lessons: IDBObjectStore, use: (all: KeptLesson[]) => void): void {
  const request = lessons.getAll() as IDBRequest<KeptLesson[]>;
  request.onsuccess = () => use(request.result);
}

/** Keeps this lesson; beyond MAX_LESSONS, the ones opened the longest ago go. */
export async function keepLesson(course: StudioCourseFull, module: { id: number; title: string }): Promise<void> {
  const account = presentAccount();
  const parts = offlineParts(course);
  if (!account || parts.length === 0 || !(await ownKeptLessons(account))) return;
  const lesson: KeptLesson = { id: course.id, title: course.title, moduleId: module.id, module: module.title, savedAt: Date.now() };
  await work("readwrite", (lessons, texts) => {
    lessons.put(lesson);
    texts.put({ id: course.id, parts });
    eachLesson(lessons, (all) => {
      for (const old of all.sort((a, b) => b.savedAt - a.savedAt).slice(MAX_LESSONS)) {
        lessons.delete(old.id);
        texts.delete(old.id);
      }
    });
  });
  // The account left while this was being written.
  if (keptLessonsOwner() !== account) await eraseKeptLessons();
}

/** Courses deleted from the account go from the phone too. */
export async function dropLessons(gone: (lesson: { id: number; moduleId: number }) => boolean): Promise<void> {
  if (!keptLessonsOwner()) return;
  await work("readwrite", (lessons, texts) => {
    eachLesson(lessons, (all) => {
      for (const lesson of all.filter(gone)) {
        lessons.delete(lesson.id);
        texts.delete(lesson.id);
      }
    });
  });
}

/** Where this lesson can be read without network, or null when this phone does not have it. */
export async function keptLessonAddress(id: number): Promise<string | null> {
  const account = presentAccount();
  if (!account || keptLessonsOwner() !== account) return null;
  let kept = false;
  await work("readonly", (lessons) => eachLesson(lessons, (all) => (kept = all.some((lesson) => lesson.id === id))));
  return kept ? `/offline.html?lesson=${id}` : null;
}
