/**
 * Mode Tableau — incremental extractor for the lesson JSON while it streams.
 *
 * A string- and escape-aware brace scanner over the model's `delta.content`:
 *  - skips anything before the root object (a leading <think>…</think>
 *    block, a code fence, prose);
 *  - tracks the root object's keys and parses `title`, `subtitle` and
 *    `outline` the moment their value closes;
 *  - yields each `{…}` inside `beats` the moment its closing brace arrives.
 * Keys may come in any order. No regex at all, so nothing here can trip the
 * browser-compat check either.
 */

export type LessonHeaderKey = "title" | "subtitle" | "outline";

export type ExtractedPiece =
  | { kind: "header"; key: LessonHeaderKey; value: unknown }
  | { kind: "beat"; value: unknown }
  | { kind: "bad-beat" };

const HEADER_KEYS = new Set<string>(["title", "subtitle", "outline"]);
const WHITESPACE = new Set([" ", "\n", "\r", "\t"]);

export class LessonStreamExtractor {
  private buf = "";
  private pos = 0;
  private started = false;
  private closed = false;
  private readonly stack: string[] = [];
  private inString = false;
  private escaped = false;
  private stringStart = -1;
  private stringIsKey = false;
  private expectKey = false;
  private awaitingValue = false;
  private key: string | null = null;
  private valueStart = -1;
  private beatStart = -1;

  /** True once the root object opened. */
  get sawRoot(): boolean {
    return this.started;
  }

  /** True once the root object closed (the JSON is complete). */
  get rootClosed(): boolean {
    return this.closed;
  }

  push(chunk: string): ExtractedPiece[] {
    const out: ExtractedPiece[] = [];
    if (!chunk || this.closed) return out;
    this.buf += chunk;
    while (this.pos < this.buf.length && !this.closed) {
      if (!this.started) {
        if (!this.skipPreamble()) break;
        continue;
      }
      this.step(out);
      this.pos += 1;
    }
    return out;
  }

  /** Advances through text before the root object. Returns false when it must wait for more text. */
  private skipPreamble(): boolean {
    const c = this.buf[this.pos];
    if (c === "<") {
      const head = this.buf.slice(this.pos, this.pos + 6).toLowerCase();
      if (head.length < 6 && "<think".startsWith(head)) return false;
      if (head === "<think") {
        const end = this.buf.toLowerCase().indexOf("</think", this.pos);
        if (end === -1) return false;
        const gt = this.buf.indexOf(">", end);
        if (gt === -1) return false;
        this.pos = gt + 1;
        return true;
      }
    }
    if (c === "{") {
      this.started = true;
      this.stack.push("{");
      this.expectKey = true;
    }
    this.pos += 1;
    return true;
  }

  private step(out: ExtractedPiece[]): void {
    const i = this.pos;
    const c = this.buf[i];
    if (this.inString) {
      if (this.escaped) this.escaped = false;
      else if (c === "\\") this.escaped = true;
      else if (c === '"') {
        this.inString = false;
        this.onStringEnd(i, out);
      }
      return;
    }
    const depth = this.stack.length;
    if (depth === 1 && this.awaitingValue && !WHITESPACE.has(c) && c !== ":") {
      this.valueStart = i;
      this.awaitingValue = false;
    }
    switch (c) {
      case '"':
        this.inString = true;
        this.stringStart = i;
        this.stringIsKey = depth === 1 && this.expectKey;
        return;
      case "{":
      case "[":
        this.stack.push(c);
        if (c === "{" && this.stack.length === 3 && this.stack[1] === "[" && this.key === "beats") this.beatStart = i;
        return;
      case "}":
      case "]": {
        this.stack.pop();
        const after = this.stack.length;
        if (after === 2 && c === "}" && this.beatStart >= 0) {
          const text = this.buf.slice(this.beatStart, i + 1);
          this.beatStart = -1;
          try {
            out.push({ kind: "beat", value: JSON.parse(text) });
          } catch {
            out.push({ kind: "bad-beat" });
          }
        } else if (after === 1 && this.valueStart >= 0) {
          this.emitValue(this.buf.slice(this.valueStart, i + 1), out);
          this.valueStart = -1;
        } else if (after === 0) {
          this.closed = true;
        }
        return;
      }
      case ":":
        if (depth === 1) this.awaitingValue = true;
        return;
      case ",":
        if (depth === 1) {
          this.expectKey = true;
          this.awaitingValue = false;
          this.key = null;
          this.valueStart = -1;
        }
        return;
      default:
        return;
    }
  }

  private onStringEnd(end: number, out: ExtractedPiece[]): void {
    if (this.stack.length !== 1) return;
    const raw = this.buf.slice(this.stringStart, end + 1);
    if (this.stringIsKey) {
      try {
        const parsed: unknown = JSON.parse(raw);
        this.key = typeof parsed === "string" ? parsed : null;
      } catch {
        this.key = null;
      }
      this.expectKey = false;
      return;
    }
    if (this.valueStart === this.stringStart) {
      this.emitValue(raw, out);
      this.valueStart = -1;
    }
  }

  private emitValue(raw: string, out: ExtractedPiece[]): void {
    const key = this.key;
    if (!key || !HEADER_KEYS.has(key)) return;
    try {
      out.push({ kind: "header", key: key as LessonHeaderKey, value: JSON.parse(raw) });
    } catch {
      // A malformed header value is repaired later from the fallbacks.
    }
  }
}
