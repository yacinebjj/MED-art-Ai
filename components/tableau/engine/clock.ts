/**
 * Mode Tableau engine — shared helpers, the seeded wobble RNG and the
 * pausable clocks (prototype lines 207–256). The lesson and the mic Q&A run
 * on separate clocks so a question can pause the lesson mid-stroke.
 */

export const SVG_NS = "http://www.w3.org/2000/svg";

type AttrValue = string | number;

export function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs?: Record<string, AttrValue> | null, parent?: Element | null): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) for (const key in attrs) node.setAttribute(key, String(attrs[key]));
  if (parent) parent.appendChild(node);
  return node;
}

export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const f1 = (n: number): string => n.toFixed(1);

export type Ease = (t: number) => number;
export const ease = {
  io: (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  out: (t: number) => 1 - Math.pow(1 - t, 3),
  lin: (t: number) => t,
};

/** Seeded RNG: the same hand-drawn wobble every time a board is rebuilt. */
export interface Rng {
  rnd(): number;
  jit(amount: number): number;
  reset(): void;
}

export function createRng(): Rng {
  let seed = 1;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    rnd,
    jit: (amount: number) => (rnd() - 0.5) * 2 * amount,
    reset: () => {
      seed = 1;
    },
  };
}

/** Rejection value of every tween or wait whose context was aborted. */
export const ABORT = Symbol("tableau-abort");

export interface Clock {
  t: number;
  paused: boolean;
}

type TweenFn = (eased: number, raw: number) => void;

interface Job {
  ctx: Ctx;
  t0: number;
  dur: number;
  fn: TweenFn | null;
  ez: Ease;
  /** A job that waits for data rather than time (a beat still streaming). */
  check: (() => boolean) | null;
  res: () => void;
  rej: (reason: unknown) => void;
}

export class Jobs {
  private readonly set = new Set<Job>();

  add(job: Job): void {
    this.set.add(job);
  }

  abortCtx(ctx: Ctx): void {
    for (const job of Array.from(this.set)) {
      if (job.ctx !== ctx) continue;
      this.set.delete(job);
      job.rej(ABORT);
    }
  }

  run(): void {
    for (const job of Array.from(this.set)) {
      if (job.ctx.aborted) {
        this.set.delete(job);
        job.rej(ABORT);
        continue;
      }
      if (job.check) {
        if (job.check()) {
          this.set.delete(job);
          job.res();
        }
        continue;
      }
      const p = job.ctx.ff ? 1 : clamp((job.ctx.clock.t - job.t0) / job.dur, 0, 1);
      if (job.fn) job.fn(job.ez(p), p);
      if (p >= 1) {
        this.set.delete(job);
        job.res();
      }
    }
  }

  clear(): void {
    for (const job of Array.from(this.set)) job.rej(ABORT);
    this.set.clear();
  }
}

/** One playback run: aborting it rejects its pending tweens; `ff` finishes them instantly. */
export class Ctx {
  aborted = false;

  constructor(
    readonly clock: Clock,
    readonly jobs: Jobs,
    public ff = false
  ) {}

  abort(): void {
    this.aborted = true;
    this.jobs.abortCtx(this);
  }
}

export function tween(ctx: Ctx, dur: number, fn: TweenFn | null, ez: Ease = ease.io): Promise<void> {
  if (ctx.aborted) return Promise.reject(ABORT);
  if (ctx.ff || dur <= 0) {
    if (fn) fn(1, 1);
    return Promise.resolve();
  }
  return new Promise<void>((res, rej) => ctx.jobs.add({ ctx, t0: ctx.clock.t, dur, fn, ez, check: null, res, rej }));
}

export const wait = (ctx: Ctx, seconds: number): Promise<void> => tween(ctx, seconds, null);

/** Resolves once `ready()` holds (checked every frame); rejects when the context is aborted. */
export function until(ctx: Ctx, ready: () => boolean): Promise<void> {
  if (ctx.aborted) return Promise.reject(ABORT);
  if (ready()) return Promise.resolve();
  return new Promise<void>((res, rej) => ctx.jobs.add({ ctx, t0: ctx.clock.t, dur: Infinity, fn: null, ez: ease.lin, check: ready, res, rej }));
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
