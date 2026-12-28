import type { BackupLang } from "./pico";
import type { BackupReply, BackupRequest } from "./worker";

/**
 * The backup voice, asked for sentence by sentence: a worker makes each one
 * into a sound file (./worker.ts), which the page's one player plays
 * (./player.ts). Nothing is fetched before the first request; then the voice
 * (under 1 MB on the wire) stays in the browser for the next visits.
 */

/** One sentence, ready to be played. */
export interface BackupClip {
  url: string;
  seconds: number;
}

/** Sentences kept: the one being said, the next ones, and those a pause goes back to. */
const KEPT = 8;
/** A voice that is ready answers in well under a second: past this, its worker is stuck. */
const STUCK_MS = 12000;

function voiceUrl(lang: BackupLang): string {
  // Written out in full: the build finds the two files here, and gives them names that change with their content.
  return lang === "en" ? new URL("./en.wasm", import.meta.url).href : new URL("./fr.wasm", import.meta.url).href;
}

/** False where the browser has no WebAssembly (iPhone's Lockdown Mode), no worker or no player. */
export function backupPossible(): boolean {
  return typeof WebAssembly === "object" && typeof Worker !== "undefined" && typeof Audio !== "undefined";
}

interface Waiting {
  lang: BackupLang;
  done(reply: { wav: ArrayBuffer | null; seconds: number }): void;
  failed(error: Error): void;
  timer: ReturnType<typeof setTimeout> | null;
}

export class BackupVoice {
  private worker: Worker | null = null;
  private last = 0;
  private readonly waiting = new Map<number, Waiting>();
  private readonly clips = new Map<string, Promise<BackupClip>>();
  private readonly open = new Set<BackupLang>();
  private readonly coming = new Map<BackupLang, Promise<boolean>>();

  /** It has already spoken (or is loaded): the next sentence takes no time. */
  ready(lang: BackupLang): boolean {
    return this.open.has(lang);
  }

  /** Fetches the voice ahead of need. False when it could not be had. */
  warm(lang: BackupLang): Promise<boolean> {
    if (this.open.has(lang)) return Promise.resolve(true);
    const known = this.coming.get(lang);
    if (known) return known;
    const coming = this.ask(lang).then(
      () => true,
      () => false
    );
    this.coming.set(lang, coming);
    void coming.then(() => this.coming.delete(lang));
    return coming;
  }

  /** `text` as a sound file. Rejects when the voice cannot be reached or has nothing to say. */
  clip(text: string, lang: BackupLang, speed: number): Promise<BackupClip> {
    const key = `${lang} ${speed.toFixed(2)} ${text}`;
    const known = this.clips.get(key);
    if (known) {
      // The latest asked for goes last: the oldest is the one forgotten.
      this.clips.delete(key);
      this.clips.set(key, known);
      return known;
    }
    const made = this.ask(lang, text, speed).then(({ wav, seconds }) => {
      if (!wav || seconds <= 0) throw new Error("backup voice: nothing to say");
      return { url: URL.createObjectURL(new Blob([wav], { type: "audio/wav" })), seconds };
    });
    this.clips.set(key, made);
    made.catch(() => {
      if (this.clips.get(key) === made) this.clips.delete(key);
    });
    for (const [old, clip] of Array.from(this.clips).slice(0, Math.max(0, this.clips.size - KEPT))) {
      this.clips.delete(old);
      this.revoke(clip);
    }
    return made;
  }

  destroy(): void {
    this.stop(new Error("backup voice: closed"));
    for (const clip of Array.from(this.clips.values())) this.revoke(clip);
    this.clips.clear();
  }

  private revoke(clip: Promise<BackupClip>): void {
    clip.then(({ url }) => URL.revokeObjectURL(url)).catch(() => undefined);
  }

  private ask(lang: BackupLang, text?: string, speed = 1): Promise<{ wav: ArrayBuffer | null; seconds: number }> {
    return new Promise((resolve, reject) => {
      const id = ++this.last;
      const wait: Waiting = { lang, done: resolve, failed: reject, timer: null };
      try {
        const worker = this.start();
        this.waiting.set(id, wait);
        if (this.open.has(lang)) this.watch(wait);
        const request: BackupRequest = { id, lang, url: voiceUrl(lang), text, speed };
        worker.postMessage(request);
      } catch (error) {
        this.waiting.delete(id);
        reject(error instanceof Error ? error : new Error("backup voice: no worker"));
      }
    });
  }

  private watch(wait: Waiting): void {
    wait.timer ??= setTimeout(() => this.stop(new Error("backup voice: stuck")), STUCK_MS);
  }

  private start(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL("./worker.ts", import.meta.url));
    worker.onmessage = (event: MessageEvent<BackupReply>) => {
      const reply = event.data;
      const wait = this.waiting.get(reply.id);
      if (!wait) return;
      this.waiting.delete(reply.id);
      if (wait.timer !== null) clearTimeout(wait.timer);
      if ("error" in reply) {
        this.open.delete(wait.lang);
        wait.failed(new Error(reply.error));
        return;
      }
      if (!this.open.has(wait.lang)) {
        this.open.add(wait.lang);
        // The voice is there: from now on, silence means trouble.
        for (const other of Array.from(this.waiting.values())) if (other.lang === wait.lang) this.watch(other);
      }
      wait.done(reply);
    };
    worker.onerror = () => this.stop(new Error("backup voice: worker lost"));
    this.worker = worker;
    return worker;
  }

  /** Ends the worker and whatever is asked of it; the next request starts another. */
  private stop(error: Error): void {
    this.worker?.terminate();
    this.worker = null;
    this.open.clear();
    const waiting = Array.from(this.waiting.values());
    this.waiting.clear();
    for (const wait of waiting) {
      if (wait.timer !== null) clearTimeout(wait.timer);
      wait.failed(error);
    }
  }
}
