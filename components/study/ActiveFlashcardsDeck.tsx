"use client";

/**
 * "Flashcards" tab (see app/study/page.tsx) — a NotebookLM-style flip-card
 * deck, studied in BATCHES of 50 cards MIXED across every selected course
 * (the courses ticked in FlashcardCoursePicker, or every course of the
 * activated modules when none is ticked).
 *
 * Endless flow, no blocking "Bravo" screen:
 *  - the opening batch is the student's previously served cards, the ones to
 *    see again first (/api/flashcards/pool, lib/study/card-memory.ts), topped
 *    up with new ones if there are fewer than 50;
 *  - every later batch comes from /api/flashcards/generate, which pools the
 *    unseen cards of all selected courses, shuffles them (Fisher-Yates) and
 *    samples 50 round-robin across the courses — and, when the selection runs low, first EXTENDS a course's set
 *    with brand-new AI cards (stored for every later student). So there is
 *    always a next batch;
 *  - the next batch is PREFETCHED in the background once 5 cards remain, so
 *    "Continuer" at the end of a batch is instant;
 *  - whatever would use one of the student's generations is ASKED first
 *    (CreateCardsAsk), at the opening as near the end of a batch: only cards
 *    that cost nothing are ever fetched without a word.
 *
 * Bounded by construction: at most the current batch + one prefetched batch
 * live in memory; one request in flight at a time (ref guard); every request
 * is aborted on unmount / selection or language change and its late result
 * ignored, so nothing can setState after unmount or double-fetch.
 *
 * Content language = the global AI-content language (store/useLanguageStore.ts);
 * changing it starts a session in the new language.
 *
 * Resume-where-left-off: the current batch + index + score + batch number are
 * mirrored into localStorage (per user, per selection, per language). The
 * prefetched batch is not — it is re-requested on return. A deep-linked
 * push-notification card (`?cardId=`) bypasses the saved session.
 * The tab opens ON that saved session, in its first frame; the server is then
 * asked whether it still is the right one (same selection, no newer progress
 * from another device). Never rendered on the server (components/study/panels.tsx).
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { Layers, Loader2, AlertTriangle, LogIn, Lock, ArrowRight, RotateCcw, Sparkles, Flame, Gauge, Zap, Activity, Trophy, Timer } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { CyberPanel, CyberStat, NeonRing } from "@/components/cyber/primitives";
import { FlashcardPlaceholder, FlipFlashcard, type FlashcardRating, type GradeFeedback } from "@/components/study/FlipFlashcard";
import { FlashcardCoursePicker } from "@/components/study/FlashcardCoursePicker";
import { AiLanguageSelect } from "@/components/course/workspace/AiLanguageSelect";
import { createClient } from "@/lib/supabase/client";
import { cardRatings, rateCard } from "@/lib/study/card-ratings";
import { flashcardSelectionChanged, settleFlashcardSelection } from "@/lib/study/flashcard-selection";
import { deleteSyncDoc, fetchSyncNamespace, putSyncDoc, type SyncedValue } from "@/lib/user-sync";
import { onAccountLeft } from "@/lib/account-memory";
import { useAuth } from "@/providers/AuthProvider";
import { useLanguage, type Language } from "@/providers/LanguageProvider";
import { useLanguageStore, type ContentLanguage } from "@/store/useLanguageStore";
import { chooseGenerationLanguage } from "@/lib/generation-language-gate";
import { tStudyTools } from "@/lib/translations/studyTools";
import { useTourBlocker } from "@/lib/onboarding/onboarding-context";
import type { FlashcardPoolItem } from "@/types/flashcard";

/** How long the "Bien joué !" / "Pas grave" confirmation stays before the deck advances. */
const GRADE_FEEDBACK_MS = 550;

/** One batch — mirrors BATCH_SIZE in app/api/flashcards/generate/route.ts and MAX_POOL_SIZE in /pool. */
const BATCH_SIZE = 50;

/** The next batch is requested once this many cards (or fewer) remain in the current one. */
const PREFETCH_AT_REMAINING = 5;

type Status = "loading" | "needs-auth" | "error" | "no-modules-active" | "empty-pool" | "to-create" | "quota-exceeded" | "ready";

/** State of the NEXT batch (the one shown after "Continuer"). `unchecked`: the resumed deck is still being checked with the server, nothing is asked for yet. `ask`: it would use up to `units` generations, the student decides. */
type NextState =
  | { kind: "unchecked" }
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; items: FlashcardPoolItem[]; extended: boolean }
  | { kind: "ask"; units: number }
  | { kind: "quota" }
  | { kind: "error"; message: string };

const STORAGE_PREFIX = "medart:flashcards-session:";

/** Cross-device sync (lib/user-sync.ts): one document per selection + language. */
const SYNC_NS = "flashcards-session";

/** How long a session load waits for the server copy (then keeps the local / a fresh deck). */
const SYNC_WAIT_MS = 3000;

/** Strings introduced by the batch flow (kept here rather than in the shared translations file). */
const COPY: Record<Language, Record<string, string>> = {
  fr: {
    batchDone: "Lot terminé",
    batchLabel: "Lot",
    reviewed: "cartes révisées dans cette session",
    continue: "Continuer : {n} cartes suivantes",
    createFirstTitle: "Tes cartes ne sont pas encore écrites",
    createFirstBody: "Elles le seront à partir des cours que tu as choisis.",
    createNextTitle: "Tu as vu toutes les cartes prêtes",
    createNextBody: "De nouvelles cartes peuvent être écrites à partir de tes cours.",
    createFirst: "Écrire mes cartes",
    createNext: "Écrire de nouvelles cartes",
    costOne: "Cela compte pour 1 génération.",
    costMany: "Cela compte pour {n} générations au plus.",
    preparing: "Préparation du lot suivant…",
    extended: "De nouvelles cartes inédites ont été générées pour tes cours.",
    retry: "Réessayer",
    nextError: "Le lot suivant n'a pas pu être préparé.",
    restart: "Recommencer la session",
    liveTitle: "Mémorisation en direct",
    mastery: "Rétention",
    streak: "Série",
    best: "record",
    pace: "Rythme",
    perMinute: "cartes / min",
    hard: "Difficile",
    medium: "Moyen",
    easy: "Facile",
    noGradeYet: "Note ta première carte pour activer la télémétrie.",
  },
  en: {
    batchDone: "Batch complete",
    batchLabel: "Batch",
    reviewed: "cards reviewed this session",
    continue: "Continue: next {n} cards",
    createFirstTitle: "Your cards aren't written yet",
    createFirstBody: "They will be written from the courses you chose.",
    createNextTitle: "You have seen all the cards that were ready",
    createNextBody: "New cards can be written from your courses.",
    createFirst: "Write my cards",
    createNext: "Write new cards",
    costOne: "This counts as 1 generation.",
    costMany: "This counts as {n} generations at most.",
    preparing: "Preparing the next batch…",
    extended: "Brand-new cards were generated for your courses.",
    retry: "Try again",
    nextError: "The next batch could not be prepared.",
    restart: "Restart the session",
    liveTitle: "Live memory tracking",
    mastery: "Retention",
    streak: "Streak",
    best: "best",
    pace: "Pace",
    perMinute: "cards / min",
    hard: "Hard",
    medium: "Good",
    easy: "Easy",
    noGradeYet: "Rate your first card to start the telemetry.",
  },
};

type RatingTally = Record<FlashcardRating, number>;
const EMPTY_TALLY: RatingTally = { hard: 0, medium: 0, easy: 0 };

interface SavedSession {
  deck: FlashcardPoolItem[];
  index: number;
  score: { correct: number; incorrect: number };
  round: number;
  reviewedTotal: number;
  /** Self-ratings this session — optional so sessions saved by older versions still load. */
  ratings?: RatingTally;
  streak?: number;
  bestStreak?: number;
  /** When the session last changed (ms) — decides which device wins in cross-device sync. Absent in older saves (treated as 0). */
  savedAt?: number;
}

function parseTally(value: unknown): RatingTally {
  if (!value || typeof value !== "object") return { ...EMPTY_TALLY };
  const raw = value as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  return { hard: n(raw.hard), medium: n(raw.medium), easy: n(raw.easy) };
}

/** Per user (shared devices), per selection, per content language. */
function getStorageKey(userId: string, activeModuleIds: number[], activeCourseIds: number[], contentLanguage: ContentLanguage): string {
  const modulesPart = [...activeModuleIds].sort((a, b) => a - b).join(",");
  const coursesPart = [...activeCourseIds].sort((a, b) => a - b).join(",");
  return `${STORAGE_PREFIX}${userId}:${modulesPart}:${coursesPart}:${contentLanguage}`;
}

/** FNV-1a (32-bit, base 36) — a short, stable id for a long selection string. */
function hashString(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** Sync key = hash of the `${modules}:${courses}:${lang}` part of the storage key (the user is implied server-side). */
function syncKeyFromStorageKey(storageKey: string): string {
  const rest = storageKey.slice(STORAGE_PREFIX.length);
  return hashString(rest.slice(rest.indexOf(":") + 1));
}

/** Content fingerprint (everything but `savedAt`), so an unchanged session is never re-stamped as "newer". */
function sessionFingerprint(session: SavedSession): string {
  return JSON.stringify([
    session.deck.map((item) => item.id),
    session.index,
    session.score.correct,
    session.score.incorrect,
    session.round,
    session.reviewedTotal,
    session.ratings ? [session.ratings.hard, session.ratings.medium, session.ratings.easy] : null,
    session.streak ?? 0,
    session.bestStreak ?? 0,
  ]);
}

type SessionReconcile = { kind: "unavailable" } | { kind: "local" } | { kind: "remote"; session: SavedSession } | { kind: "deleted" };

/**
 * Newest-wins against the server copy (same rule as reconcileValue in
 * lib/user-sync.ts) but tombstone-aware: a session restarted on another
 * device AFTER this one last changed is dropped here instead of being
 * re-uploaded. "unavailable" = server unreachable / sync off (bounded by
 * SYNC_WAIT_MS) — the local copy is then used exactly as before sync existed.
 */
async function reconcileSession(syncKey: string, local: SavedSession | null): Promise<SessionReconcile> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), SYNC_WAIT_MS);
  });
  const docs = await Promise.race([fetchSyncNamespace(SYNC_NS, syncKey), timeout]);
  clearTimeout(timer);
  if (!docs) return { kind: "unavailable" };
  const doc = docs.find((d) => d.key === syncKey);
  const localSavedAt = local?.savedAt ?? 0;
  let remoteSavedAt = -1;
  if (doc?.deleted) {
    if (local && Date.parse(doc.updatedAt) > localSavedAt) return { kind: "deleted" };
  } else if (doc?.data && typeof doc.data === "object" && "savedAt" in doc.data) {
    const remote = doc.data as SyncedValue<unknown>;
    remoteSavedAt = typeof remote.savedAt === "number" ? remote.savedAt : 0;
    const session = parseSavedSession(remote.value);
    if (session && (!local || remoteSavedAt > localSavedAt)) return { kind: "remote", session: { ...session, savedAt: remoteSavedAt } };
  }
  // This device is newer (or the only copy, e.g. a session from before sync existed): upload it.
  if (local && localSavedAt > remoteSavedAt) putSyncDoc(SYNC_NS, syncKey, { value: local, savedAt: localSavedAt }, true);
  return { kind: "local" };
}

/** Removes every OTHER flashcard-session entry (other users on a shared device, older key formats). Best-effort. */
function purgeForeignFlashcardSessions(currentKey: string): void {
  try {
    for (const existingKey of Object.keys(window.localStorage)) {
      if (existingKey.startsWith(STORAGE_PREFIX) && existingKey !== currentKey) window.localStorage.removeItem(existingKey);
    }
  } catch {
    // Storage unavailable — nothing to clean up.
  }
}

function isFlashcardPoolItem(value: unknown): value is FlashcardPoolItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === "string" && typeof item.question === "string" && typeof item.answer === "string";
}

/** Defensive: a saved session from an older app version is treated as absent, never a crash. */
function loadSavedSession(key: string): SavedSession | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return parseSavedSession(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** The student who, when the server was last asked, had chosen no course at all: the tab then opens on that message. In memory only. */
let nothingChosenBy: string | null = null;
onAccountLeft(() => (nothingChosenBy = null));

interface ResumedSession {
  key: string;
  session: SavedSession;
  fingerprint: string;
}

/**
 * The session this device holds for this student, known before the server has
 * told which courses are chosen: only one is ever kept (see
 * purgeForeignFlashcardSessions).
 */
function findSavedSession(userId: string, contentLanguage: ContentLanguage): ResumedSession | null {
  try {
    const keys = Object.keys(window.localStorage).filter((key) => key.startsWith(`${STORAGE_PREFIX}${userId}:`) && key.endsWith(`:${contentLanguage}`));
    const session = keys.length === 1 ? loadSavedSession(keys[0]) : null;
    return session && { key: keys[0], session, fingerprint: sessionFingerprint(session) };
  } catch {
    return null;
  }
}

/** Validates a session read from localStorage or from the sync server. */
function parseSavedSession(value: unknown): SavedSession | null {
  if (!value || typeof value !== "object") return null;
  const parsed = value as Record<string, unknown>;
  const deck = parsed.deck;
  if (!Array.isArray(deck) || !deck.every(isFlashcardPoolItem)) return null;
  if (deck.length === 0 || deck.length > BATCH_SIZE * 2) return null;
  const index = parsed.index;
  if (typeof index !== "number" || index < 0 || index > deck.length) return null;
  const rawScore = parsed.score && typeof parsed.score === "object" ? (parsed.score as Record<string, unknown>) : null;
  const score =
    rawScore && typeof rawScore.correct === "number" && typeof rawScore.incorrect === "number"
      ? { correct: rawScore.correct, incorrect: rawScore.incorrect }
      : { correct: 0, incorrect: 0 };
  return {
    deck,
    index,
    score,
    round: typeof parsed.round === "number" && parsed.round >= 1 ? parsed.round : 1,
    reviewedTotal: typeof parsed.reviewedTotal === "number" && parsed.reviewedTotal >= 0 ? parsed.reviewedTotal : index,
    ratings: parseTally(parsed.ratings),
    streak: typeof parsed.streak === "number" && parsed.streak >= 0 ? parsed.streak : 0,
    bestStreak: typeof parsed.bestStreak === "number" && parsed.bestStreak >= 0 ? parsed.bestStreak : 0,
    ...(typeof parsed.savedAt === "number" && Number.isFinite(parsed.savedAt) ? { savedAt: parsed.savedAt } : {}),
  };
}

function saveSession(key: string, session: SavedSession): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(session));
  } catch {
    // Quota / privacy mode — resuming is a nice-to-have.
  }
}

function clearSavedSession(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Best-effort.
  }
}

async function fetchPool(
  contentLanguage: ContentLanguage,
  signal: AbortSignal
): Promise<
  | { ok: true; items: FlashcardPoolItem[]; toReview: number; activeModuleCount: number; activeModuleIds: number[]; activeCourseIds: number[] }
  | { ok: false; status: number; error?: string }
> {
  const res = await fetch(`/api/flashcards/pool?language=${contentLanguage}`, { signal }).catch(() => null);
  if (!res) return { ok: false, status: 0 };
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    return { ok: false, status: res.status, error: body?.error };
  }
  const body = await res.json().catch(() => ({}));
  const items = Array.isArray(body.items) ? body.items.filter(isFlashcardPoolItem) : [];
  return {
    ok: true,
    items,
    toReview: typeof body.toReview === "number" ? body.toReview : items.length,
    activeModuleCount: body.activeModuleCount ?? 0,
    activeModuleIds: Array.isArray(body.activeModuleIds) ? body.activeModuleIds : [],
    activeCourseIds: Array.isArray(body.activeCourseIds) ? body.activeCourseIds : [],
  };
}

/** The card a reminder notification pointed at (GET /api/flashcards/card) — null when it no longer exists. */
async function fetchLinkedCard(cardId: string, signal: AbortSignal): Promise<FlashcardPoolItem | null> {
  try {
    const res = await fetch(`/api/flashcards/card?id=${encodeURIComponent(cardId)}`, { signal });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    const card = body && typeof body === "object" ? (body as { card?: unknown }).card : null;
    return isFlashcardPoolItem(card) ? card : null;
  } catch {
    return null;
  }
}

type BatchResult =
  | { kind: "ok"; items: FlashcardPoolItem[]; extended: boolean }
  | { kind: "ask"; units: number }
  | { kind: "quota" }
  | { kind: "error"; message: string }
  | { kind: "aborted" };

/** `spend`: the student has just agreed to use their generations. Without it, a batch that would need one comes back as a question ("ask"). */
async function requestBatch(contentLanguage: ContentLanguage, signal: AbortSignal, spend: boolean): Promise<BatchResult> {
  let res: Response;
  try {
    res = await fetch("/api/flashcards/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language: contentLanguage, spend }),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return { kind: "aborted" };
    return { kind: "error", message: "Connexion impossible." };
  }
  const body = await res.json().catch(() => ({}));
  if (res.status === 403) return { kind: "quota" };
  if (!res.ok || !body?.success) return { kind: "error", message: typeof body?.error === "string" ? body.error : "Erreur serveur." };
  const items = Array.isArray(body.items) ? body.items.filter(isFlashcardPoolItem) : [];
  if (items.length === 0 && body.units > 0) return { kind: "ask", units: body.units };
  if (items.length === 0) return body.quotaReached ? { kind: "quota" } : { kind: "error", message: "Aucune carte n'a pu être préparée." };
  return { kind: "ok", items, extended: body.generated === "extension" || body.generated === "definitive" };
}

/** Nothing that uses a generation happens without this button. */
function CreateCardsAsk({ units, first = false, onAgree }: { units: number; first?: boolean; onAgree: () => void }) {
  const copy = COPY[useLanguage().language];
  return (
    <>
      <p className="text-sm font-bold text-white">{first ? copy.createFirstTitle : copy.createNextTitle}</p>
      <p className="max-w-sm text-xs text-slate-400">{first ? copy.createFirstBody : copy.createNextBody}</p>
      <button
        type="button"
        onClick={onAgree}
        className="mt-2 flex min-h-12 items-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-300 to-violet-500 px-6 text-sm font-black text-slate-950 shadow-[0_0_30px_rgba(34,211,238,0.45)] transition-transform active:scale-95"
      >
        <Sparkles className="h-4 w-4" />
        {first ? copy.createFirst : copy.createNext}
      </button>
      <p className="text-[11px] text-slate-400">{units === 1 ? copy.costOne : copy.costMany.replace("{n}", String(units))}</p>
    </>
  );
}

export function ActiveFlashcardsDeck() {
  const searchParams = useSearchParams();
  const deepLinkCardId = searchParams.get("cardId");
  const { language } = useLanguage();
  const { user } = useAuth();
  const copy = COPY[language];
  const contentLanguage = useLanguageStore((state) => state.language);

  // What this device already knows, on screen from the first frame: the saved
  // session, or that no course is chosen. Nothing right after the choice was changed.
  const [{ resumed, nothingChosen }] = useState(() => {
    if (!user || deepLinkCardId || flashcardSelectionChanged()) return { resumed: null, nothingChosen: false };
    const session = findSavedSession(user.id, contentLanguage);
    return { resumed: session, nothingChosen: session === null && nothingChosenBy === user.id };
  });
  const saved = resumed?.session;
  const [status, setStatus] = useState<Status>(saved ? "ready" : nothingChosen ? "no-modules-active" : "loading");
  const [error, setError] = useState<string | null>(null);
  const [deck, setDeck] = useState<FlashcardPoolItem[]>(saved?.deck ?? []);
  const [index, setIndex] = useState(saved?.index ?? 0);
  const [flipped, setFlipped] = useState(false);
  const [score, setScore] = useState(saved?.score ?? { correct: 0, incorrect: 0 });
  const [round, setRound] = useState(saved?.round ?? 1);
  const [reviewedTotal, setReviewedTotal] = useState(saved?.reviewedTotal ?? 0);
  const [ratings, setRatings] = useState<RatingTally>(saved?.ratings ?? { ...EMPTY_TALLY });
  const [streak, setStreak] = useState(saved?.streak ?? 0);
  const [bestStreak, setBestStreak] = useState(saved?.bestStreak ?? 0);
  // Pace is measured over THIS visit only (never persisted): grades since the deck became ready.
  const [visit, setVisit] = useState<{ startedAt: number; graded: number }>(() => ({ startedAt: saved ? Date.now() : 0, graded: 0 }));
  const [nowTick, setNowTick] = useState(0);
  const [next, setNext] = useState<NextState>({ kind: saved ? "unchecked" : "idle" });
  const [unitsToCreate, setUnitsToCreate] = useState(1);
  // The student has agreed to have their first cards written: the load that follows may use their generations, once.
  const agreedRef = useRef(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [gradeFeedback, setGradeFeedback] = useState<GradeFeedback>(null);
  const gradeFeedbackTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [storageKey, setStorageKey] = useState<string | null>(resumed?.key ?? null);
  // What is already saved for `key` — the persist effect only re-stamps
  // `savedAt` (and syncs) when the session content actually changed.
  const persistedRef = useRef<{ key: string; fingerprint: string } | null>(resumed);
  // The load that found something on screen already, and its session's key ("" when no course was chosen).
  const run = `${reloadKey}|${deepLinkCardId ?? ""}|${contentLanguage}`;
  const paintedRef = useRef(resumed || nothingChosen ? { run, key: resumed?.key ?? "" } : null);
  // Sync key of a session just restarted here — the reload must not adopt its server copy.
  const restartedSyncKeyRef = useRef<string | null>(null);

  /** Shows a saved session (local restore, another tab, or another device). */
  const applySavedSession = useCallback((saved: SavedSession) => {
    setDeck(saved.deck);
    setIndex(saved.index);
    setScore(saved.score);
    setRound(saved.round);
    setReviewedTotal(saved.reviewedTotal);
    setRatings(saved.ratings ?? { ...EMPTY_TALLY });
    setStreak(saved.streak ?? 0);
    setBestStreak(saved.bestStreak ?? 0);
    setFlipped(false);
  }, []);

  /** Another session is on its way: nothing of the one on screen stays, a grade under way included. */
  const clearSession = useCallback(() => {
    if (gradeFeedbackTimeoutRef.current) clearTimeout(gradeFeedbackTimeoutRef.current);
    gradeFeedbackTimeoutRef.current = null;
    paintedRef.current = null;
    setGradeFeedback(null);
    setStatus("loading");
    setNext({ kind: "idle" });
    applySavedSession({ deck: [], index: 0, score: { correct: 0, incorrect: 0 }, round: 1, reviewedTotal: 0 });
  }, [applySavedSession]);

  // One request at a time, aborted on any session change / unmount. The
  // session id makes a late response from a previous session a no-op.
  const inFlightRef = useRef<AbortController | null>(null);
  const sessionIdRef = useRef(0);

  const abortInFlight = useCallback(() => {
    inFlightRef.current?.abort();
    inFlightRef.current = null;
  }, []);

  /** Requests the next batch in the background (no-op if one is already in flight or ready). */
  const prefetchNext = useCallback((spend: boolean) => {
    if (inFlightRef.current) return;
    const controller = new AbortController();
    inFlightRef.current = controller;
    const sessionId = sessionIdRef.current;
    setNext({ kind: "loading" });
    void requestBatch(contentLanguage, controller.signal, spend).then((result) => {
      if (inFlightRef.current === controller) inFlightRef.current = null;
      if (result.kind === "aborted" || sessionId !== sessionIdRef.current) return;
      if (result.kind === "ok") setNext({ kind: "ready", items: result.items, extended: result.extended });
      else if (result.kind === "ask") setNext({ kind: "ask", units: result.units });
      else if (result.kind === "quota") setNext({ kind: "quota" });
      else setNext({ kind: "error", message: result.message });
    });
  }, [contentLanguage]);

  // ---- Session load (mount, selection change, restart, language change).
  useEffect(() => {
    const sessionId = ++sessionIdRef.current;
    abortInFlight();
    const controller = new AbortController();
    const isCurrent = () => sessionId === sessionIdRef.current && !controller.signal.aborted;

    async function load() {
      const painted = paintedRef.current?.run === run ? paintedRef.current.key : null;
      const agreed = agreedRef.current;
      agreedRef.current = false;
      if (painted === null) {
        clearSession();
        // The last ratings decide which cards come first.
        await cardRatings.send();
        if (!isCurrent()) return;
      }
      const pool = await fetchPool(contentLanguage, controller.signal);
      if (!isCurrent()) return;

      if (!pool.ok) {
        if (pool.status === 401) setStatus("needs-auth");
        // Offline, or a busy server: the resumed deck can be studied all the same.
        else if (painted !== null) setNext({ kind: "idle" });
        else {
          setStatus("error");
          setError(pool.error ?? tStudyTools("serverContactError", language));
        }
        return;
      }
      settleFlashcardSelection();

      const nothingIsChosen = pool.activeModuleCount === 0 && pool.activeCourseIds.length === 0;
      nothingChosenBy = nothingIsChosen ? (user?.id ?? null) : null;
      if (nothingIsChosen) {
        setStatus("no-modules-active");
        return;
      }

      // Read from this device, no network: it only names the session's key (the
      // server has just checked who is asking).
      const { data } = await createClient().auth.getSession();
      if (!isCurrent()) return;
      if (!data.session) {
        setStatus("needs-auth");
        return;
      }

      const key = getStorageKey(data.session.user.id, pool.activeModuleIds, pool.activeCourseIds, contentLanguage);
      purgeForeignFlashcardSessions(key);
      const saved = deepLinkCardId ? null : loadSavedSession(key);
      const isOnScreen = painted === key && saved !== null;
      // Cleared together with the new key: a deck is never saved under another selection's.
      if (painted !== null && !isOnScreen) clearSession();
      setStorageKey(key);
      const syncKey = syncKeyFromStorageKey(key);

      if (!deepLinkCardId) {
        if (saved) {
          const fingerprint = sessionFingerprint(saved);
          if (isOnScreen) setNext({ kind: "idle" });
          else {
            persistedRef.current = { key, fingerprint };
            applySavedSession(saved);
            setVisit({ startedAt: Date.now(), graded: 0 });
            setStatus("ready");
          }
          // Local first paint above; then adopt another device's newer progress
          // (or its restart) — unless a card was graded here in the meantime.
          void reconcileSession(syncKey, saved).then((synced) => {
            if (!isCurrent() || persistedRef.current?.key !== key || persistedRef.current.fingerprint !== fingerprint) return;
            if (synced.kind === "remote") {
              saveSession(key, synced.session);
              persistedRef.current = { key, fingerprint: sessionFingerprint(synced.session) };
              applySavedSession(synced.session);
            } else if (synced.kind === "deleted") {
              clearSavedSession(key);
              persistedRef.current = null;
              setReloadKey((k) => k + 1);
            }
          });
          return;
        }
        // Nothing on this device: continue the session from another device if
        // there is one (not right after a restart here — the tombstone may
        // not have reached the server yet).
        const justRestarted = restartedSyncKeyRef.current === syncKey;
        restartedSyncKeyRef.current = null;
        const synced = justRestarted ? null : await reconcileSession(syncKey, null);
        if (!isCurrent()) return;
        if (synced?.kind === "remote") {
          saveSession(key, synced.session);
          persistedRef.current = { key, fingerprint: sessionFingerprint(synced.session) };
          applySavedSession(synced.session);
          setVisit({ startedAt: Date.now(), graded: 0 });
          setStatus("ready");
          return;
        }
      }

      setVisit({ startedAt: Date.now(), graded: 0 });

      // Opening batch: previously served cards (in the order /pool gives them),
      // topped up when short with NEW cards, before the ones that can still wait.
      let opening = pool.items;
      let extra: FlashcardPoolItem[] = [];
      if (opening.length < BATCH_SIZE) {
        inFlightRef.current = controller;
        const result = await requestBatch(contentLanguage, controller.signal, agreed);
        if (inFlightRef.current === controller) inFlightRef.current = null;
        if (!isCurrent() || result.kind === "aborted") return;
        if (result.kind === "ok") {
          const head = [...opening.slice(0, pool.toReview), ...result.items];
          opening = [...head, ...opening.slice(pool.toReview)].slice(0, BATCH_SIZE);
          extra = head.slice(BATCH_SIZE);
        } else if (opening.length === 0 && result.kind === "ask") {
          setUnitsToCreate(result.units);
          setStatus("to-create");
          return;
        } else if (opening.length === 0) {
          setStatus(result.kind === "quota" ? "quota-exceeded" : "empty-pool");
          if (result.kind === "error") setError(result.message);
          return;
        }
      }

      const deepLinkIndex = deepLinkCardId ? opening.findIndex((item) => item.id === deepLinkCardId) : -1;
      let ordered =
        deepLinkIndex > 0 ? [opening[deepLinkIndex], ...opening.slice(0, deepLinkIndex), ...opening.slice(deepLinkIndex + 1)] : opening;
      // Opened from a reminder notification whose card isn't in this batch: fetch it and show it first.
      if (deepLinkCardId && deepLinkIndex < 0) {
        const linked = await fetchLinkedCard(deepLinkCardId, controller.signal);
        if (!isCurrent()) return;
        if (linked) ordered = [linked, ...opening.filter((item) => item.id !== linked.id)].slice(0, BATCH_SIZE);
      }

      setDeck(ordered);
      setIndex(0);
      setFlipped(false);
      // Cards that didn't fit the opening batch become the next one — never wasted, never refetched.
      setNext(extra.length > 0 ? { kind: "ready", items: extra, extended: false } : { kind: "idle" });
      setStatus("ready");
    }

    void load();
    return () => {
      controller.abort();
    };
    // `language` (UI) only shapes error strings — not a reason to reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey, deepLinkCardId, contentLanguage]);

  // Abort any background request on unmount.
  useEffect(() => () => abortInFlight(), [abortInFlight]);

  // ---- Background prefetch of the next batch.
  useEffect(() => {
    if (status !== "ready" || deck.length === 0) return;
    if (next.kind !== "idle") return;
    if (deck.length - index <= PREFETCH_AT_REMAINING) prefetchNext(false);
  }, [status, deck.length, index, next.kind, prefetchNext]);

  // ---- Persist the live session.
  useEffect(() => {
    if (status !== "ready" || !storageKey || deck.length === 0) return;
    const session: SavedSession = { deck, index, score, round, reviewedTotal, ratings, streak, bestStreak };
    const fingerprint = sessionFingerprint(session);
    if (persistedRef.current?.key === storageKey && persistedRef.current.fingerprint === fingerprint) return;
    persistedRef.current = { key: storageKey, fingerprint };
    const savedAt = Date.now();
    saveSession(storageKey, { ...session, savedAt });
    putSyncDoc(SYNC_NS, syncKeyFromStorageKey(storageKey), { value: session, savedAt });
  }, [storageKey, status, deck, index, score, round, reviewedTotal, ratings, streak, bestStreak]);

  // Re-render the pace once every 15 s while studying (cheap, no per-second churn).
  useEffect(() => {
    if (status !== "ready") return;
    const id = window.setInterval(() => setNowTick(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, [status]);

  // ---- Cross-tab sync (another tab of the same selection moved on).
  useEffect(() => {
    const key = storageKey;
    if (!key) return;
    function handleStorageChange(e: StorageEvent) {
      if (!key || e.key !== key || e.newValue === null || status !== "ready") return;
      const saved = loadSavedSession(key);
      if (!saved) return;
      // Already saved (and synced) by the other tab — don't re-stamp it here.
      persistedRef.current = { key, fingerprint: sessionFingerprint(saved) };
      applySavedSession(saved);
    }
    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, [storageKey, status, applySavedSession]);

  useEffect(() => {
    return () => {
      if (gradeFeedbackTimeoutRef.current) clearTimeout(gradeFeedbackTimeoutRef.current);
    };
  }, []);

  useTourBlocker(status === "loading" || gradeFeedback !== null);

  function handleRestart() {
    if (storageKey) {
      clearSavedSession(storageKey);
      // Restarted here = restarted everywhere (tombstone, see reconcileSession).
      const syncKey = syncKeyFromStorageKey(storageKey);
      deleteSyncDoc(SYNC_NS, syncKey);
      restartedSyncKeyRef.current = syncKey;
    }
    persistedRef.current = null;
    setReloadKey((k) => k + 1);
  }

  /**
   * "Recommencer la session" generates new batches: "which language?" first
   * (lib/generation-language-gate.ts). The same language restarts; another one
   * simply reloads — the session effect follows the global language, which the
   * pick just set, with that language's own saved session or a fresh one.
   */
  function handleNewSession() {
    const before = contentLanguage;
    void chooseGenerationLanguage("Flashcards").then((chosen) => {
      if (chosen === before) handleRestart();
    });
  }

  /** The picker changed the selection — start over on the new selection (different storage key). */
  function handleSelectionChanged() {
    setReloadKey((k) => k + 1);
  }

  function handleContinue() {
    if (next.kind !== "ready") return;
    setDeck(next.items.slice(0, BATCH_SIZE));
    setIndex(0);
    setFlipped(false);
    setRound((r) => r + 1);
    // Anything beyond one batch (only possible from the opening top-up) stays queued as the next one.
    setNext(next.items.length > BATCH_SIZE ? { kind: "ready", items: next.items.slice(BATCH_SIZE), extended: false } : { kind: "idle" });
  }

  function handleNext() {
    if (index >= deck.length) return;
    setFlipped(false);
    setReviewedTotal((total) => total + 1);
    setIndex(index + 1);
  }

  function handlePrev() {
    if (index === 0) return;
    setFlipped(false);
    setIndex(index - 1);
  }

  function handleCreateFirst() {
    agreedRef.current = true;
    setReloadKey((k) => k + 1);
  }

  function handleGrade(isCorrect: boolean, rating: FlashcardRating) {
    if (gradeFeedbackTimeoutRef.current) return;
    const card = deck[index];
    if (card?.courseId) rateCard({ cardId: card.id, courseId: card.courseId, rating });
    setScore((prev) => (isCorrect ? { ...prev, correct: prev.correct + 1 } : { ...prev, incorrect: prev.incorrect + 1 }));
    setRatings((prev) => ({ ...prev, [rating]: prev[rating] + 1 }));
    const nextStreak = rating === "hard" ? 0 : streak + 1;
    setStreak(nextStreak);
    setBestStreak((best) => Math.max(best, nextStreak));
    setVisit((v) => ({ ...v, graded: v.graded + 1 }));
    setGradeFeedback(isCorrect ? "correct" : "incorrect");
    gradeFeedbackTimeoutRef.current = setTimeout(() => {
      gradeFeedbackTimeoutRef.current = null;
      setGradeFeedback(null);
      handleNext();
    }, GRADE_FEEDBACK_MS);
  }

  const statusShell = (children: ReactNode) => (
    <CyberPanel laser className="animate-in fade-in-0 duration-300">
      <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">{children}</div>
    </CyberPanel>
  );

  if (status === "needs-auth") {
    return statusShell(
      <>
        <LogIn className="h-6 w-6 text-cyan-300" />
        <p className="text-sm text-slate-300">{tStudyTools("signInForFlashcards", language)}</p>
      </>
    );
  }

  if (status === "error") {
    return statusShell(
      <>
        <AlertTriangle className="h-6 w-6 text-amber-300" />
        <p className="text-sm text-slate-300">{error}</p>
        <Button variant="secondary" size="sm" onClick={handleRestart}>
          <RotateCcw className="h-3.5 w-3.5" />
          {copy.retry}
        </Button>
      </>
    );
  }

  if (status === "no-modules-active") {
    return statusShell(
      <>
        <Layers className="h-9 w-9 text-cyan-300/60" />
        <p className="text-sm font-bold text-white">{tStudyTools("noActiveModulesTitle", language)}</p>
        <p className="max-w-sm text-xs text-slate-400">{tStudyTools("noActiveModulesFlashcardsSubtitle", language)}</p>
        <FlashcardCoursePicker onSelectionChanged={handleSelectionChanged} />
      </>
    );
  }

  if (status === "empty-pool") {
    return statusShell(
      <>
        <Layers className="h-9 w-9 text-cyan-300/60" />
        <p className="text-sm font-bold text-white">{tStudyTools("emptyPoolTitle", language)}</p>
        <p className="max-w-sm text-xs text-slate-400">{error ?? tStudyTools("emptyPoolSubtitle", language)}</p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <FlashcardCoursePicker onSelectionChanged={handleSelectionChanged} />
          <Button variant="secondary" size="sm" onClick={handleRestart}>
            <RotateCcw className="h-3.5 w-3.5" />
            {copy.retry}
          </Button>
        </div>
      </>
    );
  }

  if (status === "quota-exceeded") {
    return statusShell(
      <>
        <Lock className="h-9 w-9 text-amber-300" />
        <p className="text-sm font-bold text-white">{tStudyTools("flashcardQuotaTitle", language)}</p>
        <p className="max-w-sm text-xs text-slate-400">{tStudyTools("flashcardQuotaSubtitle", language)}</p>
      </>
    );
  }

  const current = deck[index];
  const graded = score.correct + score.incorrect;
  const retention = graded > 0 ? score.correct / graded : 0;
  const elapsedMinutes = visit.startedAt > 0 ? Math.max(1, ((nowTick || Date.now()) - visit.startedAt) / 60000) : 1;
  const pace = visit.graded > 0 ? visit.graded / elapsedMinutes : 0;
  const ratingRows: { key: FlashcardRating; label: string; icon: typeof Flame; bar: string; text: string }[] = [
    { key: "easy", label: copy.easy, icon: Zap, bar: "from-emerald-400 to-teal-400", text: "text-emerald-300" },
    { key: "medium", label: copy.medium, icon: Gauge, bar: "from-amber-400 to-orange-400", text: "text-amber-300" },
    { key: "hard", label: copy.hard, icon: Flame, bar: "from-rose-400 to-pink-500", text: "text-rose-300" },
  ];
  const ratingTotal = ratings.hard + ratings.medium + ratings.easy;

  const header = (
    <div data-tour="study-courses" className="flex flex-wrap items-center gap-3 border-b border-white/[0.06] p-4 sm:p-5">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-200 ring-1 ring-inset ring-violet-400/30">
        <Layers className="h-5 w-5" />
      </span>
      {/* 10rem floor: on a phone the two controls wrap below instead of squeezing the course title to a few letters. */}
      <div className="min-w-[10rem] flex-1">
        <p className="text-sm font-black text-white">{tStudyTools("flashcardsActiveModulesTitle", language)}</p>
        <p className="truncate text-xs text-slate-400">
          {copy.batchLabel} {round}
          {current ? ` · ${current.courseTitle}` : ""}
        </p>
      </div>
      {/* The same FR | EN segmented switch as the Studio header: one tap, both choices in view (the dropdown's flag emojis rendered as letters on Windows). */}
      <AiLanguageSelect variant="toggle" />
      <FlashcardCoursePicker onSelectionChanged={handleSelectionChanged} />
    </div>
  );

  // Live memory telemetry — every number is this session's real grading.
  const tracker = (
    <CyberPanel data-tour="study-stats" className="p-5">
      <p className="cyber-kicker flex items-center gap-1.5">
        <Activity className="h-3.5 w-3.5" />
        {copy.liveTitle}
      </p>
      <div className="mt-4 flex items-center gap-4">
        <NeonRing value={retention} size={104} stroke={9} from="#34d399" to="#22d3ee" aria-label={`${copy.mastery} ${Math.round(retention * 100)}%`}>
          <span className="text-2xl font-black tabular-nums text-white">{graded > 0 ? `${Math.round(retention * 100)}%` : "—"}</span>
          <span className="mt-1 text-[9px] font-bold uppercase tracking-widest text-slate-400">{copy.mastery}</span>
        </NeonRing>
        <div className="min-w-0 flex-1 space-y-2.5">
          {ratingRows.map(({ key, label, icon: Icon, bar, text }) => (
            <div key={key}>
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span className={`flex items-center gap-1 ${text}`}>
                  <Icon className="h-3 w-3" />
                  {label}
                </span>
                <span className="tabular-nums text-slate-300">{ratings[key]}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                <div className={`h-full w-full origin-left rounded-full bg-gradient-to-r ${bar} transition-transform duration-500`} style={{ transform: `scaleX(${ratingTotal > 0 ? ratings[key] / ratingTotal : 0})` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <CyberStat label={copy.streak} value={streak} hint={`${copy.best} ${bestStreak}`} icon={Trophy} tone="amber" />
        <CyberStat label={copy.pace} value={pace > 0 ? pace.toFixed(1) : "—"} hint={copy.perMinute} icon={Timer} tone="violet" />
      </div>
      <p className="mt-3 text-[11px] text-slate-500">
        {graded === 0 ? copy.noGradeYet : `${reviewedTotal} ${copy.reviewed}`}
      </p>
    </CyberPanel>
  );

  if (status === "to-create") {
    return (
      <CyberPanel laser className="animate-in fade-in-0 duration-300">
        {header}
        <div className="flex flex-col items-center gap-3 px-6 pb-12 pt-10 text-center">
          <Layers className="h-9 w-9 text-cyan-300/60" />
          <CreateCardsAsk first units={unitsToCreate} onAgree={handleCreateFirst} />
        </div>
      </CyberPanel>
    );
  }

  // The deck's own page, its card still to come: the first card lands in place, nothing moves.
  if (status === "loading") {
    return (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <CyberPanel key="deck" laser className="animate-in fade-in-0 duration-300">
          {header}
          <div className="space-y-3 p-4 sm:p-6">
            <FlashcardPlaceholder label={tStudyTools("preparingFlashcards", language)} />
          </div>
        </CyberPanel>
        {tracker}
      </div>
    );
  }

  if (!current) {
    // End of a batch — never a dead end: the next batch is (being) prepared.
    // Keyed apart from the deck's panel below: same spot in the tree, so
    // without keys React would reuse the panel and its entrance never replays.
    return (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <CyberPanel key="batch-end" laser className="animate-in fade-in-0 duration-300">
          {header}
          <div className="motion-swap flex flex-col items-center gap-3 px-6 pb-12 pt-8 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-slate-950 shadow-[0_0_30px_rgba(52,211,153,0.45)]">
              <Trophy className="h-6 w-6" />
            </span>
            <p className="text-base font-black text-white">
              {copy.batchDone} · {copy.batchLabel} {round}
            </p>
            <p className="text-xs text-slate-400">
              {reviewedTotal} {copy.reviewed} · ✓ {score.correct} · ↺ {score.incorrect}
            </p>

            {next.kind === "ready" ? (
              <>
                {next.extended && (
                  <p className="flex items-center gap-1.5 text-xs text-violet-200">
                    <Sparkles className="h-3.5 w-3.5" />
                    {copy.extended}
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleContinue}
                  className="mt-2 flex min-h-12 items-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-300 to-violet-500 px-6 text-sm font-black text-slate-950 shadow-[0_0_30px_rgba(34,211,238,0.45)] transition-transform active:scale-95"
                >
                  {copy.continue.replace("{n}", String(Math.min(next.items.length, BATCH_SIZE)))}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </>
            ) : next.kind === "ask" ? (
              <CreateCardsAsk units={next.units} onAgree={() => prefetchNext(true)} />
            ) : next.kind === "quota" ? (
              <>
                <Lock className="h-6 w-6 text-amber-300" />
                <p className="text-sm font-bold text-white">{tStudyTools("flashcardQuotaTitle", language)}</p>
                <p className="max-w-sm text-xs text-slate-400">{tStudyTools("flashcardQuotaSubtitle", language)}</p>
              </>
            ) : next.kind === "error" ? (
              <>
                <p className="max-w-sm text-xs text-slate-400">
                  {copy.nextError} {next.message}
                </p>
                <Button variant="secondary" size="sm" onClick={() => prefetchNext(false)}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  {copy.retry}
                </Button>
              </>
            ) : (
              <p className="flex items-center gap-2 text-sm text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
                {copy.preparing}
              </p>
            )}

            <Button variant="ghost" size="sm" onClick={handleNewSession}>
              <RotateCcw className="h-3.5 w-3.5" />
              {copy.restart}
            </Button>
          </div>
        </CyberPanel>
        {tracker}
      </div>
    );
  }

  // minmax(0,1fr), never a bare auto/1fr column: those grow to the panel's widest
  // unbreakable line (the header's nowrap course title), which pushed the whole
  // deck — card, nav and rating buttons — past the screen's right edge on phones.
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <CyberPanel key="deck" className="animate-in fade-in-0 duration-300">
        {header}
        <div className="space-y-3 p-4 sm:p-6">
          <FlipFlashcard
            key={current.id}
            item={current}
            index={index}
            total={deck.length}
            flipped={flipped}
            onFlip={() => setFlipped((f) => !f)}
            onPrev={handlePrev}
            onNext={handleNext}
            canGoPrev={index > 0}
            score={score}
            onGrade={handleGrade}
            feedback={gradeFeedback}
          />
          {next.kind === "loading" && (
            <div className="mx-auto flex w-fit items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-slate-400">
              <Loader2 className="h-3 w-3 animate-spin text-cyan-300" />
              {tStudyTools("preparingMoreInBackground", language)}
            </div>
          )}
          {/* Agreed to now, they are ready when this batch ends. */}
          {next.kind === "ask" && (
            <button
              type="button"
              onClick={() => prefetchNext(true)}
              className="mx-auto flex min-h-10 w-fit flex-wrap items-center justify-center gap-x-2 rounded-2xl border border-cyan-300/30 bg-cyan-400/10 px-4 py-2 text-xs font-bold text-cyan-100 transition-colors hover:bg-cyan-400/20"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              {copy.createNext}
              <span className="font-medium text-slate-400">{next.units === 1 ? copy.costOne : copy.costMany.replace("{n}", String(next.units))}</span>
            </button>
          )}
        </div>
      </CyberPanel>
      {tracker}
    </div>
  );
}
