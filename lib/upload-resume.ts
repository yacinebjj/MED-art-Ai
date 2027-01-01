/**
 * What is left of a sending that was cut short — the page closed, the phone
 * out of network for too long — so that the same file, chosen again, goes on
 * from there instead of starting over (lib/upload-client.ts).
 *
 * Kept in this browser for a day, for the account that is there, under the
 * content of the file (its name and date change when a phone hands it over
 * from WhatsApp or Drive): where its pieces wait on the server, or where it
 * already arrived when only its reading failed. No content of the file here.
 */
import { onAccountLeft, presentAccount } from "@/lib/account-memory";

export interface StartedUpload {
  /** Its pieces wait under this name (app/api/upload/relay). */
  uploadId?: string;
  /** It arrived whole, here; it only has to be read. */
  path?: string;
}

const STORAGE_KEY = "medart-started-uploads";
const KEPT_FOR_MS = 24 * 60 * 60 * 1000;
const MAX_KEPT = 12;

type Kept = StartedUpload & { at: number };

function readAll(): Record<string, Kept> {
  const account = presentAccount();
  if (!account) return {};
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as { account?: string; files?: Record<string, Kept> } | null;
    if (stored?.account !== account || !stored.files) return {};
    return Object.fromEntries(Object.entries(stored.files).filter(([, kept]) => Date.now() - kept.at < KEPT_FOR_MS));
  } catch {
    return {};
  }
}

function writeAll(files: Record<string, Kept>): void {
  const account = presentAccount();
  if (!account) return;
  try {
    const latest = Object.entries(files).sort(([, a], [, b]) => b.at - a.at).slice(0, MAX_KEPT);
    if (latest.length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify({ account, files: Object.fromEntries(latest) }));
  } catch {
    // Storage full or refused: the next try starts over, as without this file.
  }
}

/** Whether anything at all waits: without it, no need to look into the file first. */
export const hasStartedUploads = (): boolean => Object.keys(readAll()).length > 0;
export const startedUpload = (file: string): StartedUpload | null => readAll()[file] ?? null;
export const rememberUpload = (file: string, started: StartedUpload): void => writeAll({ ...readAll(), [file]: { ...started, at: Date.now() } });
export function forgetUpload(file: string): void {
  const { [file]: gone, ...others } = readAll();
  if (gone) writeAll(others);
}

onAccountLeft(() => {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing kept.
  }
});

interface Fingerprint {
  key: string;
  /** False where the browser can't read the content that way: the key is then the file's name, size and date. */
  content: boolean;
}

const known = new WeakMap<File, Promise<Fingerprint>>();

/** The file's content in 64 characters, read once per chosen file. */
export function fileFingerprint(file: File): Promise<Fingerprint> {
  const asked = known.get(file) ?? readFingerprint(file);
  known.set(file, asked);
  return asked;
}

async function readFingerprint(file: File): Promise<Fingerprint> {
  try {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
    return { key: Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(""), content: true };
  } catch {
    return { key: `${file.name}|${file.size}|${file.lastModified}`, content: false };
  }
}
