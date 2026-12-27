import { createHash } from "node:crypto";
import { removeStorageFolder } from "@/lib/storage-cleanup";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { deckIdOf, deckKey, editionOf } from "@/lib/slides/cache-key";
import { ASSET_COUNT, DECK_LANGUAGES, choiceOf, type DeckLanguage } from "@/lib/slides/constants";
import { normalizeOutline, storedOutline, type DeckOutline } from "@/lib/slides/normalize";
import { AssetSheetSchema, DECK_ID_RE, SlidesDeckSchema, type AssetSheet, type SlidesDeck } from "@/lib/slides/schema";
import type { SlicedAsset } from "@/lib/slides/sheet";
import type { DeckMark, DeckView, SheetState, SlideAsset, SlidesStatus } from "@/lib/slides/types";

/**
 * Studio « Slides » — where a deck lives: one PRIVATE bucket. No storage
 * policy opens it, so a browser can neither list nor read it: every access
 * goes through the server, which hands out signed links to the illustrations.
 *
 * A deck is made once for everybody who has the same course
 * (lib/slides/cache-key.ts). It knows nothing of any student: neither who
 * asked for it first, nor their title, nor their notes.
 *
 *   shared/{key}/lock.json          someone is writing it
 *               /outline.json       the plan and the twelve illustrations ordered
 *               /deck.json          the finished texts
 *               /refused.json       the contract refused them: the next writing has a key of its own
 *               /claim.json         the image call of this sheet was taken (claim-2.json: of the second one)
 *               /sheet-failed.json  it gave nothing
 *               /retry-1.json       a new creation may order a second sheet
 *               /asset-NN.webp      the illustrations
 *               /sheet-{t}.json     their sizes and links, valid until t
 *
 * In their own folder, a student only has the key of the decks they may read.
 * The server writes it after reading the course in their account, and it is
 * the only way to a shared deck. Deleting the slides, the course or the
 * account removes what is here and nothing else.
 *
 *   {user}/{course}/lock.json         a creation is running
 *                  /link-{key}.json   this course's deck
 *                  /{deckId}/…        a deck from before the shared ones: this student's alone
 *
 * The French and the English slides of a course are two decks that ignore
 * each other: each has its key, and in the student's folder its own lock and
 * link (lock-en.json, link-en-{key}.json). Creating or deleting one never
 * touches the other.
 *
 * Every file is written once and never changed, so no cache between the
 * server and the storage can serve an older state; what exists says where
 * the deck is. The finished deck and its links are also two rows of
 * `ai_generation_ledger`, read in one query. A pending row there is the
 * strict lock that the storage, which looks and then writes, cannot give:
 * one primary key, one winner. Without that table the files decide alone.
 */

export const SLIDES_BUCKET = "studio-slide-decks";

/** Past this, a generation without a result is over: its function no longer runs. */
export const JOB_STALE_MS = 6 * 60_000;
const SIGNED_SECONDS = 7 * 24 * 3600;
/** Links are renewed when less than this is left: the browser keeps its cached pictures until then. */
const RENEW_SECONDS = 36 * 3600;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
/** Written once: nothing between the storage and the reader ever has to ask again. */
const FOR_EVER = "31536000, immutable";
/** Sheets one deck may order in all: the first, then one per NEW creation after a sheet that gave nothing. */
const MAX_SHEETS = 3;
/** Writings of one course before the last one is simply tried again. */
const MAX_ROUNDS = 4;

type Files = Map<string, number>;

/** Where a deck's files are. `key` is null for a deck from before the shared ones. */
export interface DeckPlace {
  folder: string;
  key: string | null;
}

const storage = () => getSupabaseAdmin().storage.from(SLIDES_BUCKET);
const shared = (key: string): DeckPlace & { key: string } => ({ folder: `shared/${key}`, key });
const courseFolder = (userId: string, courseId: number) => `${userId}/${courseId}`;
/** French keeps the plain names. */
const inLanguage = (name: string, language: DeckLanguage) => (language === "fr" ? name : `${name}-${language}`);
const lockName = (language: DeckLanguage) => `${inLanguage("lock", language)}.json`;
const linkPath = (userId: string, courseId: number, language: DeckLanguage, key: string) => `${courseFolder(userId, courseId)}/${inLanguage("link", language)}-${key}.json`;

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
  const { error } = await storage().upload(path, body, { contentType, cacheControl: FOR_EVER, upsert: false });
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

const isFresh = (time: number | undefined) => time !== undefined && Date.now() - time < JOB_STALE_MS;

/** Takes a folder's lock file, or the one of a function that stopped without giving it back. */
async function takeLock(folder: string, name = lockName("fr")): Promise<boolean> {
  const path = `${folder}/${name}`;
  if (await putJson(path, {})) return true;
  if (isFresh((await list(folder)).get(name))) return false;
  await storage().remove([path]);
  return putJson(path, {});
}

async function dropLock(folder: string, name = lockName("fr")): Promise<void> {
  const { error } = await storage().remove([`${folder}/${name}`]);
  if (error) console.error("[studio-slides] verrou non rendu :", error.message);
}

// ─── rows ──────────────────────────────────────────────────────────────────

/** Server-only table (RLS on, no policy): supabase/migrations/20261008_ai_generation_ledger.sql. */
const rows = () => getSupabaseAdmin().from("ai_generation_ledger");
const DECK_ROWS = "slides-deck";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const sheetRow = (key: string) => hash(`slides-pictures|${key}`);
const courseRow = (userId: string, courseId: number, language: DeckLanguage) => hash(inLanguage(`slides-course|${userId}|${courseId}`, language));
/** A pending row nobody finished leaves with the table's own cleaning. */
const PENDING_MS = 24 * 3600_000;
const NO_TABLE_PAUSE_MS = 10 * 60_000;
let noTableUntil = 0;

/** The table did not answer: the files decide alone. One that does not exist is left alone for a while. */
function noRows(error: { code?: string; message: string }): null {
  if (error.code === "42P01" || error.code === "PGRST205") noTableUntil = Date.now() + NO_TABLE_PAUSE_MS;
  console.error("[studio-slides] base :", error.code ?? "", error.message);
  return null;
}

/** "mine": this call holds the row until dropRow, or for JOB_STALE_MS. "theirs": someone else does. "ready": what it was for is made. */
async function claimRow(key: string, namespace: string): Promise<"mine" | "theirs" | "ready" | null> {
  const now = Date.now();
  if (now < noTableUntil) return null;
  const lease = { lease_until: new Date(now + JOB_STALE_MS).toISOString(), expires_at: new Date(now + PENDING_MS).toISOString() };
  const { data: row, error } = await rows().select("status").eq("key", key).maybeSingle<{ status: string }>();
  if (error) return noRows(error);
  if (row?.status === "ready") return "ready";
  if (!row) {
    const { error: refused } = await rows().insert({ key, namespace, status: "pending", ...lease });
    if (!refused) return "mine";
    return refused.code === "23505" ? "theirs" : noRows(refused);
  }
  // The row of a function that stopped without a word: to one of those who ask, never to two.
  const at = new Date(now).toISOString();
  const { data, error: refused } = await rows().update({ ...lease, updated_at: at }).eq("key", key).eq("status", "pending").lt("lease_until", at).select("key");
  if (refused) return noRows(refused);
  return data.length > 0 ? "mine" : "theirs";
}

async function dropRow(key: string): Promise<void> {
  if (Date.now() < noTableUntil) return;
  const { error } = await rows().delete().eq("key", key).eq("status", "pending");
  if (error) noRows(error);
}

async function storeRow(key: string, namespace: string, value: unknown): Promise<void> {
  if (Date.now() < noTableUntil) return;
  const row = { key, namespace, status: "ready", value, lease_until: null, expires_at: null, output_chars: JSON.stringify(value).length, updated_at: new Date().toISOString() };
  const { error } = await rows().upsert(row, { onConflict: "key" });
  if (error) noRows(error);
}

/** When each of these shared decks was finished. Those that are not have no entry. */
async function finishedAmong(keys: string[]): Promise<Map<string, number>> {
  const finished = new Map<string, number>();
  if (keys.length === 0) return finished;
  if (Date.now() >= noTableUntil) {
    const { data, error } = await rows().select("key, updated_at").in("key", keys).eq("status", "ready").returns<{ key: string; updated_at: string }[]>();
    if (error) noRows(error);
    for (const row of data ?? []) finished.set(row.key, Date.parse(row.updated_at) || 0);
  }
  const unknown = keys.filter((key) => !finished.has(key));
  await Promise.all(
    unknown.map(async (key) => {
      const time = (await list(shared(key).folder)).get("deck.json");
      if (time !== undefined) finished.set(key, time);
    })
  );
  return finished;
}

/** The finished ones among these rows. */
async function readRows(keys: string[]): Promise<Map<string, unknown>> {
  if (Date.now() < noTableUntil) return new Map();
  const { data, error } = await rows().select("key, value").in("key", keys).eq("status", "ready").returns<{ key: string; value: unknown }[]>();
  if (error) noRows(error);
  return new Map((data ?? []).map((row) => [row.key, row.value]));
}

// ─── one student, one course, one language ─────────────────────────────────

/** Takes the course's lock in this language, or returns false when a creation already holds it. */
export async function lockCourse(userId: string, courseId: number, language: DeckLanguage): Promise<boolean> {
  await ensureBucket();
  const course = courseRow(userId, courseId, language);
  const row = await claimRow(course, "slides-course");
  if (row === "theirs") return false;
  let held = false;
  try {
    held = await takeLock(courseFolder(userId, courseId), lockName(language));
  } finally {
    if (!held && row === "mine") await dropRow(course);
  }
  return held;
}

export async function unlockCourse(userId: string, courseId: number, language: DeckLanguage): Promise<void> {
  await dropLock(courseFolder(userId, courseId), lockName(language));
  await dropRow(courseRow(userId, courseId, language));
}

/** Gives a student the deck of a course the server has just read in their account. */
export async function linkDeck(userId: string, courseId: number, language: DeckLanguage, key: string): Promise<void> {
  await putJson(linkPath(userId, courseId, language, key), {});
}

export async function unlinkDeck(userId: string, courseId: number, language: DeckLanguage, key: string): Promise<void> {
  const { error } = await storage().remove([linkPath(userId, courseId, language, key)]);
  if (error) console.error("[studio-slides] lien non retiré :", error.message);
}

/** The keys a course's folder gives in this language and when each was given, the newest first. */
function linksIn(files: Files, language: DeckLanguage): { key: string; time: number }[] {
  const link = new RegExp(`^${inLanguage("link", language)}-([0-9a-f]{64})\\.json$`);
  return Array.from(files)
    .flatMap(([name, time]) => {
      const key = link.exec(name)?.[1];
      return key ? [{ key, time }] : [];
    })
    .sort((a, b) => b.time - a.time);
}

/** Decks from before the shared ones, the newest first. */
const ownDecksIn = (files: Files) => Array.from(files.keys()).filter((name) => DECK_ID_RE.test(name)).sort().reverse();
const ownPlace = (userId: string, courseId: number, deckId: string): DeckPlace => ({ folder: `${courseFolder(userId, courseId)}/${deckId}`, key: null });

/** The same, read: only the deck itself says its language. */
const readOwnDecks = (userId: string, courseId: number, files: Files) =>
  Promise.all(
    ownDecksIn(files).map(async (deckId) => {
      const place = ownPlace(userId, courseId, deckId);
      return { deckId, folder: place.folder, deck: await readDeckFile(place, await list(place.folder)) };
    })
  );

/** Where a deck of this student's course is, or null: nobody reaches a deck otherwise than through their own folder. */
export async function findDeck(userId: string, courseId: number, deckId: string): Promise<DeckPlace | null> {
  const files = await list(courseFolder(userId, courseId));
  const link = DECK_LANGUAGES.flatMap((language) => linksIn(files, language)).find(({ key }) => deckIdOf(key) === deckId);
  if (link) return shared(link.key);
  return ownDecksIn(files).includes(deckId) ? ownPlace(userId, courseId, deckId) : null;
}

// ─── writing a shared deck ─────────────────────────────────────────────────

/** Under which key a course's deck is made: a new one after each deck that the contract refused, so that nothing of it is used again. */
export async function openWriting(content: string, language: DeckLanguage): Promise<{ key: string; edition: string }> {
  for (let round = 1; ; round += 1) {
    const edition = editionOf(round);
    const key = deckKey(content, language, edition);
    if (round === MAX_ROUNDS || !(await list(shared(key).folder)).has("refused.json")) return { key, edition };
  }
}

/** The right to write a deck. "mine": until releaseDeck. "theirs": someone is writing it. "made": there is nothing to write. */
export async function claimDeck(key: string): Promise<"mine" | "theirs" | "made"> {
  const { folder } = shared(key);
  const row = await claimRow(key, DECK_ROWS);
  if (row === "ready") return "made";
  let held = false;
  let claim: "mine" | "theirs" | "made" | null = null;
  try {
    held = row !== "theirs" && (await takeLock(folder));
    // Looked at under the lock: a deck that was being saved a moment ago is seen.
    if ((await list(folder)).has("deck.json")) {
      claim = "made";
      // Its row was lost: written again from the file.
      const deck = row === "mine" ? parseDeck(await getJson(`${folder}/deck.json`)) : null;
      if (deck) await storeRow(key, DECK_ROWS, deck);
    } else claim = held ? "mine" : "theirs";
    return claim;
  } finally {
    if (claim !== "mine") {
      if (held) await dropLock(folder);
      if (row === "mine") await dropRow(key);
    }
  }
}

export async function releaseDeck(key: string): Promise<void> {
  await dropLock(shared(key).folder);
  await dropRow(key);
}

/** What someone else is writing, seen from outside. */
export async function watchDeck(key: string): Promise<{ made: boolean; outlined: boolean; held: boolean }> {
  const files = await list(shared(key).folder);
  return { made: files.has("deck.json"), outlined: files.has("outline.json"), held: isFresh(files.get("lock.json")) };
}

const parseOutline = (value: unknown): DeckOutline | null => {
  try {
    return value ? normalizeOutline(value) : null;
  } catch {
    return null;
  }
};

/** The outline a writing that did not end left behind: its illustrations may already be drawn. */
export const readOutline = async (key: string): Promise<DeckOutline | null> => parseOutline(await getJson(`${shared(key).folder}/outline.json`));

/** Keeps the outline, and returns the one that is kept: the illustrations are ordered from it. */
export async function saveOutline(key: string, outline: DeckOutline): Promise<DeckOutline> {
  if (await putJson(`${shared(key).folder}/outline.json`, storedOutline(outline))) return outline;
  const kept = await readOutline(key);
  if (!kept) throw new Error("Stockage des slides : outline.json illisible");
  return kept;
}

export async function saveDeck(key: string, deck: SlidesDeck): Promise<void> {
  if (await putJson(`${shared(key).folder}/deck.json`, deck)) await storeRow(key, DECK_ROWS, deck);
}

export async function refuseDeck(key: string): Promise<void> {
  await putJson(`${shared(key).folder}/refused.json`, {});
}

/** One more student served by a deck that is already made (the table's own count of the calls it saved). */
export async function countReuse(key: string): Promise<void> {
  if (Date.now() < noTableUntil) return;
  const { error } = await getSupabaseAdmin().rpc("ai_ledger_record_hit", { p_key: key });
  if (error) console.error("[studio-slides] réutilisation non comptée :", error.message);
}

// ─── its illustrations ─────────────────────────────────────────────────────

/** The first sheet has the plain name, the next ones a number. */
const ofSheet = (name: string, sheet: number, extension = "json") => `${name}${sheet > 1 ? `-${sheet}` : ""}.${extension}`;
const assetName = (index: number, sheet: number) => ofSheet(`asset-${String(index).padStart(2, "0")}`, sheet, "webp");

/** Where the illustrations are. `sheet`: which one is in question, from 1. */
function sheetState(files: Files): { state: SheetState; sheet: number; until: number } {
  let sheet = 1;
  while (files.has(`retry-${sheet}.json`)) sheet += 1;
  const until = Math.max(0, ...Array.from(files.keys(), (name) => Number(/^sheet-(\d+)\.json$/.exec(name)?.[1] ?? 0)));
  if (until > 0) return { state: "ready", sheet, until };
  const claimed = files.get(ofSheet("claim", sheet));
  // Taken long ago without a result: it is lost, and it is never paid for twice.
  const failed = files.has(ofSheet("sheet-failed", sheet)) || (claimed !== undefined && !isFresh(claimed));
  return { state: failed ? "failed" : claimed !== undefined ? "drawing" : "pending", sheet, until };
}

/** The twelve illustrations a deck ordered, or null. */
export async function readAssets({ folder, key }: DeckPlace): Promise<AssetSheet | null> {
  if (key) return (await readOutline(key))?.sheet ?? null;
  const parsed = AssetSheetSchema.safeParse(await getJson(`${folder}/assets.json`));
  return parsed.success ? parsed.data : null;
}

/**
 * The right to the only image call of a sheet: given once, ever. The claim
 * file is what lasts, but two requests of the same instant could both write
 * it: the database row lets exactly one through. Returns the sheet's number,
 * or null when it is taken, drawn or lost.
 */
export async function claimSheet({ folder }: DeckPlace): Promise<number | null> {
  const { state, sheet } = sheetState(await list(folder));
  if (state !== "pending") return null;
  const ticket = hash(`slides-sheet|${folder}${sheet > 1 ? `|${sheet}` : ""}`);
  const row = await claimRow(ticket, "slides-ticket");
  if (row === "theirs" || row === "ready") return null;
  try {
    return (await putJson(`${folder}/${ofSheet("claim", sheet)}`, {})) ? sheet : null;
  } catch (failure) {
    // Nothing was claimed: the deck may ask again.
    await dropRow(ticket);
    throw failure;
  }
}

export async function failSheet({ folder }: DeckPlace, sheet: number, reason: string): Promise<void> {
  await putJson(`${folder}/${ofSheet("sheet-failed", sheet)}`, { reason });
}

/** Called by a NEW creation only: when the last sheet gave nothing, another one may be ordered. Nothing ever retries by itself. */
export async function allowNewSheet(key: string): Promise<void> {
  const { folder } = shared(key);
  const { state, sheet } = sheetState(await list(folder));
  if (state === "failed" && sheet < MAX_SHEETS) await putJson(`${folder}/retry-${sheet}.json`, {});
}

interface StoredSheet {
  /** Which sheet of the deck: absent on the first ones made. */
  sheet?: number;
  /** When the links end, in seconds. Absent on the first ones made: their file says it. */
  until?: number;
  assets: (Omit<SlideAsset, "src"> | null)[];
  links: (string | null)[];
  telemetry: Record<string, unknown>;
}

const parseSheet = (value: unknown): StoredSheet | null => {
  const stored = value as StoredSheet | null | undefined;
  return Array.isArray(stored?.assets) && Array.isArray(stored?.links) ? stored : null;
};

/** Signs the links of a sheet, and writes them down for everybody who has the deck. */
async function publishSheet({ folder, key }: DeckPlace, sheet: StoredSheet): Promise<StoredSheet> {
  const shown = sheet.assets.flatMap((asset, i) => (asset ? [i] : []));
  const { data, error } = await storage().createSignedUrls(shown.map((i) => `${folder}/${assetName(i + 1, sheet.sheet ?? 1)}`), SIGNED_SECONDS);
  if (error) throw new Error(`Stockage des slides : ${error.message}`);
  const links = sheet.assets.map((_, i) => data?.[shown.indexOf(i)]?.signedUrl || null);
  const signed: StoredSheet = { ...sheet, until: Math.floor(Date.now() / 1000) + SIGNED_SECONDS, links };
  await putJson(`${folder}/sheet-${signed.until}.json`, signed);
  if (key) await storeRow(sheetRow(key), "slides-sheet", signed);
  return signed;
}

/** The illustrations of a sheet, `pictures[i]` for asset i + 1. */
export async function saveSheet(place: DeckPlace, sheet: number, pictures: readonly (SlicedAsset | null)[], telemetry: Record<string, unknown>): Promise<void> {
  await Promise.all(pictures.map((picture, i) => (picture ? putOnce(`${place.folder}/${assetName(i + 1, sheet)}`, picture.webp, "image/webp") : null)));
  const assets = pictures.map((picture) => (picture ? { w: picture.final_w, h: picture.final_h, bg: picture.sampled_bg_hex, fade: picture.fade } : null));
  await publishSheet(place, { sheet, assets, links: [], telemetry });
}

// ─── reading ───────────────────────────────────────────────────────────────

type Pictures = Pick<DeckView, "sheet" | "images">;

const noImages = (): null[] => Array.from({ length: ASSET_COUNT }, () => null);

function parseDeck(value: unknown): SlidesDeck | null {
  if (value === undefined || value === null) return null;
  const parsed = SlidesDeckSchema.safeParse(value);
  if (!parsed.success) console.error("[studio-slides] deck illisible :", parsed.error.issues[0]?.message);
  return parsed.success ? parsed.data : null;
}

/** A sheet with links that work: signed again when they are about to end. */
async function showSheet(place: DeckPlace, stored: StoredSheet, until: number): Promise<Pictures> {
  let { links } = stored;
  if (until - Date.now() / 1000 < RENEW_SECONDS) {
    try {
      ({ links } = await publishSheet(place, stored));
      await storage().remove([`${place.folder}/sheet-${until}.json`]);
    } catch (error) {
      console.error("[studio-slides] liens non renouvelés :", error instanceof Error ? error.message : error);
    }
  }
  const images = noImages().map((_, i): SlideAsset | null => {
    const asset = stored.assets[i];
    const src = links[i];
    return asset && src ? { ...asset, src } : null;
  });
  return { sheet: "ready", images };
}

async function readPictures(place: DeckPlace, files: Files): Promise<Pictures> {
  const { state, until } = sheetState(files);
  if (state !== "ready") return { sheet: state, images: noImages() };
  const raw = await getJson(`${place.folder}/sheet-${until}.json`);
  if (raw === undefined) throw new Error("Stockage des slides : planche illisible");
  const stored = parseSheet(raw);
  return stored ? showSheet(place, stored, until) : { sheet: "failed", images: noImages() };
}

async function readDeckFile({ folder }: DeckPlace, files: Files): Promise<SlidesDeck | null> {
  if (!files.has("deck.json")) return null;
  const raw = await getJson(`${folder}/deck.json`);
  // Listed but not served: the storage is failing, the deck is not gone.
  if (raw === undefined) throw new Error("Stockage des slides : deck.json illisible");
  return parseDeck(raw);
}

/** A shared deck: in one query once it is finished, else as far as its files say. */
async function readShared(key: string): Promise<Pictures & { deck: SlidesDeck | null; outlined: boolean }> {
  const place = shared(key);
  const stored = await readRows([key, sheetRow(key)]);
  const deck = parseDeck(stored.get(key));
  const sheet = parseSheet(stored.get(sheetRow(key)));
  if (deck && sheet?.until) return { deck, outlined: true, ...(await showSheet(place, sheet, sheet.until)) };
  const files = await list(place.folder);
  const [found, pictures] = await Promise.all([deck ?? readDeckFile(place, files), readPictures(place, files)]);
  return { deck: found, outlined: files.has("outline.json"), ...pictures };
}

/** Is a finished deck really there, in a form this version of the app can show? */
export const hasDeck = async (key: string): Promise<boolean> => (await readShared(key)).deck !== null;

/** Since when a student has a deck: the day it was given to them, or finished when that came later. */
const since = (given: number, finished: number) => new Date(Math.max(given, finished)).toISOString();

/** Where a course's slides are in one language: the deck to show, and the creation under way. */
export async function readSlides(userId: string, courseId: number, language: DeckLanguage): Promise<SlidesStatus> {
  const files = await list(courseFolder(userId, courseId));
  const lockedAt = files.get(lockName(language));
  let running: SlidesStatus["running"] = null;
  for (const { key, time } of linksIn(files, language)) {
    const { deck, outlined, ...pictures } = await readShared(key);
    if (deck) return { running, current: { deck, at: since(time, Date.parse(deck.created_at) || 0), ...pictures } };
    if (isFresh(lockedAt)) running ??= { deckId: deckIdOf(key), startedAt: new Date(lockedAt ?? 0).toISOString(), outlined, sheet: pictures.sheet };
  }
  for (const deckId of ownDecksIn(files).slice(0, 4)) {
    const place = ownPlace(userId, courseId, deckId);
    const own = await list(place.folder);
    const [deck, pictures] = await Promise.all([readDeckFile(place, own), readPictures(place, own)]);
    if (deck && choiceOf(deck.language) === language) return { running, current: { deck, at: deck.created_at, ...pictures } };
  }
  return { running, current: null };
}

/** The finished decks of a course in every language, without reading what they hold. `making`: a creation is under way. */
export async function listDecks(userId: string, courseId: number): Promise<{ decks: DeckMark[]; making: boolean }> {
  const files = await list(courseFolder(userId, courseId));
  const links = DECK_LANGUAGES.flatMap((language) => linksIn(files, language).map((link) => ({ ...link, language })));
  const [finished, own] = await Promise.all([finishedAmong(links.map(({ key }) => key)), readOwnDecks(userId, courseId, files)]);
  const found = [
    ...links.flatMap(({ key, time, language }): DeckMark[] => {
      const made = finished.get(key);
      return made === undefined ? [] : [{ deckId: deckIdOf(key), language, at: since(time, made) }];
    }),
    ...own.flatMap(({ deckId, deck }): DeckMark[] => (deck ? [{ deckId, language: deck.language, at: deck.created_at }] : [])),
  ];
  // One per choice: the one readSlides shows.
  const decks = DECK_LANGUAGES.flatMap((language) => found.find((deck) => choiceOf(deck.language) === language) ?? []);
  return { decks, making: DECK_LANGUAGES.some((language) => isFresh(files.get(lockName(language)))) };
}

// ─── cleaning ──────────────────────────────────────────────────────────────

/** Everything a student has for a course. */
const removeCourseDecks = (userId: string, courseId: number) => removeStorageFolder(getSupabaseAdmin(), SLIDES_BUCKET, courseFolder(userId, courseId));

/** What a student has for a course in one language, `kept` excepted. The shared decks stay: others read them. False when something is left. */
export async function removeDecks(userId: string, courseId: number, language: DeckLanguage, kept?: string): Promise<boolean> {
  const files = await list(courseFolder(userId, courseId));
  const links = linksIn(files, language).filter(({ key }) => key !== kept);
  const own = (await readOwnDecks(userId, courseId, files)).filter(({ deck }) => choiceOf(deck?.language ?? "fr") === language);
  let complete = true;
  if (links.length > 0) {
    const { error } = await storage().remove(links.map(({ key }) => linkPath(userId, courseId, language, key)));
    if (error) console.error("[studio-slides] liens non retirés :", error.message);
    complete = !error;
  }
  for (const { folder } of own) complete = (await removeStorageFolder(getSupabaseAdmin(), SLIDES_BUCKET, folder)).complete && complete;
  return complete;
}

/** After a creation: what the earlier ones left without a deck, and the folders of courses the student has deleted since. Best effort. */
export async function sweepDecks(userId: string, courseId: number, language: DeckLanguage, key: string): Promise<void> {
  try {
    await removeDecks(userId, courseId, language, key);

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
