import { isSpokenLanguage, type SpokenLanguage } from "@/lib/voice/spoken-language";

/**
 * Browser side of the voice dictation, shared by both Copilot composers
 * (hooks/useVoiceDictation.ts and the MedArt Assistant page): how a clip is
 * recorded and how it becomes text. The clip only ever lives in memory — it
 * is posted once to /api/assistant/transcribe and never stored.
 */

/** A dictated question past this length stops by itself and is transcribed. */
export const DICTATION_MAX_SECONDS = 120;
/** Shorter than this, a clip is an accidental tap: dropped without a word, nothing is sent. */
export const DICTATION_MIN_MS = 700;

// The container each engine records best, in order: WebM/Opus (Chrome, Edge,
// Firefox, recent Safari), MP4/AAC (Safari, iOS), Ogg/Opus (older Firefox).
const RECORDER_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"] as const;
// Plenty for speech (Opus is transparent for a voice well below this) and quick to upload on a phone network.
const RECORDER_BITS_PER_SECOND = 48_000;

/** A MediaRecorder on the microphone stream, in the first container this browser records. */
export function createDictationRecorder(stream: MediaStream): MediaRecorder {
  const mimeType = typeof MediaRecorder.isTypeSupported === "function" ? RECORDER_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) : undefined;
  try {
    return new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: RECORDER_BITS_PER_SECOND });
  } catch {
    // An older engine refusing the options: its own default container.
    return new MediaRecorder(stream);
  }
}

export interface DictationResult {
  /** The words as spoken, verbatim — empty when nothing but silence or noise was heard. */
  text: string;
  /** The language they were spoken in (null from a server that does not say). */
  language: SpokenLanguage | null;
}

/** The clip's words and language, or throws with a message to show the student. */
export async function transcribeDictationClip(blob: Blob): Promise<DictationResult> {
  const type = blob.type;
  const extension = type.includes("ogg") ? "ogg" : type.includes("mp4") || type.includes("aac") ? "m4a" : type.includes("wav") ? "wav" : "webm";
  const formData = new FormData();
  formData.append("file", blob, `dictation.${extension}`);
  const res = await fetch("/api/assistant/transcribe", { method: "POST", body: formData });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) throw new Error(typeof data?.error === "string" ? data.error : "La transcription a échoué.");
  return {
    text: typeof data.text === "string" ? data.text.trim() : "",
    language: isSpokenLanguage(data.detected_lang) ? data.detected_lang : null,
  };
}
