"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";
import type { CopilotComposerFieldHandle } from "@/components/assistant/CopilotComposerField";
import { useToast } from "@/components/ui/Toast";
import { useStableCallback } from "@/hooks/useStableCallback";
import { useVoiceDictation } from "@/hooks/useVoiceDictation";
import { COPILOT_MESSAGE_MAX_CHARS } from "@/lib/chat-constants";
import { playChime } from "@/lib/voice/chime";
import { takeMicTip } from "@/lib/voice/mic";
import { spokenLanguageFor, type SpokenClip, type SpokenLanguage } from "@/lib/voice/spoken-language";

/** What a Copilot's field holds at most: past the longest message, its counter turns red and Send says why. */
export const COMPOSER_FIELD_MAX_CHARS = COPILOT_MESSAGE_MAX_CHARS * 2;

export interface ComposerDictation {
  /** The microphone is on: the level meter stands where the text was. */
  recording: boolean;
  /** The clip is being written. */
  transcribing: boolean;
  supported: boolean;
  stream: MediaStream | null;
  /** Starts, or stops and writes what was said. */
  toggle: () => void;
  /** Stops, and sends what was said as soon as it is written. */
  send: () => void;
  /** The language this message was spoken in, when it is still the dictation; the next message starts afresh. */
  takeSpokenLanguage: (message: string) => SpokenLanguage | null;
}

/**
 * Dictation in a Copilot's bar (both of them): a tap on the microphone, a
 * soft chime, the live level in place of the text; a second tap writes what
 * was said after what was typed — even while it was being written. Send while
 * speaking sends it. Escape drops it, Ctrl/⌘+M starts and stops it
 * (`shortcut`: off while voice mode or the board holds the microphone).
 */
export function useComposerDictation({
  field,
  value,
  onValueChange,
  language,
  onSend,
  shortcut,
}: {
  field: RefObject<CopilotComposerFieldHandle>;
  /** The host's text: the field isn't there while the level meter is. */
  value: string;
  onValueChange: (value: string) => void;
  language: "fr" | "en";
  onSend: () => void;
  shortcut: boolean;
}): ComposerDictation {
  const { toast } = useToast();
  const clips = useRef<SpokenClip[]>([]);
  const sendAfter = useRef(false);
  const sendNow = useStableCallback(onSend);

  const write = useStableCallback((spoken: string, spokenIn: SpokenLanguage | null) => {
    if (spokenIn) clips.current.push({ text: spoken, language: spokenIn });
    const typed = (field.current?.value() ?? value).trim();
    const text = (typed ? `${typed} ${spoken}` : spoken).slice(0, COMPOSER_FIELD_MAX_CHARS);
    if (field.current) field.current.setValue(text);
    else onValueChange(text);
    if (!sendAfter.current) return;
    sendAfter.current = false;
    // Once the field holds it.
    requestAnimationFrame(sendNow);
  });

  const { state, supported, stream, toggle: startOrStop, stop, cancel } = useVoiceDictation({
    onTranscript: write,
    onError: (title, description) => toast({ variant: "error", title, description }),
  });
  const recording = state === "recording";

  // The first note as the microphone opens, the second as it closes — not when the clip is thrown away.
  const cancelled = useRef(false);
  const heard = useRef(false);
  useEffect(() => {
    if (recording) {
      heard.current = true;
      cancelled.current = false;
      playChime("start");
      const tip = takeMicTip(language);
      if (tip) toast({ variant: "info", title: tip.title, description: tip.description });
    } else if (heard.current) {
      heard.current = false;
      if (!cancelled.current) playChime("stop");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a chime for the microphone, not for the language
  }, [recording]);
  // Nothing was heard, or it could not be written: the next clip is not sent by itself.
  useEffect(() => {
    if (state === "idle") sendAfter.current = false;
  }, [state]);

  const toggle = useStableCallback(() => {
    // The field gives way to the level meter: what it holds is the host's before that.
    const typed = field.current?.value();
    if (state === "idle" && typed !== undefined && typed !== value) onValueChange(typed);
    startOrStop();
  });
  const send = useCallback(() => {
    sendAfter.current = true;
    stop();
  }, [stop]);

  const onKey = useStableCallback((event: KeyboardEvent) => {
    if (event.key === "Escape" && recording) {
      event.preventDefault();
      sendAfter.current = false;
      cancelled.current = true;
      cancel();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "m") {
      event.preventDefault();
      if (shortcut) toggle();
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  const takeSpokenLanguage = useCallback((message: string) => {
    const spokenIn = spokenLanguageFor(message, clips.current);
    clips.current = [];
    return spokenIn;
  }, []);

  return { recording, transcribing: state === "transcribing", supported, stream, toggle, send, takeSpokenLanguage };
}
