"use client";

import { forwardRef, Fragment, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type CSSProperties, type FocusEvent as ReactFocusEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Caveat, Marhey, Mynerve } from "next/font/google";
import { useTheme } from "next-themes";
import styles from "./Tableau.module.css";
import { createTableauEngine, type EngineSnapshot, type TableauEngine, type ToolsState } from "./engine";
import { hasTTS } from "./engine/voice";
import type { TableauSession } from "./session";
import { stopSpeaking } from "@/hooks/useSpeechSynthesis";
import { useVoiceDictation, type DictationState } from "@/hooks/useVoiceDictation";
import { useBackCloses } from "@/hooks/useBackCloses";
import { copyPageLink, speechProblemMessage } from "@/lib/voice/speech-engine";
import { useAuth } from "@/providers/AuthProvider";
import { TABLEAU_BOARD_LABELS, tTableauBoard, type TableauBoardKey } from "@/lib/translations/tableauBoard";
import { TABLEAU_COLORS, TABLEAU_QUESTIONS_PER_LESSON, type TableauAnswer, type TableauMeta } from "@/lib/ai/tableau/types";
import type { Language } from "@/providers/LanguageProvider";

/**
 * Mode Tableau overlay: a full-screen portal (z 9998, the VoiceModeOverlay
 * layer): one long board that scrolls like a page. React renders the static
 * shell once; the engine drives the board, the caption, the pill and the
 * chrome imperatively through the data-tb nodes. React owns only the start
 * card, the end bar, what the board says about its sound, the close button,
 * the annotation tools (Dessiner / Effacer) and the tutor's question field.
 */

const caveat = Caveat({ subsets: ["latin"], weight: ["500", "600", "700"], display: "swap" });
/** The same hand for Arabic: fetched only when a lesson or an answer writes some. */
const marhey = Marhey({ subsets: ["arabic"], weight: ["500", "600", "700"], display: "swap", preload: false });
/** And for the Greek letters medicine is full of (« β-bloquant », « TNF-α », « ΔP »), which Caveat does not have. */
const mynerve = Mynerve({ subsets: ["greek"], weight: "400", display: "swap", preload: false });

const THEME_KEY = "medart:tableau-theme";
const HAND_FALLBACK = "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive";
/** next/font's stacks end with a fallback made from a local font that has Arabic letters: only the first family counts here. */
const family = (stack: string): string => stack.split(",")[0].trim();
const LATIN_HAND = family(caveat.style.fontFamily);
const GREEK_HAND = family(mynerve.style.fontFamily);
const ARABIC_HAND = family(marhey.style.fontFamily);
const HAND = `${LATIN_HAND}, ${GREEK_HAND}, ${ARABIC_HAND}, ${HAND_FALLBACK}`;

/** How long a lesson lasts, before all of it has arrived; a Studio chapter is shorter. */
const LESSON_MINUTES = 10;
const CHAPTER_MINUTES = 4;
/** Words a teacher says in a second, the pauses included. */
const WORDS_PER_SECOND = 2.2;

type Failure = { message: string; retryable: boolean };
/** « starting »: the permission prompt / getUserMedia is pending. */
type MicState = DictationState | "starting";

export interface TableauOverlayProps {
  session: TableauSession;
  onClose: () => void;
  /** Start the same request again (shown when a lesson could not be prepared). */
  onRetry?: () => void;
  /** The lesson was played to its end (Cours au Tableau Live: the next chapter follows). */
  onEnded?: () => void;
}

// ───────────── microphone (keyed: remounting it drops a clip without transcribing) ─────────────

interface MicHandle {
  start(): void;
  stop(): void;
}

interface MicProps {
  onState(state: DictationState): void;
  onStream(stream: MediaStream | null): void;
  onSupported(supported: boolean): void;
  onTranscript(text: string): void;
  onError(title: string, description: string): void;
}

const TableauMic = forwardRef<MicHandle, MicProps>(function TableauMic(props, ref) {
  const latest = useRef(props);
  latest.current = props;
  const onTranscript = useCallback((text: string) => latest.current.onTranscript(text), []);
  const onError = useCallback((title: string, description: string) => latest.current.onError(title, description), []);
  const { state, supported, stream, start, stop } = useVoiceDictation({ onTranscript, onError });
  useImperativeHandle(ref, () => ({ start: () => void start(), stop }), [start, stop]);
  useEffect(() => latest.current.onState(state), [state]);
  useEffect(() => latest.current.onStream(stream), [stream]);
  useEffect(() => latest.current.onSupported(supported), [supported]);
  return null;
});

// ───────────── helpers ─────────────

function readThemeOverride(): "dark" | "light" | null {
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    return value === "dark" || value === "light" ? value : null;
  } catch {
    return null;
  }
}

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter((node) => {
    if (node.hasAttribute("disabled") || node.getAttribute("aria-hidden") === "true") return false;
    if (!node.getClientRects().length) return false;
    return window.getComputedStyle(node).visibility !== "hidden";
  });
}

const sameSnapshot = (a: EngineSnapshot | null, b: EngineSnapshot) =>
  a !== null &&
  a.ready === b.ready &&
  a.started === b.started &&
  a.paused === b.paused &&
  a.ended === b.ended &&
  a.qa === b.qa &&
  a.listen === b.listen &&
  a.think === b.think &&
  (a.beats > 0) === (b.beats > 0) &&
  a.streamEnded === b.streamEnded &&
  a.failed === b.failed &&
  a.sound === b.sound &&
  a.speech === b.speech &&
  a.otherVoice === b.otherVoice;

const ReplayIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" />
    <path d="M3 4v5h5" />
  </svg>
);

const CloseIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

const SunIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4.2" />
    <path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" />
  </svg>
);

const MoonIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 14.6A8.2 8.2 0 1 1 9.4 4a6.6 6.6 0 0 0 10.6 10.6z" />
  </svg>
);

const DrawIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 20l1.1-4.5L15.5 5.1a2.1 2.1 0 0 1 3 0l.4.4a2.1 2.1 0 0 1 0 3L8.5 18.9z" />
    <path d="M13.6 7l3.4 3.4" />
  </svg>
);

const EraseIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 20h11" />
    <path d="M4.6 15.3l9.7-9.7a2 2 0 0 1 2.8 0l3.3 3.3a2 2 0 0 1 0 2.8L12.9 19.2a2.6 2.6 0 0 1-1.8.8H8.9a2.6 2.6 0 0 1-1.8-.8l-2.5-2.5a1 1 0 0 1 0-1.4z" />
    <path d="M9 10.9l6.1 6.1" />
  </svg>
);

const SoundIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M11 5 6.5 9H3.5v6h3l4.5 4z" />
    <path d="M15.5 8.6a5 5 0 0 1 0 6.8M18.4 5.8a9 9 0 0 1 0 12.4" />
  </svg>
);

const DownIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 5v13.5M5.8 12.5 12 18.7l6.2-6.2" />
  </svg>
);

const SendIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 19V5.5M5.8 11.5 12 5.3l6.2 6.2" />
  </svg>
);

/** The pen that writes on the board: a coloured pencil, the ink's colour, its tip at the node's origin. */
const PenGlyph = () => (
  <svg viewBox="0 0 56 56" aria-hidden="true">
    <path transform="translate(2 54) rotate(-38)" d="M0 0 15-6h36.5a2.6 2.6 0 0 1 2.6 2.6v6.8a2.6 2.6 0 0 1-2.6 2.6H15z" fill="#0F172A" opacity="0.13" />
    <g transform="translate(2 54) rotate(-50)" strokeLinejoin="round">
      <path d="M4.6-1.6 15-6.2v12.4L4.6 1.6z" fill="#F1D5A8" stroke="#0F172A" strokeOpacity="0.3" strokeWidth="0.8" />
      <path d="M0 0 4.6-1.6v3.2z" style={{ fill: "var(--pc, var(--slate))" }} />
      <path d="M15-6.2h27v12.4H15z" style={{ fill: "var(--pc, var(--slate))" }} stroke="#0F172A" strokeOpacity="0.3" strokeWidth="0.8" />
      <path d="M15-6.2h27v4H15z" fill="#fff" opacity="0.3" />
      <path d="M15 2.2h27v4H15z" fill="#000" opacity="0.16" />
      <path d="M42-6.2h5.6v12.4H42z" fill="#CBD5E1" stroke="#0F172A" strokeOpacity="0.3" strokeWidth="0.8" />
      <path d="M44.1-6.2v12.4M45.9-6.2v12.4" stroke="#94A3B8" strokeWidth="0.7" />
      <path d="M47.6-6.2h3.8a2.6 2.6 0 0 1 2.6 2.6v7.2a2.6 2.6 0 0 1-2.6 2.6h-3.8z" fill="#F4A3B5" stroke="#0F172A" strokeOpacity="0.3" strokeWidth="0.8" />
    </g>
  </svg>
);

/**
 * What the board says about its sound, with the way out in one tap: the tap
 * itself is what a browser asks for before it lets a sound start.
 */
function SoundBar({ snap, lang, engine }: { snap: EngineSnapshot; lang: Language; engine: () => TableauEngine | null }) {
  const t = (key: TableauBoardKey) => tTableauBoard(key, lang);
  const { sound } = snap;
  const again = () => engine()?.soundOn();
  const close = (
    <button type="button" className={styles.soundX} onClick={() => engine()?.soundOk()} aria-label={t("closeAria")}>
      <CloseIcon />
    </button>
  );
  if (sound === "none" || sound === "quiet") {
    // How to add the voice to this device, or what mutes it (silent mode, volume, an in-app browser).
    const help = speechProblemMessage(sound === "quiet" ? "no-start" : hasTTS() ? "no-voice" : "unsupported", lang, snap.speech);
    return (
      <div className={`${styles.endbar} ${styles.sound}`} role="alert">
        <span>
          {help.title}
          <small>{help.description}</small>
        </span>
        <button type="button" className={styles.pri} onClick={help.copyLink ? () => void copyPageLink() : again}>
          {t(help.copyLink ? "copyLink" : "retry")}
        </button>
        {close}
      </div>
    );
  }
  if (sound === "ask") {
    return (
      <div className={`${styles.endbar} ${styles.sound}`} role="status">
        <span>{t("soundAsk")}</span>
        <button type="button" onClick={() => engine()?.soundOk()}>
          {t("soundYes")}
        </button>
        <button type="button" className={styles.pri} onClick={() => engine()?.switchVoice()}>
          {t("soundNo")}
        </button>
      </div>
    );
  }
  if (sound === "loading") {
    return (
      <div className={`${styles.endbar} ${styles.sound} ${styles.soundWait}`} role="status">
        <span>{t("soundLoading")}</span>
      </div>
    );
  }
  const [text, action]: [TableauBoardKey, TableauBoardKey] = sound === "blocked" ? ["soundBlocked", "soundOn"] : sound === "away" ? ["soundAway", "soundResume"] : ["soundFailed", "retry"];
  return (
    <div className={`${styles.endbar} ${styles.sound}`} role="alert">
      <span>{t(text)}</span>
      <button type="button" className={styles.pri} onClick={again}>
        {t(action)}
      </button>
      {sound === "failed" && close}
    </div>
  );
}

// ───────────── overlay ─────────────

export function TableauOverlay({ session, onClose, onRetry, onEnded }: TableauOverlayProps) {
  const lang = session.language;
  const t = useCallback((key: TableauBoardKey, vars?: Record<string, string | number>) => tTableauBoard(key, lang, vars), [lang]);
  const { resolvedTheme } = useTheme();
  const { user } = useAuth();
  const userIdRef = useRef<string | null>(null);
  userIdRef.current = user?.id ?? null;
  const [initialTheme] = useState<"dark" | "light">(() => readThemeOverride() ?? (resolvedTheme === "dark" ? "dark" : "light"));
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const ids = useMemo(() => ({ edge: `tb${uid}edge`, prefix: `tb${uid}m`, paint: `tb${uid}p` }), [uid]);

  const rootRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<TableauEngine | null>(null);
  const micRef = useRef<MicHandle>(null);
  const askInputRef = useRef<HTMLInputElement>(null);
  const questionAbortRef = useRef<AbortController | null>(null);
  const micStateRef = useRef<MicState>("idle");
  const abortTimerRef = useRef<number | null>(null);
  const micSupportedRef = useRef(false);
  const micBrokenRef = useRef(false);
  const askedRef = useRef(0);
  const scriptedRef = useRef(0);
  const askOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useBackCloses(true, onClose);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;

  const [snap, setSnap] = useState<EngineSnapshot | null>(null);
  const [meta, setMeta] = useState<TableauMeta | null>(session.meta);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [micKey, setMicKey] = useState(0);
  const [askOpen, setAskOpen] = useState(false);
  const [askText, setAskText] = useState("");
  /** The board's closing question the student is answering (tapped on the board), else null. */
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [tools, setTools] = useState<ToolsState>({ draw: false, notes: 0 });

  const setAsk = useCallback((open: boolean) => {
    askOpenRef.current = open;
    setAskOpen(open);
    if (!open) {
      setAskText("");
      setReplyTo(null);
    }
  }, []);

  /** Drops the recording (no transcription), the request and the field; the lesson resumes. */
  const cancelQuestion = useCallback(() => {
    questionAbortRef.current?.abort();
    questionAbortRef.current = null;
    if (micStateRef.current !== "idle") {
      micStateRef.current = "idle";
      setMicKey((k) => k + 1);
    }
    setAsk(false);
    engineRef.current?.cancelQA();
  }, [setAsk]);

  const openTyped = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (!engine.qaListen(false)) return;
    setAsk(true);
  }, [setAsk]);

  const askQuestion = useCallback(
    async (raw: string) => {
      const engine = engineRef.current;
      const text = raw.replace(/\s+/g, " ").trim().slice(0, 300);
      if (!engine || !text) return;
      const lessonId = session.meta?.lessonId;
      if (!lessonId) {
        engine.qaFail(t("questionsWaitLesson"));
        return;
      }
      if (!engine.qaActive() && !engine.qaListen(false)) return;
      void engine.qaHeard(text);
      questionAbortRef.current?.abort();
      const controller = new AbortController();
      questionAbortRef.current = controller;
      try {
        const response = await fetch("/api/tableau/question", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lessonId, question: text, language: lang, context: engine.lessonContext(), slug: session.slug, sourceCourseIds: session.sourceCourseIds }),
          signal: controller.signal,
        });
        const data = (await response.json().catch(() => null)) as { success?: boolean; answer?: TableauAnswer; unavailable?: boolean } | null;
        if (controller.signal.aborted || engineRef.current !== engine) return;
        if (response.ok && data?.success && data.answer) {
          askedRef.current += 1;
          session.recordAnswer({ q: data.answer.q || text, say: data.answer.say });
          await engine.showAnswer(data.answer);
          return;
        }
        if (response.status === 429) {
          askedRef.current = TABLEAU_QUESTIONS_PER_LESSON;
          engine.qaFail(t("questionsDone"));
        } else engine.qaFail(data?.unavailable ? t("unavailable") : t("questionFailed"));
      } catch {
        if (!controller.signal.aborted && engineRef.current === engine) engine.qaFail(t("questionFailed"));
      } finally {
        if (questionAbortRef.current === controller) questionAbortRef.current = null;
      }
    },
    [lang, session, t]
  );

  /** The mic button and M: listen → stop and transcribe → (tap again) cancel. */
  const handleMic = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (session.fixture) {
      // QA without AI cost: the prototype's scripted questions, one after the other.
      if (engine.qaActive()) return engine.cancelQA();
      const answers = session.scriptedAnswers;
      const current = engine.snapshot();
      if (!answers.length || !current.ready || !current.beats) return engine.toast(t("questionsWaitLesson"));
      const answer = answers[scriptedRef.current % answers.length];
      scriptedRef.current += 1;
      session.recordAnswer(answer);
      void engine.qaScripted(answer);
      return;
    }
    const mic = micStateRef.current;
    if (mic === "recording") {
      // Inside this tap: the answer comes after a request, and must be heard then.
      engine.allowSound();
      micRef.current?.stop();
      engine.qaThinking();
      return;
    }
    if (mic !== "idle" || engine.qaActive() || askOpenRef.current) return cancelQuestion();
    if (askedRef.current >= TABLEAU_QUESTIONS_PER_LESSON) return engine.toast(t("questionsDone"));
    if (!session.meta?.lessonId || !engine.snapshot().beats) return engine.toast(t("questionsWaitLesson"));
    if (!micSupportedRef.current || micBrokenRef.current) return openTyped();
    if (!engine.qaListen(true)) return;
    micStateRef.current = "starting";
    micRef.current?.start();
  }, [cancelQuestion, openTyped, session, t]);
  const handleMicRef = useRef(handleMic);
  handleMicRef.current = handleMic;

  /** Esc: back from a picture seen closely first, then a running question, then the board itself. */
  const handleEscape = useCallback(() => {
    const engine = engineRef.current;
    if (engine?.zoomOut()) return;
    if ((engine && engine.qaActive()) || askOpenRef.current || micStateRef.current !== "idle") return cancelQuestion();
    onCloseRef.current();
  }, [cancelQuestion]);
  const handleEscapeRef = useRef(handleEscape);
  handleEscapeRef.current = handleEscape;

  // ── engine lifecycle (one per session; the parent remounts us for a new one)
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // A StrictMode re-mount (development) must not cancel the lesson request.
    if (abortTimerRef.current !== null) {
      window.clearTimeout(abortTimerRef.current);
      abortTimerRef.current = null;
    }
    const reducedMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const engine = createTableauEngine(
      root,
      {
        lang,
        cls: styles,
        ids,
        t: (key, vars) => tTableauBoard(key, lang, vars),
        labels: (speech) => TABLEAU_BOARD_LABELS[speech],
        handFamily: HAND,
        fonts: { latin: LATIN_HAND, greek: GREEK_HAND, arabic: ARABIC_HAND },
        userId: () => userIdRef.current,
        dark: root.dataset.theme === "dark",
        themeStorageKey: THEME_KEY,
        voice: true,
        reducedMotion,
      },
      {
        onEscape: () => handleEscapeRef.current(),
        onMic: () => handleMicRef.current(),
        onPageHide: () => {
          session.abort();
          questionAbortRef.current?.abort();
          if (micStateRef.current !== "idle") {
            micStateRef.current = "idle";
            setMicKey((k) => k + 1);
          }
        },
      }
    );
    engineRef.current = engine;
    const offChange = engine.on("change", (next) => setSnap((prev) => (sameSnapshot(prev, next) ? prev : next)));
    const offEnded = engine.on("ended", () => onEndedRef.current?.());
    const offTools = engine.on("tools", (next) => setTools(next));
    // The closing question was tapped: the tutor's field takes the student's answer.
    const offAsk = engine.on("ask", (question) => {
      setReplyTo(question || null);
      askInputRef.current?.focus({ preventScroll: true });
    });
    const offSession = session.subscribe((event) => {
      switch (event.type) {
        case "meta":
          engine.setMeta(event.meta);
          setMeta(event.meta);
          break;
        case "beat":
          engine.pushBeat(event.beat);
          break;
        case "done":
          engine.endStream({ truncated: event.truncated });
          break;
        case "error":
          if (session.beats.length) engine.endStream({ truncated: true });
          else {
            engine.fail(event.message);
            setFailure({ message: event.message, retryable: event.retryable });
          }
          break;
        case "blocked":
          if (event.blocked.paywall) {
            // The paywall modal opens from the fetch wrapper: make room for it.
            onCloseRef.current();
            return;
          }
          engine.fail(event.blocked.message);
          setFailure({ message: event.blocked.message, retryable: event.blocked.status === 503 && !event.blocked.unavailable });
          break;
      }
    });
    setSnap(engine.snapshot());
    return () => {
      offSession();
      offChange();
      offEnded();
      offTools();
      offAsk();
      engine.destroy();
      engineRef.current = null;
      questionAbortRef.current?.abort();
      abortTimerRef.current = window.setTimeout(() => {
        abortTimerRef.current = null;
        session.abort();
      }, 0);
    };
  }, [ids, lang, session]);

  // ── mic stream → live waveform
  const onMicState = useCallback((state: DictationState) => {
    // The hook reports « idle » on mount: keep a pending start.
    if (state === "idle" && micStateRef.current === "starting") return;
    micStateRef.current = state;
    if (state === "transcribing") engineRef.current?.qaThinking();
  }, []);
  const onMicStream = useCallback((stream: MediaStream | null) => engineRef.current?.setMicStream(stream), []);
  const onMicSupported = useCallback((supported: boolean) => {
    micSupportedRef.current = supported;
  }, []);
  const onTranscript = useCallback((text: string) => void askQuestion(text), [askQuestion]);
  const onMicError = useCallback(
    (title: string) => {
      const engine = engineRef.current;
      micStateRef.current = "idle";
      if (!engine) return;
      if (title === "Rien entendu") {
        engine.qaFail(t("micEmpty"));
        return;
      }
      // Mic refused, missing or transcription refused: type the question instead.
      micBrokenRef.current = true;
      engine.toast(t("micUnavailable"));
      if (engine.qaListen(false)) setAsk(true);
    },
    [setAsk, t]
  );

  // ── open: stop chat speech, lock the page, trap focus, hold the app's loops
  useEffect(() => {
    stopSpeaking();
    // A podcast playing behind the board: never two voices at once.
    document.querySelectorAll<HTMLMediaElement>("audio, video").forEach((media) => media.pause());
    const root = rootRef.current;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    root?.focus({ preventScroll: true });
    let held: Animation[] = [];
    try {
      if (typeof document.getAnimations === "function") {
        held = document.getAnimations().filter((animation) => {
          const target = (animation.effect as KeyframeEffect | null)?.target;
          return animation.playState === "running" && Boolean(target) && !(root && target && root.contains(target));
        });
        held.forEach((animation) => animation.pause());
      }
    } catch {
      held = [];
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !root) return;
      const nodes = focusables(root);
      if (!nodes.length) {
        e.preventDefault();
        root.focus({ preventScroll: true });
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!active || !root.contains(active) || active === root) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      if (root && e.target instanceof Node && !root.contains(e.target)) root.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocusIn);
      document.body.style.overflow = previousOverflow;
      held.forEach((animation) => {
        try {
          animation.play();
        } catch {
          // Removed meanwhile.
        }
      });
      if (previousFocus && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  // The start card leaves: keep the focus inside the dialog.
  const started = Boolean(snap?.started);
  useEffect(() => {
    const root = rootRef.current;
    if (started && root && root.querySelector(`.${styles.start}`)?.contains(document.activeElement)) root.focus({ preventScroll: true });
  }, [started]);

  useEffect(() => {
    if (askOpen) askInputRef.current?.focus({ preventScroll: true });
  }, [askOpen]);

  // A question finished or was cancelled: the field goes with it.
  useEffect(() => {
    if (askOpen && snap && !snap.qa) setAsk(false);
  }, [askOpen, setAsk, snap]);

  // Stays « Lancer l'explication » while the card fades out after the tap (start() ignores a second one).
  const lessonReady = Boolean(snap && snap.ready && snap.beats > 0);
  const showEndbar = Boolean(snap && snap.ended && !snap.qa);
  const showFailure = Boolean(failure && !(snap && snap.beats > 0));

  const onStartClick = () => {
    // Synchronous: the first utterance starts inside this tap (iOS / Chrome speech unlock).
    engineRef.current?.start();
  };

  /** The tutor's field is always there: focusing it pauses the lesson for a typed question. */
  const onAskFocus = () => {
    const engine = engineRef.current;
    if (!engine || askOpenRef.current || engine.qaActive()) return;
    openTyped();
  };

  /** Left empty: the lesson resumes (not while a question is on its way, nor for the form's own buttons). */
  const onAskBlur = (e: ReactFocusEvent<HTMLInputElement>) => {
    const next = e.relatedTarget as Node | null;
    if (next && e.currentTarget.form?.contains(next)) return;
    if (!askOpenRef.current || e.currentTarget.value.trim() || questionAbortRef.current) return;
    cancelQuestion();
  };

  const onAskSubmit = (e: FormEvent) => {
    e.preventDefault();
    const typed = askText.trim();
    if (!typed) return;
    const text = replyTo ? t("answerWrap", { q: replyTo, a: typed }) : typed;
    // Inside this tap: the answer comes after a request, and must be heard then.
    engineRef.current?.allowSound();
    setAsk(false);
    rootRef.current?.focus({ preventScroll: true });
    if (askedRef.current >= TABLEAU_QUESTIONS_PER_LESSON) {
      engineRef.current?.qaFail(t("questionsDone"));
      return;
    }
    void askQuestion(text);
  };

  const rootStyle = { "--hand": HAND } as CSSProperties;
  const minutes = snap?.streamEnded && snap.words > 0 ? Math.max(1, Math.round(snap.words / WORDS_PER_SECOND / 60)) : meta?.chapters ? CHAPTER_MINUTES : LESSON_MINUTES;
  const askLabel = replyTo ? t("answerPlaceholder") : t("typePlaceholder");
  // The tutor takes 300 characters: an answer leaves room for the question it answers.
  const askMax = replyTo ? Math.max(80, 300 - t("answerWrap", { q: replyTo, a: "" }).length) : 300;

  if (typeof document === "undefined") return null;
  return createPortal(
    <div ref={rootRef} className={styles.root} data-theme={initialTheme} role="dialog" aria-modal="true" aria-label={t("dialogLabel")} tabIndex={-1} style={rootStyle}>
      {/* The drawings' paints, shared by every part of the page: a lit volume, a lumen, a fluid, in every ink; then their textures. */}
      <svg className={styles.paints} width="0" height="0" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={ids.edge}>
            <stop offset="0" stopColor="#fff" />
            <stop offset="1" stopColor="#000" />
          </linearGradient>
          {TABLEAU_COLORS.map((c) => (
            <Fragment key={c}>
              <radialGradient id={`${ids.paint}r-${c}`} cx="0.38" cy="0.34" r="0.78">
                <stop offset="0" style={{ stopColor: `var(--${c})`, stopOpacity: 0.2 }} />
                <stop offset="0.55" style={{ stopColor: `var(--${c})`, stopOpacity: 0.5 }} />
                <stop offset="1" style={{ stopColor: `var(--${c})`, stopOpacity: 0.86 }} />
              </radialGradient>
              <radialGradient id={`${ids.paint}l-${c}`} cx="0.5" cy="0.5" r="0.62">
                <stop offset="0" style={{ stopColor: "var(--paper)", stopOpacity: 0.95 }} />
                <stop offset="0.62" style={{ stopColor: `var(--${c})`, stopOpacity: 0.08 }} />
                <stop offset="1" style={{ stopColor: `var(--${c})`, stopOpacity: 0.34 }} />
              </radialGradient>
              <linearGradient id={`${ids.paint}f-${c}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: `var(--${c})`, stopOpacity: 0.12 }} />
                <stop offset="1" style={{ stopColor: `var(--${c})`, stopOpacity: 0.42 }} />
              </linearGradient>
            </Fragment>
          ))}
          <pattern id={`${ids.paint}fib`} width="24" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(-24)">
            <path d="M0 6q6-4.5 12 0t12 0" fill="none" style={{ stroke: "var(--paper)" }} strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" />
          </pattern>
          <pattern id={`${ids.paint}drop`} width="28" height="26" patternUnits="userSpaceOnUse">
            <circle cx="7" cy="8" r="3.4" fill="#FDE68A" fillOpacity="0.92" stroke="#D97706" strokeOpacity="0.45" strokeWidth="0.8" />
            <circle cx="20" cy="18" r="2.5" fill="#FDE68A" fillOpacity="0.92" stroke="#D97706" strokeOpacity="0.45" strokeWidth="0.8" />
            <circle cx="21.5" cy="5" r="1.6" fill="#FEF3C7" fillOpacity="0.9" />
          </pattern>
          <pattern id={`${ids.paint}mesh`} width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(12)">
            <path d="M0 0l16 16M16 0 0 16" fill="none" style={{ stroke: "var(--paper)" }} strokeOpacity="0.42" strokeWidth="0.9" />
            <circle cx="4" cy="12" r="1.9" fill="#991B1B" fillOpacity="0.6" />
            <circle cx="12" cy="4.5" r="1.5" fill="#991B1B" fillOpacity="0.5" />
          </pattern>
          <pattern id={`${ids.paint}rbc`} width="30" height="24" patternUnits="userSpaceOnUse">
            <ellipse cx="8" cy="7" rx="5.2" ry="3.4" fill="none" style={{ stroke: "var(--paper)" }} strokeOpacity="0.55" strokeWidth="1.3" />
            <ellipse cx="23" cy="18" rx="5.2" ry="3.4" transform="rotate(-20 23 18)" fill="none" style={{ stroke: "var(--paper)" }} strokeOpacity="0.55" strokeWidth="1.3" />
          </pattern>
        </defs>
      </svg>
      {/* The board: one long page (engine/page.ts). The engine adds the writing, a pane per section, between the pictures and the student's own strokes. */}
      <div data-tb="scroll" className={styles.scroll} role="region" aria-label={meta ? `${t("boardLabel")} · ${meta.title}` : t("boardLabel")}>
        <div data-tb="sheet" className={styles.sheet}>
          <div data-tb="page" className={styles.page}>
            <div data-tb="pictures" className={styles.pictures} />
            <svg data-tb="notes" className={styles.notes} aria-hidden="true" />
            <span data-tb="laser" className={styles.laser} aria-hidden="true" />
            <div data-tb="pen" className={styles.penCursor} aria-hidden="true">
              <PenGlyph />
            </div>
            <div data-tb="penPill" className={styles.penPill} aria-hidden="true" />
          </div>
        </div>
      </div>
      <div className={styles.fadeTop} />

      <header data-tb="top" className={styles.top}>
        <div className={styles.left}>
          <button type="button" data-tb="backBtn" className={`${styles.rbtn} ${styles.backBtn}`} title={t("replayFromStart")} aria-label={t("replay")}>
            <ReplayIcon />
          </button>
          <div className={styles.seg} role="group" aria-label={t("themeAria")}>
            <button type="button" data-tb="themeLight" className={styles.segBtn} aria-label={t("themeWhite")}>
              <SunIcon />
              <span>{t("themeWhite")}</span>
            </button>
            <button type="button" data-tb="themeDark" className={styles.segBtn} aria-label={t("themeBlack")}>
              <MoonIcon />
              <span>{t("themeBlack")}</span>
            </button>
          </div>
        </div>
        <div className={styles.ttl}>
          <div data-tb="ttlText" className={styles.ttlText} dir="auto" />
          <div data-tb="ttlSub" className={styles.ttlSub} dir="auto" />
        </div>
        <div className={styles.right}>
          <button type="button" className={styles.rbtn} onClick={() => onCloseRef.current()} title={t("close")} aria-label={t("closeAria")}>
            <CloseIcon />
          </button>
        </div>
      </header>

      <div className={`${styles.start} ${started ? styles.gone : ""}`} aria-hidden={started}>
        <div className={styles.card}>
          <span className={styles.chip}>
            <i />
            {t("startChip")}
          </span>
          {meta ? (
            <h2 className={styles.title} dir="auto">
              {meta.title}
            </h2>
          ) : (
            <div className={styles.skel} aria-label={t("startPreparing")} role="status">
              <span />
              <span />
            </div>
          )}
          <div className={styles.meta}>{t("startMeta", { n: minutes })}</div>
          {showFailure && failure ? (
            <>
              <p className={styles.cardError} role="alert">
                {failure.message}
              </p>
              <div className={styles.cardActions}>
                {failure.retryable && onRetry && (
                  <button type="button" className={styles.playBtn} onClick={onRetry}>
                    {t("retry")}
                  </button>
                )}
                <button type="button" className={styles.ghostBtn} onClick={() => onCloseRef.current()}>
                  {t("backToChat")}
                </button>
              </div>
            </>
          ) : (
            <>
              <button type="button" className={styles.playBtn} onClick={onStartClick} disabled={!lessonReady} tabIndex={started ? -1 : undefined}>
                <span className={styles.o} />
                {lessonReady ? t("startButton") : t("startPreparing")}
              </button>
              <div className={styles.hint}>
                <kbd>{t("hintSpace")}</kbd> {t("hintPause")} · <kbd>M</kbd> {t("hintAsk")} · <kbd>D</kbd> {t("hintDark")}
              </div>
            </>
          )}
        </div>
      </div>

      <div data-tb="dock" className={styles.dock}>
        <button type="button" data-tb="followBtn" className={styles.follow} tabIndex={-1} aria-hidden="true">
          <DownIcon />
          {t("follow")}
        </button>
        {showEndbar && (
          <div className={styles.endbar}>
            <span>{t("ended")}</span>
            <button type="button" onClick={() => engineRef.current?.replay()}>
              {t("replay")}
            </button>
            <button type="button" className={styles.pri} onClick={() => onCloseRef.current()}>
              {t("backToChat")}
            </button>
          </div>
        )}
        {started && snap?.sound && <SoundBar snap={snap} lang={lang} engine={() => engineRef.current} />}
        <div data-tb="cap" className={styles.cap} aria-live="polite" />
        <div className={styles.tools} role="group" aria-label={t("toolsLabel")}>
          <button type="button" className={styles.tool} aria-pressed={tools.draw} title={t("drawTitle")} onClick={() => engineRef.current?.toggleDrawMode()}>
            <DrawIcon />
            {t("drawLabel")}
          </button>
          <button type="button" className={styles.tool} title={t("eraseTitle")} disabled={!tools.notes} onClick={() => engineRef.current?.clearNotes()}>
            <EraseIcon />
            {t("eraseLabel")}
          </button>
          {started && snap?.otherVoice && (
            <button
              type="button"
              className={`${styles.tool} ${styles.toolSound}`}
              title={t(snap.otherVoice === "backup" ? "noSoundTitle" : "otherVoiceTitle")}
              aria-label={t(snap.otherVoice === "backup" ? "noSound" : "otherVoice")}
              onClick={() => engineRef.current?.switchVoice()}
            >
              <SoundIcon />
              <span>{t(snap.otherVoice === "backup" ? "noSound" : "otherVoice")}</span>
            </button>
          )}
        </div>
        <form className={styles.ask} onSubmit={onAskSubmit}>
          <label className={styles.srOnly} htmlFor={`${ids.prefix}ask`}>
            {askLabel}
          </label>
          <input
            ref={askInputRef}
            id={`${ids.prefix}ask`}
            type="text"
            value={askText}
            maxLength={askMax}
            autoComplete="off"
            enterKeyHint="send"
            placeholder={askLabel}
            onChange={(e) => setAskText(e.target.value)}
            onFocus={onAskFocus}
            onBlur={onAskBlur}
          />
          {askOpen && (
            <button type="button" className={styles.x} onClick={cancelQuestion} title={t("typeCancel")} aria-label={t("typeCancel")}>
              <CloseIcon />
            </button>
          )}
          <button type="submit" className={styles.send} disabled={!askText.trim()} title={t("typeSend")} aria-label={t("typeSend")}>
            <SendIcon />
          </button>
        </form>
        <div data-tb="pill" className={styles.pill}>
          <div data-tb="orb" className={styles.orb} />
          <div data-tb="wave" className={styles.wave} aria-hidden="true">
            {Array.from({ length: 20 }, (_, i) => (
              <i key={i} />
            ))}
          </div>
          <div data-tb="plabel" className={styles.plabel} aria-hidden="true" />
          <button type="button" data-tb="voiceBtn" className={`${styles.pb} ${styles.voiceBtn}`} aria-label={t("voiceAria")} />
          <div className={styles.sep} />
          <button type="button" data-tb="pauseBtn" className={styles.pb} />
          <button type="button" data-tb="micBtn" className={`${styles.pb} ${styles.micBtn}`} aria-label={t("micAria")}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <rect x="9" y="3" width="6" height="11.5" rx="3" />
              <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
            </svg>
          </button>
        </div>
      </div>
      <div data-tb="toast" className={styles.toast} role="status" aria-live="polite" />
      {!session.fixture && <TableauMic key={micKey} ref={micRef} onState={onMicState} onStream={onMicStream} onSupported={onMicSupported} onTranscript={onTranscript} onError={onMicError} />}
    </div>,
    document.body
  );
}

export default TableauOverlay;
