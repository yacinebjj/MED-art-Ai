/**
 * Copilot attachments: the one file a student can join to a message in
 * either Copilot (the Dashboard assistant and the Workspace course chat),
 * that is an image, a PDF, or an audio file / voice note.
 *
 * Isomorphic (no server API; only prepareCopilotAudio reads a file, in the
 * browser): the composers use it to accept and label a file, the two routes
 * to check what arrives before a model sees it (lib/ai/copilot-gemini.ts
 * sends it to Gemini as an inlineData part).
 */

export type CopilotAttachmentKind = "image" | "pdf" | "audio";

/**
 * Largest audio file joined to a message. The bytes travel base64 inside the
 * JSON body (+33 %), which has to stay under the platform's ~4.5 MB request
 * ceiling; 2.5 MB is several minutes of a voice note (Opus or AAC).
 */
export const COPILOT_AUDIO_MAX_BYTES = Math.round(2.5 * 1024 * 1024);

/**
 * An image as the composers send it (downsized to a ~1568 px JPEG first), and
 * its ceiling inside the JSON body (the platform refuses a body over ~4.5 MB).
 */
export const COPILOT_IMAGE_DATA_URL = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+=*$/i;
export const COPILOT_IMAGE_MAX_CHARS = 3_000_000;

/** The extracted text of a joined document, as far as it is sent along (Gemini reads the PDF itself when it can). */
export const COPILOT_DOCUMENT_MAX_CHARS = 12_000;

/** What the audio picker offers. Extensions too: some phones report no type for an .m4a or an .opus note. */
export const COPILOT_AUDIO_ACCEPT = "audio/*,.m4a,.mp3,.ogg,.oga,.opus,.wav,.webm,.aac,.flac,.aiff";

/** What the file picker offers when it takes any attachment. */
export const COPILOT_ATTACHMENT_ACCEPT = `image/*,application/pdf,.pdf,${COPILOT_AUDIO_ACCEPT}`;

/** The file sent along with one Copilot message, as both routes read it from the request body (one file at most). */
export interface CopilotMessageAttachment {
  image?: { dataUrl: string; fileName?: string };
  audio?: { dataUrl: string; fileName: string };
  document?: { fileName: string; text: string; path?: string };
}

/** What a message joined to a file asks when the student typed nothing. */
export const COPILOT_ATTACHMENT_PROMPT: Record<CopilotAttachmentKind, string> = {
  image: "Analyse cette image.",
  pdf: "Explique-moi ce document.",
  audio: "Écoute cet audio et réponds-moi.",
};

/** Audio MIME types (as browsers report them) → the type sent to the model. */
const AUDIO_TYPES: Record<string, string> = {
  "audio/webm": "audio/webm",
  "audio/ogg": "audio/ogg",
  "audio/opus": "audio/ogg",
  "audio/mp4": "audio/mp4",
  "audio/m4a": "audio/mp4",
  "audio/x-m4a": "audio/mp4",
  "audio/aac": "audio/aac",
  "audio/x-aac": "audio/aac",
  "audio/mpeg": "audio/mpeg",
  "audio/mp3": "audio/mpeg",
  "audio/x-mp3": "audio/mpeg",
  "audio/wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/x-wav": "audio/wav",
  "audio/vnd.wave": "audio/wav",
  "audio/flac": "audio/flac",
  "audio/x-flac": "audio/flac",
  "audio/aiff": "audio/aiff",
  "audio/x-aiff": "audio/aiff",
};

/** File extensions → the same types, for a file whose browser type is empty or generic. */
const AUDIO_EXTENSIONS: Record<string, string> = {
  webm: "audio/webm",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  aac: "audio/aac",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  flac: "audio/flac",
  aif: "audio/aiff",
  aiff: "audio/aiff",
};

/** The model-ready audio type for a file, from its browser type, else its extension (null: not an audio file we read). */
export function copilotAudioType(type: string, fileName: string): string | null {
  const base = type.split(";")[0].trim().toLowerCase();
  if (AUDIO_TYPES[base]) return AUDIO_TYPES[base];
  if (base && base !== "application/octet-stream" && !base.startsWith("audio/") && base !== "video/webm" && base !== "video/mp4") return null;
  const extension = fileName.toLowerCase().split(".").pop() ?? "";
  return AUDIO_EXTENSIONS[extension] ?? null;
}

/** What kind of attachment a chosen file is, or null when the Copilot cannot read it. */
export function copilotAttachmentKind(file: { type: string; name: string }): CopilotAttachmentKind | null {
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  if (type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (type.startsWith("image/")) return "image";
  if (copilotAudioType(file.type, file.name)) return "audio";
  return null;
}

/**
 * A chosen audio file → the data URL a composer sends (its type normalized,
 * without codecs), or an Error worded for the student. Browser only (FileReader).
 */
export function prepareCopilotAudio(file: File): Promise<{ dataUrl: string; fileName: string }> {
  const mimeType = copilotAudioType(file.type, file.name);
  if (!mimeType) return Promise.reject(new Error("Ce format audio n'est pas pris en charge (MP3, M4A, OGG/OPUS, WAV, WEBM, AAC ou FLAC)."));
  if (file.size === 0) return Promise.reject(new Error("Cet audio est vide."));
  if (file.size > COPILOT_AUDIO_MAX_BYTES) return Promise.reject(new Error("Cet audio dépasse 2,5 Mo : envoie un extrait plus court (quelques minutes)."));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Cet audio n'a pas pu être lu."));
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const start = result.indexOf(";base64,");
      if (start < 0 || start + 8 >= result.length) {
        reject(new Error("Cet audio n'a pas pu être lu."));
        return;
      }
      resolve({ dataUrl: `data:${mimeType};base64,${result.slice(start + 8)}`, fileName: file.name || "audio" });
    };
    reader.readAsDataURL(file);
  });
}

const AUDIO_DATA_URL = /^data:(audio\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i;

/** Base64 length of COPILOT_AUDIO_MAX_BYTES, plus the padding of the last group. */
const MAX_AUDIO_BASE64_CHARS = Math.ceil(COPILOT_AUDIO_MAX_BYTES / 3) * 4;

/** A data URL sent by a composer → the audio type and base64 bytes, or null (unknown type, malformed, or too large). */
export function parseCopilotAudio(dataUrl: unknown): { mimeType: string; data: string } | null {
  if (typeof dataUrl !== "string" || dataUrl.length > MAX_AUDIO_BASE64_CHARS + 64) return null;
  const match = AUDIO_DATA_URL.exec(dataUrl);
  if (!match) return null;
  const mimeType = AUDIO_TYPES[match[1].toLowerCase()];
  if (!mimeType || match[2].length > MAX_AUDIO_BASE64_CHARS) return null;
  return { mimeType, data: match[2] };
}

/** The `format` of an OpenRouter `input_audio` part for that type (the fallback models). */
export function openRouterAudioFormat(mimeType: string): string {
  switch (mimeType) {
    case "audio/mpeg":
      return "mp3";
    case "audio/mp4":
      return "m4a";
    default:
      return mimeType.replace(/^audio\//, "");
  }
}

/**
 * Whether `path` names a PDF this student uploaded themself (lib/upload-client.ts
 * stores every file under `<userId>/`): the route reads that file from storage
 * with admin rights, so a path from the request body is never trusted further.
 */
export function isOwnPdfPath(path: unknown, userId: string): path is string {
  if (typeof path !== "string" || !userId || path.length > 512) return false;
  if (!path.startsWith(`${userId}/`) || path.includes("..") || path.includes("//")) return false;
  for (let i = 0; i < path.length; i += 1) {
    if (path.charCodeAt(i) < 32) return false;
  }
  return path.toLowerCase().endsWith(".pdf");
}

/** The line shown (and kept in the history) for an attachment: "🎧 note.m4a", "📎 cours.pdf". */
export function copilotAttachmentLabel(kind: CopilotAttachmentKind, fileName: string): string {
  const name = fileName.trim().slice(0, 120) || (kind === "audio" ? "audio" : kind === "pdf" ? "document.pdf" : "image");
  return `${kind === "audio" ? "🎧" : "📎"} ${name}`;
}
