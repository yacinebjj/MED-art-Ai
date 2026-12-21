"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { acquireMic, releaseMic, sharedAudioContext } from "@/lib/voice/mic";
import { DICTATION_MAX_SECONDS, DICTATION_MIN_MS, createDictationRecorder, transcribeDictationClip } from "@/lib/voice/dictation";
import type { SpokenLanguage } from "@/lib/voice/spoken-language";

/**
 * getUserMedia rejects with a DOMException whose `.name` is standardized but
 * whose `.message` is not (Firefox's NotFoundError reads "The object can not
 * be found here.") — branching on `.name` gives an actionable French reason.
 * Same mapping as the MedArt Assistant page's own dictation.
 */
export function describeMicError(error: unknown): string {
  if (error instanceof DOMException) {
    switch (error.name) {
      case "NotFoundError":
      case "DevicesNotFoundError":
        return "Aucun microphone détecté sur cet appareil. Vérifie qu'un micro est branché et sélectionné comme périphérique par défaut.";
      case "NotAllowedError":
      case "PermissionDeniedError":
      case "SecurityError":
        return "Accès au micro refusé. Autorise le micro pour ce site dans les réglages de ton navigateur, puis réessaie.";
      case "NotReadableError":
      case "TrackStartError":
        return "Le micro est déjà utilisé par une autre application. Ferme-la puis réessaie.";
      case "OverconstrainedError":
      case "ConstraintNotSatisfiedError":
        return "Le microphone détecté ne convient pas. Réessaie avec un autre micro si possible.";
      default:
        break;
    }
  }
  return error instanceof Error ? error.message : "Autorise l'accès au micro pour dicter ta question.";
}

export type DictationState = "idle" | "recording" | "transcribing";

interface UseVoiceDictationOptions {
  /** Receives the transcript of each finished clip (already trimmed, never empty) and the language it was spoken in. */
  onTranscript: (text: string, language: SpokenLanguage | null) => void;
  onError: (title: string, description: string) => void;
}

/**
 * MediaRecorder → /api/assistant/transcribe dictation, shared with the MedArt
 * Assistant composer (lib/voice/dictation.ts: the recording format, the length
 * limits and the upload; lib/ai/dictation.ts: the engines). One clip per
 * start/stop: a tap shorter than DICTATION_MIN_MS is dropped without a word,
 * a clip reaching DICTATION_MAX_SECONDS stops by itself and is transcribed,
 * and one with nothing audible leaves the composer as it was. The microphone is the visit's shared one (lib/voice/mic.ts): a
 * second dictation reuses it — no new « Autoriser le micro ? » — and it goes
 * silent between clips. cancel() drops a clip without transcribing it.
 */
export function useVoiceDictation({ onTranscript, onError }: UseVoiceDictationOptions) {
  const [state, setState] = useState<DictationState>("idle");
  const [supported, setSupported] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  /** The microphone stream while recording (for a live level meter), null otherwise. */
  const [stream, setStream] = useState<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** Stops the clip at DICTATION_MAX_SECONDS. */
  const limitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedAtRef = useRef(0);
  const mountedRef = useRef(true);
  // Set while the mic permission prompt / getUserMedia is pending — the state
  // is still "idle" then, so without this a second click started a second
  // recorder and orphaned the first stream (microphone left on).
  const startingRef = useRef(false);
  /** cancel(): the clip being recorded is dropped, never transcribed. */
  const discardRef = useRef(false);
  // Latest callbacks without re-creating start/stop on every parent render.
  const callbacksRef = useRef({ onTranscript, onError });
  callbacksRef.current = { onTranscript, onError };

  useEffect(() => {
    mountedRef.current = true;
    setSupported(typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function" && typeof MediaRecorder !== "undefined");
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearInterval(timerRef.current);
      if (limitRef.current) clearTimeout(limitRef.current);
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
      }
      // The page is gone: the microphone closes now rather than idling.
      if (streamRef.current) releaseMic({ now: true });
      streamRef.current = null;
    };
  }, []);

  const transcribe = useCallback(async (blob: Blob) => {
    if (blob.size === 0) {
      if (mountedRef.current) setState("idle");
      return;
    }
    setState("transcribing");
    try {
      const { text, language } = await transcribeDictationClip(blob);
      // Silence or noise only: the composer stays as it was, without a word.
      if (mountedRef.current && text) callbacksRef.current.onTranscript(text, language);
    } catch (error) {
      if (mountedRef.current) {
        callbacksRef.current.onError("Transcription impossible", error instanceof Error ? error.message : "La dictée vocale a échoué. Réessaie.");
      }
    } finally {
      if (mountedRef.current) setState("idle");
    }
  }, []);

  const start = useCallback(async () => {
    if (!supported || startingRef.current || recorderRef.current?.state === "recording") return;
    startingRef.current = true;
    // Inside the tap: iOS only lets an AudioContext run when it is resumed by a gesture (the live waveform).
    sharedAudioContext();
    let stream: MediaStream | null = null;
    try {
      stream = await acquireMic();
      if (!mountedRef.current) {
        // Unmounted while the permission prompt was open — hand the mic back now.
        releaseMic();
        return;
      }
      const activeStream = stream;
      streamRef.current = activeStream;
      setStream(activeStream);
      chunksRef.current = [];
      discardRef.current = false;
      const recorder = createDictationRecorder(activeStream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        chunksRef.current = [];
        releaseMic();
        streamRef.current = null;
        if (mountedRef.current) setStream(null);
        if (timerRef.current) clearInterval(timerRef.current);
        if (limitRef.current) clearTimeout(limitRef.current);
        // × (cancel) or an accidental tap: dropped, never transcribed.
        if (discardRef.current || Date.now() - startedAtRef.current < DICTATION_MIN_MS) {
          discardRef.current = false;
          if (mountedRef.current) setState("idle");
          return;
        }
        void transcribe(blob);
      };
      recorder.start();
      startedAtRef.current = Date.now();
      limitRef.current = setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, DICTATION_MAX_SECONDS * 1000);
      setElapsedSeconds(0);
      timerRef.current = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
      setState("recording");
    } catch (error) {
      // e.g. MediaRecorder unsupported for this stream — never leave the mic on.
      if (stream) releaseMic({ now: true });
      streamRef.current = null;
      if (mountedRef.current) {
        setStream(null);
        setState("idle");
        callbacksRef.current.onError("Micro inaccessible", describeMicError(error));
      }
    } finally {
      startingRef.current = false;
    }
  }, [supported, transcribe]);

  const stop = useCallback(() => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }, []);

  /** Ends the recording and throws the clip away (the composer keeps what it had). */
  const cancel = useCallback(() => {
    if (recorderRef.current?.state !== "recording") return;
    discardRef.current = true;
    recorderRef.current.stop();
  }, []);

  const toggle = useCallback(() => {
    if (state === "recording") stop();
    else if (state === "idle") void start();
  }, [state, start, stop]);

  return { state, supported, elapsedSeconds, stream, start, stop, cancel, toggle };
}
