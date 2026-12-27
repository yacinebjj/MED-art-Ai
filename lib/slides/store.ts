import { createHash, randomBytes } from "node:crypto";
import { removeStorageFolder } from "@/lib/storage-cleanup";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { ASSET_COUNT, parseSlidesLanguage } from "@/lib/slides/constants";
import { AssetSheetSchema, DECK_ID_RE, SlidesDeckSchema, type AssetSheet, type SlidesDeck } from "@/lib/slides/schema";
import type { SlicedAsset } from "@/lib/slides/sheet";
import type { DeckView, SheetState, SlideAsset, SlidesStatus } from "@/lib/slides/types";

/**
 * Studio « Slides » — where a deck lives: one PRIVATE bucket, one folder per
 * student, course and deck. No storage policy opens it, so a browser can
 * neither list nor read it: every access goes through the server, which only
 * ever builds paths from the signed-in student's own id, and hands out
 * signed links to the illustrations.
 *
 * Every file is written once and never changed, so no cache between the
 * server and the storage can serve an older state; what exists says where
 * the deck is:
 *
 *   {user}/{course}/lock.json            a generation is running
 *   {user}/{course}/{deck}/job.json      started (language)
 *                         /assets.json   the twelve illustrations ordered
 *                         /deck.json     the finished texts
 *                         /claim.json    the ONE image call of this deck was taken
 *                         /asset-NN.webp the illustrations
 *                         /sheet-{t}.json their sizes and links, valid until t
 *                         /sheet-failed.json
 */

export const SLIDES_BUCKET = "studio-slide-decks";

/** Past this, a generation without a result is over: its function no longer runs. */
export const JOB_STALE_MS = 6 * 60_000;
const SIGNED_SECONDS = 7 * 24 * 3600;
/** Links are renewed when less than this is left: the browser keeps its cached pictures until then. */
const RENEW_SECONDS = 36 * 3600;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
/** Server-only table whose primary key settles a race, as lib/explication-reservation.ts uses it. */
const TICKETS = "ai_generation_ledger";
const TICKET_MS = 24 * 3600_000;

export interface DeckRef {
  userId: string;
  courseId: number;
  deckId: string;
}

type Files = Map<string, number>;

const storage = () => getSupabaseAdmin().storage.from(SLIDES_BUCKET);
const courseFolder = (userId: string, courseId: number) => `${userId}/${courseId}`;
const deckFolder = ({ userId, courseId, deckId }: DeckRef) => `${courseFolder(userId, courseId)}/${deckId}`;
const lockPath = (userId: string, courseId: number) => `${courseFolder(userId, courseId)}/lock.json`;
const assetName = (index: number) => `asset-${String(index).padStart(2, "0")}.webp`;

/** Sorts by age: the newest deck of a course is the last name. */
export function newDeckId(): string {
  return `d${Date.now().toString(36).padStart(8, "0")}-${randomBytes(6).toString("hex")}`;
}

const isMissing = (error: { message?: string } | null) => /not found|does not exist/i.test(error?.message ?? "");
const isDuplicate = (error: { message?: string; statusCode?: string } | null) => error?.statusCode === "409" || /already exists|duplicate/i.test(error?.message ?? "");

let bucketReady: Promise<void> | null = null;

/** The bucket, created private at first use. */
function ensureBucket(): Promise<void> {
  bucketReady ??= (async () => {
    const { data } = await getSupabaseAdmin().storage.getBucket(SLIDES_BUCKET);
    if (data) {
      // Never through a bucket someone made public by hand.
      if (data.public) throw new Error(`Le bucket ${SLIDES_BUCKET} doit être privé.`);
      return;
    }
    const { error } = await getSupabaseAdmin().storage.createBucket(SLIDES_BUCKET, { public: false, fileSizeLimit: MAX_FILE_BYTES, allowedMimeTypes: ["application/json", "image/webp"] });
    if (error && !isDuplicate(error)) throw error;
  })().catch((error) => {
    bucketReady = null;
    throw error;
  });
  return bucketReady;
}

/** Writes a file that does not exist yet. False when it already did. */
async function putOnce(path: string, body: Buffer | string, contentType: string): Promise<boolean> {
  const { error } = await storage().upload(path, body, { contentType, cacheControl: "31536000", upsert: false });
  if (!error) return true;
  if (isDuplicate(error)) return false;
  throw new Error(`Stockage des slides : ${error.message}`);
}

const putJson = (path: string, value: unknown) => putOnce(path, JSON.stringify(value), "application/json");

/** Undefined when the file could not be read; null when what it holds is not JSON. */
async function getJson(path: string): Promise<unknown> {
  const { data, error } = await storage().download(path);
  if (error || !data) return undefined;
  try {
    return JSON.parse(await data.text());
  } catch {
    return null;
  }
}

/** Names → creation time. Folders have no time of their own: 0. */
async function list(folder: string): Promise<Files> {
  const { data, error } = await storage().list(folder, { limit: 200, sortBy: { column: "name", order: "asc" } });
  if (error) {
    if (isMissing(error)) return new Map();
    throw new Error(`Stockage des slides : ${error.message}`);
  }
  return new Map((data ?? []).map((entry) => [entry.name, entry.id == null ? 0 : Date.parse(entry.created_at ?? "") || 0]));
}

const deckIdsIn = (files: Files) => Array.from(files.keys()).filter((name) => DECK_ID_RE.test(name)).sort().reverse();
const isFresh = (time: number | undefined) => time !== undefined && Date.now() - time < JOB_STALE_MS;

// ─── one generation at a time ──────────────────────────────────────────────

/** Takes the course's lock, or returns false when a generation already holds it. */
export async function lockCourse(userId: string, courseId: number): Promise<boolean> {
  await ensureBucket();
  const path = lockPath(userId, courseId);
  if (await putJson(path, {})) return true;
  if (isFresh((await list(courseFolder(userId, courseId))).get("lock.json"))) return false;
  await storage().remove([path]);
  return putJson(path, {});
}

export async function unlockCourse(userId: string, courseId: number): Promise<void> {
  const { error } = await storage().remove([lockPath(userId, courseId)]);
  if (error) console.error("[studio-slides] verrou non rendu :", error.message);
}

// ─── writing ───────────────────────────────────────────────────────────────

export const startDeck = (ref: DeckRef, language: string) => putJson(`${deckFolder(ref)}/job.json`, { language });
export const saveAssets = (ref: DeckRef, sheet: AssetSheet) => putJson(`${deckFolder(ref)}/assets.json`, sheet);
export const saveDeck = (ref: DeckRef, deck: SlidesDeck) => putJson(`${deckFolder(ref)}/deck.json`, deck);

/**
 * The right to the deck's single image call: true once, ever. The claim file
 * is what lasts, but the storage looks for it, then writes it: two requests
 * of the same instant could both pass. A database row lets exactly one
 * through; where that table does not exist, the file decides alone.
 */
export async function claimSheet(ref: DeckRef): Promise<boolean> {
  const tickets = () => getSupabaseAdmin().from(TICKETS);
  const key = createHash("sha256").update(`slides-sheet|${deckFolder(ref)}`).digest("hex");
  const { error } = await tickets().insert({ key, namespace: "slides-sheet", status: "pending", expires_at: new Date(Date.now() + TICKET_MS).toISOString() });
  if (error?.code === "23505") return false;
  if (error) console.error("[studio-slides] ticket :", error.message);
  try {
    return await putJson(`${deckFolder(ref)}/claim.json`, {});
  } catch (failure) {
    // Nothing was claimed: the deck may ask again.
    if (!error) await tickets().delete().eq("key", key);
    throw failure;
  }
}

export const failSheet = (ref: DeckRef, reason: string) => putJson(`${deckFolder(ref)}/sheet-failed.json`, { reason });

export async function readAssets(ref: DeckRef): Promise<AssetSheet | null> {
  const parsed = AssetSheetSchema.safeParse(await getJson(`${deckFolder(ref)}/assets.json`));
  return parsed.success ? parsed.data : null;
}

interface StoredSheet {
  assets: (Omit<SlideAsset, "src"> | null)[];
  links: (string | null)[];
  telemetry: Record<string, unknown>;
}

async function signSheet(ref: DeckRef, sheet: Omit<StoredSheet, "links">): Promise<{ links: (string | null)[]; name: string }> {
  const shown = sheet.assets.flatMap((asset, i) => (asset ? [i] : []));
  const { data, error } = await storage().createSignedUrls(shown.map((i) => `${deckFolder(ref)}/${assetName(i + 1)}`), SIGNED_SECONDS);
  if (error) throw new Error(`Stockage des slides : ${error.message}`);
  const links: (string | null)[] = sheet.assets.map(() => null);
  shown.forEach((i, k) => {
    links[i] = data?.[k]?.signedUrl || null;
  });
  return { links, name: `sheet-${Math.floor(Date.now() / 1000) + SIGNED_SECONDS}.json` };
}

/** The illustrations of a deck, `pictures[i]` for asset i + 1. */
export async function saveSheet(ref: DeckRef, pictures: readonly (SlicedAsset | null)[], telemetry: Record<string, unknown>): Promise<void> {
  await Promise.all(pictures.map((picture, i) => (picture ? putOnce(`${deckFolder(ref)}/${assetName(i + 1)}`, picture.webp, "image/webp") : null)));
  const sheet = { assets: pictures.map((picture) => (picture ? { w: picture.final_w, h: picture.final_h, bg: picture.sampled_bg_hex, fade: picture.fade } : null)), telemetry };
  const { links, name } = await signSheet(ref, sheet);
  await putJson(`${deckFolder(ref)}/${name}`, { ...sheet, links } satisfies StoredSheet);
}

// ─── reading ───────────────────────────────────────────────────────────────

const NO_IMAGES = (): null[] => Array.from({ length: ASSET_COUNT }, () => null);

function sheetState(files: Files): { state: SheetState; file?: string; until: number } {
  const signed = Array.from(files.keys())
    .flatMap((name) => {
      const until = Number(/^sheet-(\d+)\.json$/.exec(name)?.[1]);
      return until ? [{ name, until }] : [];
    })
    .sort((a, b) => b.until - a.until)[0];
  if (signed) return { state: "ready", file: signed.name, until: signed.until };
  if (files.has("sheet-failed.json")) return { state: "failed", until: 0 };
  const claimed = files.get("claim.json");
  // Taken long ago without a result: it is lost, and it is never paid for twice.
  if (claimed !== undefined) return { state: isFresh(claimed) ? "drawing" : "failed", until: 0 };
  return { state: "pending", until: 0 };
}

async function readImages(ref: DeckRef, files: Files): Promise<{ sheet: SheetState; images: (SlideAsset | null)[] }> {
  const { state, file, until } = sheetState(files);
  if (state !== "ready" || !file) return { sheet: state, images: NO_IMAGES() };
  const stored = (await getJson(`${deckFolder(ref)}/${file}`)) as StoredSheet | null | undefined;
  if (stored === undefined) throw new Error(`Stockage des slides : ${file} illisible`);
  if (!Array.isArray(stored?.assets) || !Array.isArray(stored?.links)) return { sheet: "failed", images: NO_IMAGES() };
  let { links } = stored;
  if (until - Date.now() / 1000 < RENEW_SECONDS) {
    try {
      const renewed = await signSheet(ref, stored);
      links = renewed.links;
      if (await putJson(`${deckFolder(ref)}/${renewed.name}`, { ...stored, links })) await storage().remove([`${deckFolder(ref)}/${file}`]);
    } catch (error) {
      console.error("[studio-slides] liens non renouvelés :", error instanceof Error ? error.message : error);
    }
  }
  return { sheet: "ready", images: NO_IMAGES().map((_, i) => (stored.assets[i] && links[i] ? { ...stored.assets[i], src: links[i] } : null)) };
}

/** Where a course's slides are: the deck to show, and the generation under way. */
export async function readSlides(userId: string, courseId: number): Promise<SlidesStatus> {
  const course = await list(courseFolder(userId, courseId));
  const locked = isFresh(course.get("lock.json"));
  let running: SlidesStatus["running"] = null;
  for (const deckId of deckIdsIn(course).slice(0, 4)) {
    const ref = { userId, courseId, deckId };
    const files = await list(deckFolder(ref));
    if (!files.has("deck.json")) {
      const started = files.get("job.json");
      if (!running && locked && isFresh(started)) {
        const job = (await getJson(`${deckFolder(ref)}/job.json`)) as { language?: unknown } | null;
        running = { deckId, language: parseSlidesLanguage(job?.language), startedAt: new Date(started ?? 0).toISOString(), outlined: files.has("assets.json"), sheet: sheetState(files).state };
      }
      continue;
    }
    const [raw, images] = await Promise.all([getJson(`${deckFolder(ref)}/deck.json`), readImages(ref, files)]);
    // Listed but not served: the storage is failing, the deck is not gone.
    if (raw === undefined) throw new Error("Stockage des slides : deck.json illisible");
    const parsed = SlidesDeckSchema.safeParse(raw);
    if (parsed.success) return { running, current: { deck: parsed.data, ...images } satisfies DeckView };
    console.error(`[studio-slides] deck ${deckId} illisible :`, parsed.error.issues[0]?.message);
  }
  return { running, current: null };
}

// ─── cleaning ──────────────────────────────────────────────────────────────

export const removeDeck = (ref: DeckRef) => removeStorageFolder(getSupabaseAdmin(), SLIDES_BUCKET, deckFolder(ref));

/** Every deck of a course. */
export const removeCourseDecks = (userId: string, courseId: number) => removeStorageFolder(getSupabaseAdmin(), SLIDES_BUCKET, courseFolder(userId, courseId));

/** After a new deck: the course's older ones, and the decks of courses the student has deleted since. Best effort. */
export async function sweepDecks({ userId, courseId, deckId }: DeckRef): Promise<void> {
  try {
    const older = deckIdsIn(await list(courseFolder(userId, courseId))).filter((id) => id < deckId);
    for (const id of older) await removeDeck({ userId, courseId, deckId: id });

    const courses = Array.from((await list(userId)).keys()).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0 && id !== courseId);
    if (courses.length === 0) return;
    const { data, error } = await getSupabaseAdmin().from("studio_courses").select("id").eq("user_id", userId).in("id", courses).returns<{ id: number }[]>();
    // Only what the database says is gone, never on a doubt.
    if (error || !data) return;
    const alive = new Set(data.map((row) => Number(row.id)));
    for (const id of courses) if (!alive.has(id)) await removeCourseDecks(userId, id);
  } catch (error) {
    console.error("[studio-slides] ménage incomplet :", error instanceof Error ? error.message : error);
  }
}
