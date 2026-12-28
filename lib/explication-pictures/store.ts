import { createHash } from "node:crypto";
import { EXPLICATION_PICTURES_ENABLED } from "@/lib/feature-flags";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { PICTURE_COUNT, withoutMarkers, type LessonPicture } from "@/lib/explication-pictures/markers";
import { storedPlan, type PictureOrder } from "@/lib/explication-pictures/plan";
import type { CutPicture } from "@/lib/explication-pictures/sheet";

/**
 * The twenty illustrations of an Explication — where they live: one PRIVATE
 * bucket, one folder per text, named by its sha256. No storage policy opens
 * it: every access goes through the server, which hands out signed links.
 * Students who have the same explanation share its pictures, drawn once, and
 * nothing here says who asked for them.
 *
 *   {sha256 of the lesson}/ticket-{t}.json       it has just been written: one sheet may be drawn
 *                         /claim-{t}.json        somebody is drawing it
 *                         /failed-{t}.json       it gave nothing, the lesson stays text
 *                         /plan.json             the twenty orders: marker, place, description
 *                         /picture-{NN}-{t}.webp
 *                         /pictures-{until}.json their places, sizes and links, valid until then
 *
 * An explanation written before this feature has no ticket: opening it orders
 * nothing. After a sheet that gave nothing, only a new generation of the same
 * text gives another ticket, three at the most.
 *
 * Every file is written once and never changed, so no cache between the
 * server and the storage can serve an older state: what exists says where the
 * sheet is. The strict lock that the storage, which looks and then writes,
 * cannot give is a row of `ai_generation_ledger`: one primary key, one winner.
 */

export const PICTURES_BUCKET = "explication-pictures";

/** Past this, a drawing without a result is over: its function no longer runs. */
const JOB_STALE_MS = 6 * 60_000;
const SIGNED_SECONDS = 7 * 24 * 3600;
/** Links are renewed when less than this is left: the browser keeps its cached pictures until then. */
const RENEW_SECONDS = 36 * 3600;
const FOR_EVER = "31536000, immutable";
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_SHEETS = 3;

export type PicturesState = "none" | "pending" | "drawing" | "ready" | "failed";

type Files = Map<string, number>;

const storage = () => getSupabaseAdmin().storage.from(PICTURES_BUCKET);
/** The folder of a lesson: the browser finds the same name from the text it shows (lib/explication-pictures/client.ts). */
export const lessonKey = (text: string) => createHash("sha256").update(withoutMarkers(text)).digest("hex");
export const LESSON_KEY_RE = /^[0-9a-f]{64}$/;

const isMissing = (error: { message?: string } | null) => /not found|does not exist/i.test(error?.message ?? "");
const isDuplicate = (error: { message?: string; statusCode?: string } | null) => error?.statusCode === "409" || /already exists|duplicate/i.test(error?.message ?? "");
const failed = (error: { message: string }) => new Error(`Stockage des illustrations : ${error.message}`);

let bucketReady: Promise<void> | null = null;

/** The bucket, created private at first use. */
function ensureBucket(): Promise<void> {
  bucketReady ??= (async () => {
    const { data } = await getSupabaseAdmin().storage.getBucket(PICTURES_BUCKET);
    if (data?.public) throw new Error(`Le bucket ${PICTURES_BUCKET} doit être privé.`);
    if (data) return;
    const { error } = await getSupabaseAdmin().storage.createBucket(PICTURES_BUCKET, { public: false, fileSizeLimit: MAX_FILE_BYTES, allowedMimeTypes: ["application/json", "image/webp"] });
    if (error && !isDuplicate(error)) throw failed(error);
  })().catch((error) => {
    bucketReady = null;
    throw error;
  });
  return bucketReady;
}

/** Writes a file that does not exist yet. False when it already did. */
async function putOnce(path: string, body: Buffer | string, contentType: string): Promise<boolean> {
  const { error } = await storage().upload(path, body, { contentType, cacheControl: FOR_EVER, upsert: false });
  if (error && !isDuplicate(error)) throw failed(error);
  return !error;
}

const putJson = (path: string, value: unknown) => putOnce(path, JSON.stringify(value), "application/json");

/** Null when the file could not be read, or holds no JSON. */
async function getJson(path: string): Promise<unknown> {
  const { data, error } = await storage().download(path);
  if (error || !data) return null;
  try {
    return JSON.parse(await data.text());
  } catch {
    return null;
  }
}

/** Names → creation time. */
async function list(folder: string): Promise<Files> {
  const { data, error } = await storage().list(folder, { limit: 1_000 });
  if (error) {
    if (isMissing(error)) return new Map();
    throw failed(error);
  }
  return new Map((data ?? []).map(({ name, created_at }) => [name, Date.parse(created_at ?? "") || 0]));
}

/** Where the pictures of a lesson are, which sheet that is, and until when the links of finished ones work. */
export function stateOf(files: ReadonlyMap<string, number>): { state: PicturesState; sheet: number; until: number } {
  const until = Math.max(0, ...Array.from(files.keys(), (name) => Number(/^pictures-(\d+)\.json$/.exec(name)?.[1] ?? 0)));
  let sheet = MAX_SHEETS;
  while (sheet > 0 && !files.has(`ticket-${sheet}.json`)) sheet -= 1;
  if (until > 0) return { state: "ready", sheet, until };
  if (sheet === 0) return { state: "none", sheet, until };
  const claimedAt = files.get(`claim-${sheet}.json`);
  if (claimedAt === undefined) return { state: "pending", sheet, until };
  const over = files.has(`failed-${sheet}.json`) || Date.now() - claimedAt >= JOB_STALE_MS;
  return { state: over ? "failed" : "drawing", sheet, until };
}

// ─── drawing ───────────────────────────────────────────────────────────────

const TICKET_MS = 3_000;

async function giveTicket(text: string): Promise<void> {
  const folder = lessonKey(text);
  await ensureBucket();
  const { state, sheet } = stateOf(await list(folder));
  if (state === "none" || (state === "failed" && sheet < MAX_SHEETS)) await putJson(`${folder}/ticket-${sheet + 1}.json`, {});
}

/** A lesson has just been generated and saved: its pictures may be drawn, once. Never holds the lesson back, never fails it. */
export async function allowPictures(text: string): Promise<void> {
  if (!EXPLICATION_PICTURES_ENABLED) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([giveTicket(text), new Promise<void>((resolve) => (timer = setTimeout(resolve, TICKET_MS)))]);
  } catch (error) {
    console.error("[explication-images] ticket :", error instanceof Error ? error.message : error);
  } finally {
    clearTimeout(timer);
  }
}

/** One winner among those who ask at the same time. True too when the table does not answer: the claim file decides alone. */
async function winRow(key: string): Promise<boolean> {
  const now = Date.now();
  const at = new Date(now).toISOString();
  const lease = { lease_until: new Date(now + JOB_STALE_MS).toISOString(), expires_at: new Date(now + 24 * 3600_000).toISOString() };
  /** Server-only table (RLS on, no policy): supabase/migrations/20261008_ai_generation_ledger.sql. */
  const rows = () => getSupabaseAdmin().from("ai_generation_ledger");
  const { error } = await rows().insert({ key, namespace: "explication-pictures", status: "pending", ...lease });
  if (!error) return true;
  if (error.code !== "23505") {
    console.error("[explication-images] base :", error.code ?? "", error.message);
    return true;
  }
  // The row of a function that stopped before it could write its claim: to one of those who ask, never to two.
  const { data, error: refused } = await rows().update({ ...lease, updated_at: at }).eq("key", key).lt("lease_until", at).select("key");
  return !refused && data.length > 0;
}

/** Takes the sheet of a lesson. `sheet` is given to one caller only; the others learn where it is. */
export async function claimPictures(text: string): Promise<{ state: PicturesState; sheet: number | null }> {
  const folder = lessonKey(text);
  const { state, sheet } = stateOf(await list(folder));
  if (state !== "pending") return { state, sheet: null };
  const row = createHash("sha256").update(`explication-pictures|${folder}|${sheet}`).digest("hex");
  const mine = (await winRow(row)) && (await putJson(`${folder}/claim-${sheet}.json`, {}));
  return { state: "drawing", sheet: mine ? sheet : null };
}

/** The orders of a lesson whose first sheet gave nothing: they are not asked for twice. */
export const readPlan = async (text: string): Promise<PictureOrder[] | null> => storedPlan(await getJson(`${lessonKey(text)}/plan.json`), withoutMarkers(text));

export async function savePlan(text: string, orders: readonly PictureOrder[]): Promise<void> {
  await putJson(`${lessonKey(text)}/plan.json`, { illustrations: orders });
}

export async function failPictures(text: string, sheet: number, reason: string): Promise<void> {
  await putJson(`${lessonKey(text)}/failed-${sheet}.json`, { reason });
}

/** A picture as it is stored: `src` comes with the links. */
type StoredPicture = Omit<LessonPicture, "src"> & { file: string };

/** Signs the links and writes them down for everybody who has the lesson. */
async function publish(folder: string, stored: readonly StoredPicture[]): Promise<LessonPicture[]> {
  const until = Math.floor(Date.now() / 1000) + SIGNED_SECONDS;
  const { data, error } = await storage().createSignedUrls(stored.map(({ file }) => `${folder}/${file}`), SIGNED_SECONDS);
  if (error) throw failed(error);
  const pictures = stored.flatMap((picture, i) => (data?.[i]?.signedUrl ? [{ ...picture, src: data[i].signedUrl }] : []));
  if (pictures.length === 0) throw new Error("Stockage des illustrations : aucun lien signé.");
  await putJson(`${folder}/pictures-${until}.json`, { pictures });
  return pictures.map(forReader);
}

const forReader = ({ n, at, src, w, h, alt }: LessonPicture): LessonPicture => ({ n, at, src, w, h, alt });

/** `pictures[n - 1]` is cell n of the sheet: it goes where order n says, and nowhere else. */
export async function savePictures(text: string, sheet: number, orders: readonly PictureOrder[], pictures: readonly (CutPicture | null)[]): Promise<void> {
  const folder = lessonKey(text);
  const stored = await Promise.all(
    orders.flatMap(({ n, at, legende }) => {
      const picture = pictures[n - 1];
      if (!picture) return [];
      const file = `picture-${String(n).padStart(2, "0")}-${sheet}.webp`;
      return [putOnce(`${folder}/${file}`, picture.webp, "image/webp").then((): StoredPicture => ({ n, at, alt: legende, w: picture.w, h: picture.h, file }))];
    })
  );
  await publish(folder, stored);
}

// ─── reading ───────────────────────────────────────────────────────────────

/** Where the pictures of a lesson are, by its key, and the pictures themselves once they are there. */
export async function readPictures(folder: string): Promise<{ state: PicturesState; pictures: LessonPicture[] }> {
  const { state, until } = stateOf(await list(folder));
  if (state !== "ready") return { state, pictures: [] };
  const file = (await getJson(`${folder}/pictures-${until}.json`)) as { pictures?: (LessonPicture & StoredPicture)[] } | null;
  const stored = Array.isArray(file?.pictures) ? file.pictures.filter(({ n }) => n >= 1 && n <= PICTURE_COUNT) : [];
  if (stored.length === 0) throw new Error("Stockage des illustrations : liste illisible.");
  if (until - Date.now() / 1000 >= RENEW_SECONDS) return { state, pictures: stored.map(forReader) };
  try {
    return { state, pictures: await publish(folder, stored) };
  } catch (error) {
    // Still good for now, when they are: signed again at the next reading.
    if (until * 1000 <= Date.now()) throw error;
    return { state, pictures: stored.map(forReader) };
  }
}
