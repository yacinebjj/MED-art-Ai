import { BACKUP_RATE, Pico, type BackupLang } from "./pico";
import { wavFile } from "./wav";

/** The backup voice speaks here, off the page's own thread: the board never slows down while a sentence is made. */

export interface BackupRequest {
  id: number;
  lang: BackupLang;
  /** Where its voice is (fetched once, then kept by the browser). */
  url: string;
  /** Absent: the voice is only made ready. */
  text?: string;
  speed: number;
}
export type BackupReply = { id: number; wav: ArrayBuffer | null; seconds: number } | { id: number; error: string };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<BackupRequest>) => void) | null;
  postMessage(message: BackupReply, transfer?: Transferable[]): void;
};

/** A slow connection is waited for; one that brings nothing for this long is lost. */
const STALL_MS = 20000;

async function download(url: string): Promise<Uint8Array<ArrayBuffer>> {
  const lost = new AbortController();
  let timer = setTimeout(() => lost.abort(), STALL_MS);
  try {
    const response = await fetch(url, { signal: lost.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = response.body?.getReader();
    if (!body) return new Uint8Array(await response.arrayBuffer());
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await body.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
      clearTimeout(timer);
      timer = setTimeout(() => lost.abort(), STALL_MS);
    }
    const file = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
      file.set(chunk, at);
      at += chunk.length;
    }
    return file;
  } finally {
    clearTimeout(timer);
  }
}

const voices: Partial<Record<BackupLang, Promise<Pico>>> = {};

function open(lang: BackupLang, url: string): Promise<Pico> {
  const known = voices[lang];
  if (known) return known;
  const opening = download(url).then((file) => Pico.open(file, lang));
  voices[lang] = opening;
  return opening;
}

scope.onmessage = async ({ data }) => {
  const { id, lang, url, text, speed } = data;
  try {
    const voice = await open(lang, url);
    if (text === undefined) return scope.postMessage({ id, wav: null, seconds: 0 });
    const samples = voice.say(text, speed);
    const wav = wavFile(samples, BACKUP_RATE);
    scope.postMessage({ id, wav, seconds: samples.length / BACKUP_RATE }, [wav]);
  } catch (error) {
    // Not reached (no connection), or lost on the way: opened again next time.
    delete voices[lang];
    scope.postMessage({ id, error: error instanceof Error ? error.message : "failed" });
  }
};
