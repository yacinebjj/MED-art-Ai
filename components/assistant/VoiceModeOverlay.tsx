"use client";

/**
 * Live Voice: a spoken conversation with MedArt Assistant (Gemini Live
 * style). One turn = listen → transcribe → ask → speak, then it listens again.
 *
 *  - Listening: the visit's shared microphone (lib/voice/mic.ts) — opened
 *    once, silenced between turns, so the browser doesn't ask « Autoriser le
 *    micro ? » again at every turn. Its level drives the orb (an analyser on
 *    the shared AudioContext); the turn ends by itself after ~1.3 s of
 *    silence once speech was heard, or on a tap / Space.
 *  - Thinking → speaking: the reply is read aloud AS IT ARRIVES — each
 *    finished line (never a code block, an SVG, a link or an image) goes to
 *    the browser's speech synthesis while the rest streams in, in the best
 *    voice the device has for its language (French, English, Arabic).
 *  - Same conversation as the chat: every turn also appears in the thread.
 * HUD: mute (no listening between turns), pause/resume, voice, end. On exit
 * the microphone is closed at once and the speech queue emptied.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Mic, MicOff, Pause, Play, Volume2, X } from "@/components/assistant/CopilotIcons";
import { latexToText } from "@/lib/assistant-markdown";
import { replyLanguage, type ReplyLanguage } from "@/lib/reply-language";
import { sayThresholds } from "@/lib/thresholds";
import { cn } from "@/lib/utils";
import { useBackCloses } from "@/hooks/useBackCloses";
import { playChime } from "@/lib/voice/chime";
import { shownError } from "@/lib/browser-error";
import { acquireMic, releaseMic, sharedAudioContext, takeMicTip } from "@/lib/voice/mic";
import { speakUtterance } from "@/lib/voice/speech-engine";
import { rankVoices } from "@/lib/voice/voices";
import { useLanguage } from "@/providers/LanguageProvider";

type VoiceState = "idle" | "listening" | "transcribing" | "thinking" | "speaking";
type SpeechLang = "fr" | "en" | "ar";

const SPEECH_THRESHOLD = 0.045;
const SILENCE_AFTER_SPEECH_MS = 1300;
const MAX_TURN_MS = 45_000;
/** A streaming line longer than this is spoken up to its last full sentence, without waiting for its end. */
const LONG_LINE_CHARS = 260;

const COPY = {
  fr: {
    states: {
      idle: "En pause — touche l'orbe pour parler",
      listening: "Je t'écoute…",
      transcribing: "Je transcris…",
      thinking: "Je réfléchis…",
      speaking: "Je te réponds…",
    },
    dialog: "Mode vocal MedArt",
    you: "Toi",
    hint: "Espace : terminer ton tour / passer la réponse · Échap : quitter",
    heardNothing: "Je n'ai rien entendu. Réessaie.",
    notUnderstood: "Je n'ai pas compris. Réessaie.",
    failed: "Une erreur est survenue.",
    micBlocked: "Micro inaccessible : autorise l'accès au micro dans ton navigateur.",
    mute: "Couper le micro",
    unmute: "Réactiver le micro",
    pause: "Mettre la réponse en pause",
    resume: "Reprendre la réponse",
    voice: "Voix",
    switchVoice: "Changer de voix",
    end: "Terminer",
    endTitle: "Quitter le mode vocal (Échap)",
  },
  en: {
    states: {
      idle: "Paused — tap the orb to talk",
      listening: "Listening…",
      transcribing: "Transcribing…",
      thinking: "Thinking…",
      speaking: "Answering…",
    },
    dialog: "MedArt voice mode",
    you: "You",
    hint: "Space: end your turn / skip the answer · Esc: leave",
    heardNothing: "I didn't hear anything. Try again.",
    notUnderstood: "I didn't catch that. Try again.",
    failed: "Something went wrong.",
    micBlocked: "Microphone unavailable: allow microphone access in your browser.",
    mute: "Mute the microphone",
    unmute: "Unmute the microphone",
    pause: "Pause the answer",
    resume: "Resume the answer",
    voice: "Voice",
    switchVoice: "Switch voice",
    end: "End",
    endTitle: "Leave voice mode (Esc)",
  },
} as const;

/** `core`: the sphere's gradient; `light`: its ambient light ("r g b") and that light's peak opacity. */
const STATE_TONES: Record<VoiceState, { core: string; light: string; peak: number }> = {
  idle: { core: "from-slate-300 via-slate-500 to-slate-700", light: "148 163 184", peak: 0.3 },
  listening: { core: "from-sky-200 via-cyan-400 to-sky-600", light: "34 211 238", peak: 0.5 },
  transcribing: { core: "from-cyan-200 via-sky-400 to-indigo-600", light: "56 189 248", peak: 0.46 },
  thinking: { core: "from-fuchsia-300 via-violet-500 to-indigo-700", light: "139 92 246", peak: 0.52 },
  speaking: { core: "from-cyan-200 via-blue-500 to-violet-600", light: "59 130 246", peak: 0.54 },
};

const VOICE_STATES = Object.keys(STATE_TONES) as VoiceState[];

/** The light pooled around the orb: an eased radial falloff that reaches zero at its own edge, so it never shows a boundary. */
function ambientLight({ light, peak }: { light: string; peak: number }): string {
  const at = (share: number) => `rgb(${light} / ${(peak * share).toFixed(3)})`;
  return `radial-gradient(closest-side, ${at(1)} 0%, ${at(0.55)} 22%, ${at(0.26)} 42%, ${at(0.1)} 62%, ${at(0.03)} 80%, transparent 100%)`;
}

/** The low glow rising from the foot of the screen, in the state's colour. */
function footGlow({ light, peak }: { light: string; peak: number }): string {
  const at = (share: number) => `rgb(${light} / ${(peak * share).toFixed(3)})`;
  return `radial-gradient(ellipse 85% 70% at 50% 100%, ${at(0.62)} 0%, ${at(0.26)} 38%, ${at(0.07)} 68%, transparent 100%)`;
}

const HUD_DISC =
  "flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/[0.09] text-white ring-1 ring-inset ring-white/[0.08] transition-[background-color,transform] duration-150 hover:bg-white/[0.16] active:scale-95 disabled:opacity-35 disabled:hover:bg-white/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60";

/** Text that reads well aloud: no markdown, code, links, images, table rules or emoji, formulas in plain signs, thresholds in words (« supérieur à 500 ms »); a pause after headings and list lines. */
function toSpeakable(markdown: string, language: ReplyLanguage): string {
  return sayThresholds(markdown, language)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)/g, (_, block?: string, bracket?: string, inline?: string) => latexToText(block ?? bracket ?? inline ?? "").trim())
    .replace(/\$(?=\S)([^$\n]*?\S)\$(?!\d)/g, (_, inline: string) => latexToText(inline).trim())
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/^\s*\|?[\s:|-]*-{3,}[\s:|-]*$/gm, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/\|/g, ", ")
    .replace(/[*_~>#]/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/([^\s.!?;:,؟…])[ \t]*\n+/g, "$1. ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,.;:]+/, "")
    .trim();
}

function isArabicText(text: string): boolean {
  const arabic = text.match(/[؀-ۿ]/g)?.length ?? 0;
  return arabic > text.length * 0.2;
}

/** Splits long replies into sentence chunks (some engines stop on very long utterances). */
function chunkForSpeech(text: string): string[] {
  const sentences = text.match(/[^.!?؟]+[.!?؟]*/g) ?? [text];
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if ((current + sentence).length > 220 && current) {
      chunks.push(current.trim());
      current = "";
    }
    current += sentence;
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

/** Index just after the last sentence end of `text` (not a "1." or "2.5"), or -1. */
function lastSentenceEnd(text: string): number {
  const ends = /[.!?؟…](?=\s)/g;
  let cut = -1;
  let match: RegExpExecArray | null;
  while ((match = ends.exec(text))) {
    if (!/\d/.test(text[match.index - 1] ?? "")) cut = match.index + 1;
  }
  return cut;
}

/** Where the spoken part of a streaming reply may end: after its last finished line (or sentence, on a long line), never inside an open code block. */
function speakableEnd(raw: string, from: number, final: boolean): number {
  let end = final ? raw.length : raw.lastIndexOf("\n") + 1;
  if (!final && end <= from && raw.length - from > LONG_LINE_CHARS) {
    const cut = lastSentenceEnd(raw.slice(from));
    if (cut > 0) end = from + cut;
  }
  const fences = /^[ \t]{0,3}(?:```|~~~)/gm;
  let open = -1;
  let match: RegExpExecArray | null;
  const head = raw.slice(0, end);
  while ((match = fences.exec(head))) open = open === -1 ? match.index : -1;
  if (open !== -1) end = open;
  return Math.max(from, end);
}

const DEFAULT_LANG: Record<SpeechLang, string> = { fr: "fr-FR", en: "en-US", ar: "ar-SA" };

/** "Microsoft Denise Online (Natural) - French (France)" → "Denise". */
function shortVoiceName(name: string): string {
  return name.replace(/^Microsoft\s+/i, "").replace(/\s+(?:Online\b.*|\(.*|-\s.*)$/i, "").trim() || name;
}

/** A spoken reply: lines are queued as they arrive and read one after another. */
interface Speaker {
  /** Queues text; false once the speaker is stopped (nothing more is read). */
  push(text: string): boolean;
  /** No more text will come: `done` settles once the queue is read. */
  end(): void;
  stop(): void;
  done: Promise<void>;
}

export function VoiceModeOverlay({
  open,
  onClose,
  onAsk,
}: {
  open: boolean;
  onClose: () => void;
  /** Sends the question to the conversation; `onPartial` gets the reply as it streams; resolves with the whole reply. */
  onAsk: (text: string, onPartial?: (soFar: string) => void) => Promise<string>;
}) {
  const reduceMotion = useReducedMotion();
  const { language } = useLanguage();
  const uiLang: "fr" | "en" = language === "en" ? "en" : "fr";
  const copy = COPY[uiLang];
  useBackCloses(open, onClose);
  const [state, setState] = useState<VoiceState>("idle");
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [caption, setCaption] = useState<{ you: string; assistant: string }>({ you: "", assistant: "" });
  const [notice, setNotice] = useState<string | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceIndex, setVoiceIndex] = useState(0);
  const [mounted, setMounted] = useState(false);

  const orbRef = useRef<HTMLDivElement>(null);
  const captionRef = useRef<HTMLParagraphElement>(null);
  const levelRef = useRef(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const holdingMicRef = useRef(false);
  const startingRef = useRef(false);
  const speakerRef = useRef<Speaker | null>(null);
  const askingRef = useRef(false);
  const rafRef = useRef(0);
  const activeRef = useRef(false);
  const mutedRef = useRef(false);
  const stateRef = useRef<VoiceState>("idle");
  const listenRef = useRef<() => void>(() => undefined);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Available synthesis voices (they load asynchronously in most browsers).
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const load = () => setVoices(window.speechSynthesis.getVoices().filter((v) => /^(fr|ar|en)/i.test(v.lang)));
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);

  /** Each language's voices, the warmest first (lib/voice/voices.ts, shared with read-aloud). */
  const pools = useMemo(() => ({ fr: rankVoices(voices, "fr"), en: rankVoices(voices, "en"), ar: rankVoices(voices, "ar") }) as Record<SpeechLang, SpeechSynthesisVoice[]>, [voices]);
  const pickVoice = useCallback((lang: SpeechLang) => {
    const pool = pools[lang];
    return pool.length > 0 ? pool[voiceIndex % pool.length] : undefined;
  }, [pools, voiceIndex]);
  const currentVoice = pickVoice(uiLang);

  // Orb animation: writes the live level into a CSS variable (no re-render per frame, no write when it doesn't move).
  useEffect(() => {
    if (!open) return;
    let written = -1;
    const tick = () => {
      levelRef.current = levelRef.current < 0.002 ? 0 : levelRef.current * 0.9;
      const level = Math.round(levelRef.current * 1000) / 1000;
      const el = orbRef.current;
      if (el && level !== written) {
        el.style.setProperty("--level", level.toFixed(3));
        written = level;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [open]);

  // The reply's caption follows its newest words.
  useEffect(() => {
    const el = captionRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [caption.assistant]);

  /** Stops listening and gives the microphone back (silenced; closed at once with `now`). */
  const stopListening = useCallback((options?: { now?: boolean }) => {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      try {
        recorder.stop();
      } catch {
        /* already stopped */
      }
    }
    sourceRef.current?.disconnect();
    sourceRef.current = null;
    if (holdingMicRef.current) {
      holdingMicRef.current = false;
      releaseMic(options);
    }
  }, []);

  const createSpeaker = useCallback((): Speaker => {
    const synth = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
    const queue: string[] = [];
    let busy = false;
    let ended = false;
    let stopped = false;
    let finish: () => void = () => undefined;
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const pump = () => {
      if (stopped || !activeRef.current || !synth) {
        finish();
        return;
      }
      if (busy) return;
      const next = queue.shift();
      if (next === undefined) {
        if (ended) finish();
        return;
      }
      busy = true;
      const lang: SpeechLang = isArabicText(next) ? "ar" : uiLang;
      const voice = pickVoice(lang);
      const utterance = new SpeechSynthesisUtterance(next);
      utterance.lang = voice?.lang ?? DEFAULT_LANG[lang];
      if (voice) utterance.voice = voice;
      utterance.rate = 1;
      utterance.onboundary = () => {
        levelRef.current = Math.min(1, levelRef.current + 0.55);
      };
      const after = () => {
        busy = false;
        pump();
      };
      utterance.onend = after;
      utterance.onerror = after;
      // Held until it ends and the engine resumed (lib/voice/speech-engine.ts); the mic stays as Live Voice keeps it.
      speakUtterance(utterance, { keepMic: true });
    };
    return {
      push(text) {
        if (stopped) return false;
        queue.push(...chunkForSpeech(text));
        pump();
        return true;
      },
      end() {
        ended = true;
        pump();
      },
      stop() {
        stopped = true;
        queue.length = 0;
        synth?.cancel();
        finish();
      },
      done,
    };
  }, [pickVoice, uiLang]);

  const continueOrRest = useCallback(() => {
    if (activeRef.current && !mutedRef.current) listenRef.current();
    else setState("idle");
  }, []);

  const finishTurn = useCallback(
    async (blob: Blob) => {
      if (!activeRef.current) return;
      if (blob.size < 2000) {
        setNotice(copy.heardNothing);
        continueOrRest();
        return;
      }
      setState("transcribing");
      try {
        const form = new FormData();
        form.append("file", blob, blob.type.includes("mp4") ? "voice.mp4" : "voice.webm");
        const res = await fetch("/api/assistant/transcribe", { method: "POST", body: form });
        const data = await res.json().catch(() => ({}));
        const text = typeof data?.text === "string" ? data.text.trim() : "";
        if (!res.ok || !text) throw new Error(typeof data?.error === "string" ? data.error : copy.notUnderstood);
        if (!activeRef.current) return;
        setCaption({ you: text, assistant: "" });
        setPaused(false);
        setState("thinking");

        // Spoken while it streams: each finished line is queued as soon as it is in.
        const speaker = createSpeaker();
        speakerRef.current = speaker;
        let raw = "";
        let consumed = 0;
        let spoken = "";
        const feed = (soFar: string, final: boolean) => {
          if (!activeRef.current || !soFar.startsWith(raw.slice(0, consumed))) return;
          raw = soFar;
          const end = speakableEnd(raw, consumed, final);
          if (end <= consumed) return;
          const piece = toSpeakable(raw.slice(consumed, end), replyLanguage([text], uiLang, raw));
          consumed = end;
          if (!piece) return;
          spoken = spoken ? `${spoken} ${piece}` : piece;
          setCaption({ you: text, assistant: spoken });
          if (speaker.push(piece) && stateRef.current === "thinking") setState("speaking");
        };
        askingRef.current = true;
        let reply = "";
        try {
          // A failure is said without its warning sign.
          reply = (await onAsk(text, (soFar) => feed(soFar, false))).replace(/^⚠️\s*/, "");
        } finally {
          askingRef.current = false;
        }
        if (!activeRef.current) return;
        feed(reply, true);
        speaker.end();
        await speaker.done;
        if (speakerRef.current === speaker) speakerRef.current = null;
        if (!activeRef.current) return;
        continueOrRest();
      } catch (error) {
        setNotice(shownError(error, copy.failed));
        continueOrRest();
      }
    },
    [copy, createSpeaker, onAsk, continueOrRest, uiLang]
  );

  const listen = useCallback(async () => {
    if (!activeRef.current || startingRef.current) return;
    startingRef.current = true;
    stopListening();
    try {
      const audioContext = sharedAudioContext();
      let stream: MediaStream;
      try {
        stream = await acquireMic();
      } catch {
        setNotice(copy.micBlocked);
        setState("idle");
        return;
      }
      holdingMicRef.current = true;
      if (!activeRef.current) {
        stopListening({ now: true });
        return;
      }
      const tip = takeMicTip(uiLang);
      if (tip) setNotice(`${tip.title} — ${tip.description}`);
      // Capturing lets a context started outside the tap run (iOS).
      if (audioContext && audioContext.state === "suspended") void audioContext.resume().catch(() => undefined);

      let analyser: AnalyserNode | null = null;
      if (audioContext) {
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 1024;
        const source = audioContext.createMediaStreamSource(stream);
        source.connect(analyser);
        sourceRef.current = source;
      }
      const samples = analyser ? new Float32Array(analyser.fftSize) : null;

      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        playChime("stop");
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        if (recorderRef.current === recorder) recorderRef.current = null;
        stopListening();
        void finishTurn(blob);
      };
      recorder.start();
      playChime("start");
      setNotice(null);
      setPaused(false);
      setState("listening");

      const startedAt = performance.now();
      let heardSpeech = false;
      let lastLoud = performance.now();
      const monitor = () => {
        if (recorderRef.current !== recorder || recorder.state === "inactive") return;
        const now = performance.now();
        if (analyser && samples) {
          analyser.getFloatTimeDomainData(samples);
          let sum = 0;
          for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
          const rms = Math.sqrt(sum / samples.length);
          levelRef.current = Math.max(levelRef.current, Math.min(1, rms * 9));
          if (rms > SPEECH_THRESHOLD) {
            heardSpeech = true;
            lastLoud = now;
          }
        }
        if ((heardSpeech && now - lastLoud > SILENCE_AFTER_SPEECH_MS) || now - startedAt > MAX_TURN_MS) {
          recorder.stop();
          return;
        }
        requestAnimationFrame(monitor);
      };
      requestAnimationFrame(monitor);
    } catch {
      stopListening();
      setNotice(copy.micBlocked);
      setState("idle");
    } finally {
      startingRef.current = false;
    }
  }, [copy, finishTurn, stopListening, uiLang]);

  useEffect(() => {
    listenRef.current = () => void listen();
  }, [listen]);

  // Open → start listening. Close/unmount → release everything, the microphone closed at once.
  useEffect(() => {
    if (!open) return;
    activeRef.current = true;
    setCaption({ you: "", assistant: "" });
    setNotice(null);
    setPaused(false);
    void listen();
    return () => {
      activeRef.current = false;
      speakerRef.current?.stop();
      speakerRef.current = null;
      // The microphone is given back, kept silent a few minutes: the next dictation asks for nothing.
      stopListening();
      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
      setState("idle");
    };
    // Only on open/close.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function handleOrbTap() {
    const current = stateRef.current;
    if (current === "listening") recorderRef.current?.stop();
    else if (current === "speaking") {
      // Skip the answer: the rest of it still lands in the thread.
      speakerRef.current?.stop();
      setPaused(false);
      if (askingRef.current) setState("thinking");
    } else if (current === "idle") void listen();
  }

  // Keyboard: Space ends your turn / skips the reply (unless a control has the focus), Escape exits.
  const orbTapRef = useRef(handleOrbTap);
  orbTapRef.current = handleOrbTap;
  useEffect(() => {
    if (!open) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.code === "Space") {
        const target = e.target as HTMLElement | null;
        if (target && target.closest("button, input, textarea, select, [contenteditable='true']") && !target.closest("[data-voice-orb]")) return;
        e.preventDefault();
        orbTapRef.current();
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    if (next && stateRef.current === "listening") {
      stopListening();
      setState("idle");
    } else if (!next && stateRef.current === "idle") void listen();
  }

  function togglePause() {
    if (!("speechSynthesis" in window)) return;
    if (paused) window.speechSynthesis.resume();
    else window.speechSynthesis.pause();
    setPaused(!paused);
  }

  const voiceCount = pools[uiLang].length;
  const tone = STATE_TONES[state];

  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={copy.dialog}
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 1.015 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 1.01 }}
          transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[9998] flex flex-col items-center justify-between overflow-hidden bg-[#050608] px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(0.875rem+env(safe-area-inset-top))] text-white"
        >
          {/* A low glow at the foot of the screen in the state's colour: static gradients, cross-faded. */}
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[58%]">
            {VOICE_STATES.map((key) => (
              <span key={key} className="absolute inset-0 transition-opacity duration-700 ease-out" style={{ opacity: key === state ? 1 : 0, background: footGlow(STATE_TONES[key]) }} />
            ))}
          </div>

          <div className="relative flex w-full max-w-xl items-center justify-between gap-3">
            <span className="inline-flex h-9 items-center gap-2 rounded-full bg-white/[0.07] pl-3 pr-3.5 text-[13.5px] font-semibold tracking-[-0.005em] text-white/90 ring-1 ring-inset ring-white/[0.08]">
              <span className="relative flex h-2 w-2">
                {state === "listening" && !reduceMotion && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ backgroundColor: `rgb(${tone.light})` }} />
                )}
                <span className="relative inline-flex h-2 w-2 rounded-full transition-colors duration-500" style={{ backgroundColor: `rgb(${tone.light})` }} />
              </span>
              Live
              <span className="font-medium text-white/40">MedArt</span>
            </span>
            <button
              type="button"
              onClick={() => setVoiceIndex((i) => i + 1)}
              disabled={voiceCount < 2}
              title={copy.switchVoice}
              aria-label={currentVoice ? `${copy.switchVoice} (${shortVoiceName(currentVoice.name)})` : copy.switchVoice}
              className="inline-flex h-9 min-w-0 max-w-[55%] items-center gap-1.5 rounded-full bg-white/[0.07] px-3.5 text-[13.5px] font-medium text-white/80 ring-1 ring-inset ring-white/[0.08] transition-colors hover:bg-white/[0.13] disabled:opacity-60 disabled:hover:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <Volume2 className="h-4 w-4 shrink-0" />
              <span className="truncate">{currentVoice ? shortVoiceName(currentVoice.name) : copy.voice}</span>
            </button>
          </div>

          {/* The orb, free-floating: no frame, no box. Its light is drawn with
              radial gradients that fade to nothing at their own edge — never a
              blur filter, which iOS Safari clips into a hard-edged square on a
              moving 3D layer (the "box" around the sphere). The pools reach
              far past the orb, so no edge ever shows; each state's colour
              cross-fades into the next. The layers that scale with the voice
              are composited (will-change), so they move without repainting. */}
          <button
            type="button"
            data-voice-orb=""
            onClick={handleOrbTap}
            aria-label={copy.states[state]}
            className="relative flex h-72 w-72 items-center justify-center rounded-full focus:outline-none sm:h-80 sm:w-80"
          >
            <div ref={orbRef} className="relative flex h-full w-full items-center justify-center" style={{ ["--level" as string]: 0 }}>
              <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-[340%] w-[340%] -translate-x-1/2 -translate-y-1/2">
                {VOICE_STATES.map((key) => (
                  <span
                    key={key}
                    className="absolute inset-0 rounded-full transition-opacity duration-700 ease-out"
                    style={{ opacity: key === state ? 0.45 : 0, background: ambientLight(STATE_TONES[key]) }}
                  />
                ))}
              </span>
              <span
                aria-hidden
                className="pointer-events-none absolute inset-0 will-change-transform"
                style={{ transform: "scale(calc(0.92 + var(--level) * 0.4))", transition: "transform 80ms linear" }}
              >
                {VOICE_STATES.map((key) => (
                  <span
                    key={key}
                    className="absolute -inset-[40%] rounded-full transition-opacity duration-700 ease-out"
                    style={{ opacity: key === state ? 1 : 0, background: ambientLight(STATE_TONES[key]) }}
                  />
                ))}
              </span>
              {(state === "thinking" || state === "transcribing") && !reduceMotion && (
                // Only the thin orbit rings live in 3D.
                <span aria-hidden className="pointer-events-none absolute inset-0 [perspective:900px]">
                  <motion.span
                    aria-hidden
                    className="absolute inset-4 rounded-full border border-violet-300/25"
                    style={{ transformStyle: "preserve-3d" }}
                    animate={{ rotateX: [65, 65], rotateZ: [0, 360] }}
                    transition={{ duration: 2.4, repeat: Infinity, ease: "linear" }}
                  />
                  <motion.span
                    aria-hidden
                    className="absolute inset-10 rounded-full border border-cyan-200/20"
                    style={{ transformStyle: "preserve-3d" }}
                    animate={{ rotateY: [70, 70], rotateZ: [360, 0] }}
                    transition={{ duration: 3.2, repeat: Infinity, ease: "linear" }}
                  />
                </span>
              )}
              {state === "speaking" && !reduceMotion && (
                <span
                  aria-hidden
                  className="absolute inset-8 rounded-full border border-sky-200/20"
                  style={{ transform: "scale(calc(1 + var(--level) * 0.25))", transition: "transform 80ms linear" }}
                />
              )}
              <motion.span
                aria-hidden
                className="relative h-40 w-40 rounded-full will-change-transform sm:h-44 sm:w-44"
                style={{ transform: "scale(calc(1 + var(--level) * 0.28))", transition: "transform 70ms linear" }}
                animate={reduceMotion || state === "listening" || state === "speaking" ? undefined : { scale: [1, 1.04, 1] }}
                transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
              >
                {VOICE_STATES.map((key) => (
                  <span
                    key={key}
                    className={cn("absolute inset-0 rounded-full bg-gradient-to-br transition-opacity duration-700 ease-out", STATE_TONES[key].core)}
                    style={{ opacity: key === state ? 1 : 0 }}
                  />
                ))}
                {/* Shading and a specular highlight over the colour: a lit sphere, no filters. */}
                <span className="absolute inset-0 rounded-full shadow-[inset_-18px_-22px_40px_rgba(2,6,23,0.55),inset_14px_16px_30px_rgba(255,255,255,0.35)]" />
                <span className="absolute left-[20%] top-[14%] h-12 w-16 rotate-[-25deg] rounded-full bg-[radial-gradient(closest-side,rgba(255,255,255,0.6),rgba(255,255,255,0.18)_55%,transparent)]" />
              </motion.span>
            </div>
          </button>

          <div className="relative w-full max-w-xl text-center" aria-live="polite">
            <p className="text-[19px] font-medium tracking-[-0.012em] text-white/90">{copy.states[state]}</p>
            {notice && <p className="mt-1.5 text-[14px] text-amber-300/90">{notice}</p>}
            {caption.you && (
              <p dir="auto" className="mx-auto mt-3 line-clamp-2 max-w-md text-[14px] leading-snug text-white/45">
                {copy.you} : « {caption.you} »
              </p>
            )}
            {caption.assistant && (
              <p
                ref={captionRef}
                dir="auto"
                className={cn(
                  "mx-auto mt-2 max-h-32 max-w-lg overflow-y-auto overscroll-contain text-[15px] leading-relaxed text-white/80 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
                  caption.assistant.length > 240 && "[mask-image:linear-gradient(to_bottom,transparent,black_22%)]"
                )}
              >
                {caption.assistant}
              </p>
            )}
            <p className="mt-3 hidden text-[12px] text-white/30 sm:block">{copy.hint}</p>
          </div>

          <div className="relative flex items-center gap-3">
            <button
              type="button"
              onClick={toggleMute}
              aria-pressed={muted}
              aria-label={muted ? copy.unmute : copy.mute}
              title={muted ? copy.unmute : copy.mute}
              className={cn(HUD_DISC, muted && "bg-white text-slate-950 ring-white hover:bg-white")}
            >
              {muted ? <MicOff className="h-[22px] w-[22px]" /> : <Mic className="h-[22px] w-[22px]" />}
            </button>
            <button
              type="button"
              onClick={togglePause}
              disabled={state !== "speaking"}
              aria-label={paused ? copy.resume : copy.pause}
              title={paused ? copy.resume : copy.pause}
              className={HUD_DISC}
            >
              {paused ? <Play className="h-[22px] w-[22px]" /> : <Pause className="h-[22px] w-[22px]" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={copy.endTitle}
              title={copy.endTitle}
              className="ms-2 inline-flex h-14 items-center gap-2 rounded-full bg-rose-500 pe-6 ps-5 text-[15.5px] font-semibold tracking-[-0.01em] text-white shadow-[0_10px_30px_-10px_rgba(244,63,94,0.75)] transition-[transform,background-color] duration-150 hover:bg-rose-600 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              <X className="h-5 w-5" strokeWidth={2.5} />
              {copy.end}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
