import { presentAccount } from "@/lib/account-memory";
import { decodeInk, encodeInk, type Stroke } from "@/lib/slides/ink";
import { inkKey, inkedSlides } from "@/lib/slides/ink-storage";

/**
 * What a student drew over one deck, slide by slide, with its history. Kept
 * in this browser as they draw, under their account: never sent anywhere,
 * and never written once that account has left (lib/account-memory.ts erases
 * it then).
 */

interface Page {
  strokes: readonly Stroke[];
  /** What each gesture of this session replaced. */
  past: (readonly Stroke[])[];
  dirty: boolean;
}

const SAVE_DELAY_MS = 500;
const MAX_UNDO = 100;
const NOTHING: readonly Stroke[] = [];

export class InkBook {
  private readonly pages = new Map<number, Page>();
  private readonly listeners = new Set<() => void>();
  private marks: ReadonlySet<number>;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private refused = false;

  constructor(
    private readonly userId: string,
    private readonly deckId: string
  ) {
    this.marks = new Set(inkedSlides(userId, deckId));
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Slides that carry strokes. */
  readonly marked = (): ReadonlySet<number> => this.marks;

  /** The browser has no room left: what is drawn now will not be found again. */
  readonly full = (): boolean => this.refused;

  /** The same array until something changes on that slide. */
  strokes(slide: number): readonly Stroke[] {
    return this.page(slide).strokes;
  }

  /** One gesture: a stroke added, a passage of the eraser. */
  change(slide: number, strokes: readonly Stroke[]): void {
    const page = this.page(slide);
    if (strokes === page.strokes) return;
    page.past.push(page.strokes);
    if (page.past.length > MAX_UNDO) page.past.shift();
    this.show(slide, page, strokes);
  }

  clear(slide: number): void {
    if (this.page(slide).strokes.length > 0) this.change(slide, NOTHING);
  }

  canUndo(slide: number): boolean {
    const page = this.page(slide);
    return page.past.length > 0 || page.strokes.length > 0;
  }

  /** The last gesture; past those of this session, the last stroke still there. */
  undo(slide: number): void {
    const page = this.page(slide);
    if (page.past.length > 0) this.show(slide, page, page.past.pop() as readonly Stroke[]);
    else if (page.strokes.length > 0) this.show(slide, page, page.strokes.slice(0, -1));
  }

  /** Writes now what was not written yet. */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (presentAccount() !== this.userId) return;
    let refused = this.refused;
    this.pages.forEach((page, slide) => {
      if (!page.dirty) return;
      const key = inkKey(this.userId, this.deckId, slide);
      try {
        if (page.strokes.length === 0) localStorage.removeItem(key);
        else {
          const text = encodeInk(page.strokes);
          localStorage.setItem(key, text);
          // A full storage skips the write without a word (lib/storage-shim.ts): read back what was kept.
          refused = localStorage.getItem(key) !== text;
        }
        page.dirty = refused;
      } catch {
        refused = true;
      }
    });
    if (refused !== this.refused) {
      this.refused = refused;
      this.tell();
    }
  }

  private page(slide: number): Page {
    let page = this.pages.get(slide);
    if (!page) {
      let kept: Stroke[] = [];
      try {
        kept = decodeInk(localStorage.getItem(inkKey(this.userId, this.deckId, slide)));
      } catch {
        // Storage switched off: the pen works, for as long as the page is open.
      }
      page = { strokes: kept.length > 0 ? kept : NOTHING, past: [], dirty: false };
      this.pages.set(slide, page);
    }
    return page;
  }

  private show(slide: number, page: Page, strokes: readonly Stroke[]): void {
    page.strokes = strokes;
    page.dirty = true;
    if (this.marks.has(slide) !== strokes.length > 0) {
      const marks = new Set(this.marks);
      if (strokes.length > 0) marks.add(slide);
      else marks.delete(slide);
      this.marks = marks;
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
    this.tell();
  }

  private tell(): void {
    this.listeners.forEach((listener) => listener());
  }
}
