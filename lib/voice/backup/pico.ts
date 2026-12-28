/**
 * The backup voice's engine: SVOX Pico, a small speech synthesiser once built
 * into Android (Apache License 2.0: public/licenses/svox-pico.txt), compiled to
 * WebAssembly with one voice inside (scripts/backup-voice). It runs on the
 * student's own device: nothing is sent, nothing is paid for, and it needs no
 * connection once it is there. French and English only.
 *
 * Clear, but plainly a synthesiser: it reads when the device's own voice
 * cannot be heard (components/tableau/engine/voice.ts).
 */

export type BackupLang = "fr" | "en";

/** Samples a second. */
export const BACKUP_RATE = 16000;
/** Characters read in a second at speed 1: a teacher's pace, as the device's voices are asked for. */
export const BACKUP_PACE: Record<BackupLang, number> = { fr: 15, en: 14.5 };

interface PicoExports {
  memory: WebAssembly.Memory;
  voice_open(): number;
  voice_room(bytes: number): number;
  voice_free(at: number): void;
  voice_put(at: number, bytes: number): number;
  voice_get(at: number, most: number): number;
  voice_reset(): number;
}

/** The C library's file functions: nothing in the engine writes. */
const NO_FILES = { fd_close: () => 8, fd_seek: () => 8, fd_write: () => 8 };
/** Bytes of sound taken at a time. */
const PIECE = 4096;
/** The engine's own « speed level » for a teacher's pace (at 100, its French voice hurries). */
const TEACHER: Record<BackupLang, number> = { fr: 87, en: 97 };
/** As loud as the other voices of a phone: the engine speaks low. */
const GAIN = 1.7;
/** Under this, a sample is silence. */
const QUIET = 220;

const DIGITS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf"];

/** The text as this engine reads it best: no ligature, plain quotes and dashes, and nothing it could take for one of its commands. */
export function spelled(text: string, lang: BackupLang): string {
  const plain = text
    .normalize("NFC")
    .replace(/œ/g, "oe")
    .replace(/Œ/g, "Oe")
    .replace(/æ/g, "é")
    .replace(/[’‘ʼ]/g, "'")
    .replace(/[<>&«»“”„"]/g, " ")
    .replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080))
    .replace(/²/g, "2")
    .replace(/³/g, "3")
    .replace(/…/g, ".")
    .replace(/\s[–—-]\s|[–—·•]/g, ", ")
    .replace(/\bpH\b/g, "P H")
    .replace(/\s+/g, " ")
    .trim();
  // « ST elevation »: it would read « street ».
  if (lang === "en") return plain.replace(/\bST\b/g, "S T");
  // « Le CO2 s'accumule »: it would read « 2 secondes ».
  return plain.replace(/(\d+)(?= [a-zà-ÿ]')/g, (n) => (n.length === 1 ? ` ${DIGITS[Number(n)]}` : `${n},`));
}

/** The speech alone, without the silence the engine leaves around it. */
function speech(pieces: readonly Int16Array[]): Int16Array {
  const all = new Int16Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.length;
  }
  let first = 0;
  while (first < all.length && Math.abs(all[first]) < QUIET) first++;
  if (first === all.length) return new Int16Array(0);
  let last = all.length - 1;
  while (last > first && Math.abs(all[last]) < QUIET) last--;
  first = Math.max(0, first - BACKUP_RATE * 0.02);
  last = Math.min(all.length, last + BACKUP_RATE * 0.06);
  const out = all.slice(first, last);
  // Its edges, softened over 4 ms: no click between two sentences.
  const edge = BACKUP_RATE * 0.004;
  for (let i = 0; i < out.length; i++) {
    const soft = Math.min(1, (i + 1) / edge, (out.length - i) / edge);
    out[i] = Math.max(-32000, Math.min(32000, out[i] * GAIN * soft));
  }
  return out;
}

export class Pico {
  private constructor(
    private readonly x: PicoExports,
    private readonly piece: number,
    private readonly lang: BackupLang
  ) {}

  static async open(wasm: BufferSource, lang: BackupLang): Promise<Pico> {
    const { instance } = await WebAssembly.instantiate(wasm, { wasi_snapshot_preview1: NO_FILES });
    const x = instance.exports as unknown as PicoExports;
    const code = x.voice_open();
    if (code !== 0) throw new Error(`backup voice: not opened (${code})`);
    return new Pico(x, x.voice_room(PIECE), lang);
  }

  /** `text` said at `speed` (1: a teacher's pace), as 16-bit mono sound. Empty when there is nothing to say. */
  say(text: string, speed = 1): Int16Array {
    const { x, piece, lang } = this;
    const level = Math.round(Math.max(50, Math.min(180, TEACHER[lang] * speed)));
    const bytes = new TextEncoder().encode(`<speed level="${level}">${spelled(text, lang)}</speed>\0`);
    const at = x.voice_room(bytes.length);
    new Uint8Array(x.memory.buffer, at, bytes.length).set(bytes);
    const pieces: Int16Array[] = [];
    try {
      for (let given = 0; given < bytes.length; ) {
        const taken = x.voice_put(at + given, bytes.length - given);
        if (taken <= 0) throw new Error("backup voice: text refused");
        given += taken;
        for (;;) {
          const got = x.voice_get(piece, PIECE);
          if (got < 0) throw new Error("backup voice: stopped");
          if (got === 0) break;
          pieces.push(new Int16Array(x.memory.buffer.slice(piece, piece + got)));
        }
      }
    } catch (error) {
      x.voice_reset();
      throw error;
    } finally {
      x.voice_free(at);
    }
    return speech(pieces);
  }
}
