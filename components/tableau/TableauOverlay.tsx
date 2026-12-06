"use client";

import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Caveat } from "next/font/google";
import { useTheme } from "next-themes";
import styles from "./Tableau.module.css";
import { createTableauEngine, type EngineSnapshot, type TableauEngine } from "./engine";
import type { TableauSession } from "./session";
import { stopSpeaking } from "@/hooks/useSpeechSynthesis";
import { useVoiceDictation, type DictationState } from "@/hooks/useVoiceDictation";
import { tTableauBoard, type TableauBoardKey } from "@/lib/translations/tableauBoard";
import { TABLEAU_QUESTIONS_PER_LESSON, type TableauAnswer, type TableauMeta } from "@/lib/ai/tableau/types";

/**
 * Mode Tableau overlay: a full-screen portal (z 9998, the VoiceModeOverlay
 * layer). React renders the static shell once; the engine drives the board,
 * the caption, the pill and the chrome imperatively through the data-tb
 * nodes. React owns only the start card, the end bar, the close button and
 * the typed-question field.
 */

const caveat = Caveat({ subsets: ["latin"], weight: ["500", "600", "700"], display: "swap" });

const THEME_KEY = "medart:tableau-theme";
const HAND_FALLBACK = "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive";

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
  a.step === b.step &&
  a.qa === b.qa &&
  a.listen === b.listen &&
  a.think === b.think &&
  (a.beats > 0) === (b.beats > 0) &&
  a.streamEnded === b.streamEnded &&
  a.failed === b.failed;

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

// ───────────── overlay ─────────────

export function TableauOverlay({ session, onClose, onRetry, onEnded }: TableauOverlayProps) {
  const lang = session.language;
  const t = useCallback((key: TableauBoardKey, vars?: Record<string, string | number>) => tTableauBoard(key, lang, vars), [lang]);
  const { resolvedTheme } = useTheme();
  const [initialTheme] = useState<"dark" | "light">(() => readThemeOverride() ?? (resolvedTheme === "dark" ? "dark" : "light"));
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const ids = useMemo(() => ({ edge: `tb${uid}edge`, rough: `tb${uid}rough`, prefix: `tb${uid}m`, grid: `tb${uid}grid` }), [uid]);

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
  const askOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;

  const [snap, setSnap] = useState<EngineSnapshot | null>(null);
  const [meta, setMeta] = useState<TableauMeta | null>(session.meta);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [micKey, setMicKey] = useState(0);
  const [askOpen, setAskOpen] = useState(false);
  const [askText, setAskText] = useState("");

  const setAsk = useCallback((open: boolean) => {
    askOpenRef.current = open;
    setAskOpen(open);
    if (!open) setAskText("");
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
      // QA without AI cost: the prototype's scripted question for this step.
      if (engine.qaActive()) return engine.cancelQA();
      const answers = session.scriptedAnswers;
      const current = engine.snapshot();
      if (!answers.length || !current.ready || !current.beats) return engine.toast(t("questionsWaitLesson"));
      const answer = answers[Math.min(current.step, answers.length - 1)];
      session.recordAnswer(answer);
      void engine.qaScripted(answer);
      return;
    }
    const mic = micStateRef.current;
    if (mic === "recording") {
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

  /** Esc: the step menu first, then a running question, then the board itself. */
  const handleEscape = useCallback(() => {
    const engine = engineRef.current;
    if (engine?.closeMenu()) return;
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
        handFamily: caveat.style.fontFamily,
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
            // The paywall modal (z 201) opens from the fetch wrapper: make room for it.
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

  const onAskSubmit = (e: FormEvent) => {
    e.preventDefault();
    const text = askText.trim();
    if (!text) return;
    setAsk(false);
    rootRef.current?.focus({ preventScroll: true });
    if (askedRef.current >= TABLEAU_QUESTIONS_PER_LESSON) {
      engineRef.current?.qaFail(t("questionsDone"));
      return;
    }
    void askQuestion(text);
  };

  const rootStyle = { "--hand": `${caveat.style.fontFamily}, ${HAND_FALLBACK}` } as CSSProperties;

  if (typeof document === "undefined") return null;
  return createPortal(
    <div ref={rootRef} className={styles.root} data-theme={initialTheme} role="dialog" aria-modal="true" aria-label={t("dialogLabel")} tabIndex={-1} style={rootStyle}>
      <svg data-tb="board" className={styles.board} xmlns="http://www.w3.org/2000/svg" role="img" aria-label={meta ? `${t("boardLabel")} · ${meta.title}` : t("boardLabel")}>
        <defs>
          <pattern id={ids.grid} width="36" height="36" patternUnits="userSpaceOnUse">
            <circle cx="18" cy="18" r="1.7" className={styles.griddot} />
          </pattern>
          <linearGradient id={ids.edge}>
            <stop offset="0" stopColor="#fff" />
            <stop offset="1" stopColor="#000" />
          </linearGradient>
          <filter id={ids.rough} filterUnits="userSpaceOnUse" x="-4000" y="-4000" width="10000" height="10000">
            <feTurbulence type="fractalNoise" baseFrequency="0.03 0.11" numOctaves={2} seed={7} />
            <feDisplacementMap in="SourceGraphic" scale={8} />
          </filter>
        </defs>
        <defs data-tb="masks" />
        <rect data-tb="grid" x="-4000" y="-4000" width="10000" height="10000" fill={`url(#${ids.grid})`} />
        <g>
          <g data-tb="layer-hl" />
          <g data-tb="layer-ink" />
          <g data-tb="layer-qa" />
          <g data-tb="pen" className={styles.pen}>
            <circle className={styles.halo} r="11" />
            <circle r="4.2" />
          </g>
        </g>
      </svg>
      <div className={styles.fadeTop} />
      <div className={styles.fadeBot} />

      <header data-tb="top" className={styles.top}>
        <button type="button" data-tb="backBtn" className={`${styles.rbtn} ${styles.backBtn}`} title={t("replayFromStart")} aria-label={t("replay")}>
          <ReplayIcon />
        </button>
        <div data-tb="ttl" className={styles.ttl}>
          <button type="button" data-tb="ttlBtn" className={styles.ttlBtn} aria-haspopup="menu" aria-expanded="false">
            <span data-tb="ttlText" />
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          <div data-tb="ttlSub" className={styles.ttlSub} />
          <div data-tb="menu" className={styles.menu} role="menu" aria-label={t("stepsMenu")} />
        </div>
        <div className={styles.right}>
          <div data-tb="dots" className={styles.dots} />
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
            <h2 className={styles.title}>{meta.title}</h2>
          ) : (
            <div className={styles.skel} aria-label={t("startPreparing")} role="status">
              <span />
              <span />
            </div>
          )}
          <div className={styles.meta}>{t("startMeta")}</div>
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
                <kbd>{t("hintSpace")}</kbd> {t("hintPause")} · <kbd>→</kbd> {t("hintNext")} · <kbd>M</kbd> {t("hintAsk")} · <kbd>D</kbd> {t("hintDark")}
              </div>
            </>
          )}
        </div>
      </div>

      <div data-tb="dock" className={styles.dock}>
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
        {askOpen && (
          <form className={styles.ask} onSubmit={onAskSubmit}>
            <label className={styles.srOnly} htmlFor={`${ids.prefix}ask`}>
              {t("typePlaceholder")}
            </label>
            <input
              ref={askInputRef}
              id={`${ids.prefix}ask`}
              type="text"
              value={askText}
              maxLength={300}
              autoComplete="off"
              enterKeyHint="send"
              placeholder={t("typePlaceholder")}
              onChange={(e) => setAskText(e.target.value)}
            />
            <button type="button" onClick={cancelQuestion}>
              {t("typeCancel")}
            </button>
            <button type="submit" className={styles.pri} disabled={!askText.trim()}>
              {t("typeSend")}
            </button>
          </form>
        )}
        <div data-tb="cap" className={styles.cap} aria-live="polite" />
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
          <button type="button" data-tb="nextBtn" className={styles.pb} title={t("nextTitle")} aria-label={t("nextAria")}>
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M5 5.5v13l10-6.5z" />
              <rect x="16.5" y="5.5" width="2.8" height="13" rx="1" />
            </svg>
          </button>
          <button type="button" data-tb="micBtn" className={`${styles.pb} ${styles.micBtn}`} aria-label={t("micAria")}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <rect x="9" y="3" width="6" height="11.5" rx="3" />
              <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
            </svg>
          </button>
        </div>
      </div>
      <button type="button" data-tb="themeBtn" className={`${styles.rbtn} ${styles.themeBtn}`} aria-label={t("themeAria")} />
      <div data-tb="toast" className={styles.toast} role="status" aria-live="polite" />
      {!session.fixture && <TableauMic key={micKey} ref={micRef} onState={onMicState} onStream={onMicStream} onSupported={onMicSupported} onTranscript={onTranscript} onError={onMicError} />}
    </div>,
    document.body
  );
}

export default TableauOverlay;
