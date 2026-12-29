/**
 * The screen stays on while the lesson is said: a tablet that nobody touches
 * during an explanation locks itself after a minute or two, and the voice
 * stops with it. Let go on pause; the browser lets go by itself when the page
 * is hidden. Where it is refused (battery saver) or unknown, nothing changes.
 */
export class Awake {
  private lock: WakeLockSentinel | null = null;
  private wanted = false;

  set(on: boolean): void {
    if (this.wanted === on) return;
    this.wanted = on;
    if (on) void this.ask();
    else {
      this.lock?.release().catch(() => undefined);
      this.lock = null;
    }
  }

  private async ask(): Promise<void> {
    try {
      const lock = await (navigator as Navigator & { wakeLock?: WakeLock }).wakeLock?.request("screen");
      if (!lock) return;
      if (this.wanted && !this.lock) this.lock = lock;
      else await lock.release();
    } catch {
      // Battery saver, or a page already hidden: the lesson is paused and taken up again as before.
    }
  }
}
