/**
 * Client-side governor for multi-request AI runs (Explication parts, audio
 * chunks). It sits ON TOP of the existing, proven endpoints — it never
 * changes what a request does, only WHEN and WHETHER the next one is sent:
 *
 *  - a hard DEADLINE for the whole run: no attempt starts once too little
 *    time is left, and every request's own timeout is clamped to what
 *    remains — a run can no longer stretch to 20+ minutes through
 *    subdivision × retries × timeouts;
 *  - ADAPTIVE CONCURRENCY (AIMD): the first sign of upstream overload (429 /
 *    503) halves the number of requests in flight and pauses new ones
 *    (honouring Retry-After); every success adds one slot back — the run
 *    backs off instead of hammering a saturated provider with 8 parallel
 *    requests;
 *  - a CIRCUIT BREAKER: after `breakerThreshold` consecutive upstream
 *    failures across the whole run, it stops early (fail fast) instead of
 *    burning the rest of the budget on a provider that is down;
 *  - THE STUDENT'S OWN CONNECTION is not the provider: when it drops, every
 *    request in flight dies at once. connectionBack() asks the site one light
 *    question for all of them and, when nothing answers, holds the run until
 *    the connection returns. Such a cut counts as no failure of the service,
 *    and a run it ends for good says so ("network");
 *  - a page that is hidden (phone locked, another app) is not a silent
 *    provider either: the progress watchdog only counts while it is shown.
 *
 * Callers keep their own per-request retry/subdivision logic and simply ask
 * the governor before each attempt and report each outcome.
 */

import { siteAnswers } from "@/lib/site-answers";

export type UpstreamFailureKind = "overload" | "server" | "network";
export type GovernorStopReason = "deadline" | "overload" | "stalled" | "network";

export interface GovernorOptions {
  /** Total wall-clock budget for the whole run. */
  deadlineMs: number;
  /** Requests allowed in flight at once when everything is healthy. */
  maxConcurrency: number;
  /** Consecutive upstream failures (any part/chunk) that trip the breaker. */
  breakerThreshold: number;
  /** An attempt is not started with less than this much budget left. */
  minAttemptWindowMs: number;
  /**
   * Optional progress watchdog: stop only when NO request has succeeded for
   * this long. Lets a slow-but-advancing run go to completion (the deadline
   * then acts as an absolute backstop only) while still ending a genuinely
   * stuck one. A lost connection is given as long to come back.
   */
  stallMs?: number;
  /** Called when the connection is found to be gone (true) and when it is back (false), for the screen to say so. */
  onCut?: (cut: boolean) => void;
}

const OVERLOAD_BASE_PAUSE_MS = 12_000;
const OVERLOAD_MAX_PAUSE_MS = 60_000;
const POLL_MS = 250;
/** Between two looks at a connection that is gone; the browser's own "online" signal ends the wait early. */
const LOOK_AGAIN_MS = [2_000, 4_000, 8_000, 15_000];
/** Requests lost this close to each other were lost by the same cut: counted once. */
const SAME_CUT_MS = 5_000;

/** Waits, or less if the browser says the network is back. */
function pauseOrOnline(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const over = () => {
      clearTimeout(timer);
      if (typeof window !== "undefined") window.removeEventListener("online", over);
      resolve();
    };
    const timer = setTimeout(over, ms);
    if (typeof window !== "undefined") window.addEventListener("online", over);
  });
}

export class AiRunGovernor {
  private readonly startedAt = Date.now();
  private readonly options: GovernorOptions;
  private limit: number;
  private inFlight = 0;
  private pauseUntil = 0;
  private consecutiveFailures = 0;
  private overloadStreak = 0;
  private stopReason: GovernorStopReason | null = null;
  private lastProgressAt = Date.now();
  /** Requests lost one after the other although the site answers: a network that does not hold, not a service that fails. */
  private consecutiveCuts = 0;
  private lastCutAt = 0;
  /** Since when the connection is known to be gone. Nothing is sent meanwhile. */
  private cutSince: number | null = null;
  /** The cut being settled right now, shared by every request it killed. */
  private settling: Promise<boolean> | null = null;
  private pageHidden = false;
  private finished = false;

  constructor(options: GovernorOptions) {
    this.options = options;
    this.limit = options.maxConcurrency;
    if (typeof document !== "undefined") {
      this.pageHidden = document.visibilityState === "hidden";
      document.addEventListener("visibilitychange", this.onVisibility);
    }
  }

  /** To be called once the run is over, however it ended (cancelled too): whoever still waits for a slot is let go. */
  finish(): void {
    this.finished = true;
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.onVisibility);
  }

  private readonly onVisibility = (): void => {
    const hidden = document.visibilityState === "hidden";
    if (this.pageHidden && !hidden) this.restartWatchdog();
    this.pageHidden = hidden;
  };

  private restartWatchdog(): void {
    this.lastProgressAt = Date.now();
    if (this.cutSince !== null) this.cutSince = Date.now();
  }

  remainingMs(): number {
    return this.options.deadlineMs - (Date.now() - this.startedAt);
  }

  elapsedMs(): number {
    return Date.now() - this.startedAt;
  }

  /** Why the run must stop, or null while it may continue. */
  get stopped(): GovernorStopReason | null {
    const isCut = this.cutSince !== null;
    if (!this.stopReason && this.remainingMs() < this.options.minAttemptWindowMs) this.stopReason = isCut ? "network" : "deadline";
    const waitingSince = this.cutSince ?? this.lastProgressAt;
    if (!this.stopReason && !this.pageHidden && this.options.stallMs && Date.now() - waitingSince > this.options.stallMs) this.stopReason = isCut ? "network" : "stalled";
    return this.stopReason;
  }

  /** True while the student's connection is known to be gone. */
  get isCut(): boolean {
    return this.cutSince !== null;
  }

  /** True while any request is paused because of upstream pressure. */
  get isThrottled(): boolean {
    return Date.now() < this.pauseUntil || this.limit < this.options.maxConcurrency;
  }

  /**
   * Waits for a free slot (respecting the current adaptive limit, any overload
   * pause and a lost connection). Resolves `true` with the slot taken, or
   * `false` if the run must stop — the caller then gives up without sending
   * anything.
   */
  async acquire(): Promise<boolean> {
    for (;;) {
      if (this.finished || this.stopped) return false;
      if (this.cutSince === null && Date.now() >= this.pauseUntil && this.inFlight < this.limit) {
        this.inFlight++;
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  }

  release(): void {
    this.inFlight = Math.max(0, this.inFlight - 1);
  }

  /** Per-request timeout: the request's own ceiling, clamped to the budget left. */
  timeoutFor(requestCeilingMs: number): number {
    return Math.max(1_000, Math.min(requestCeilingMs, this.remainingMs()));
  }

  /**
   * To be called when a request was cut on the way, in place of
   * reportUpstreamFailure. Resolves `true` when the student's connection had
   * really gone, once it is back (or once the run has to stop: acquire() says
   * so); `false` when the site answers at once, so that the request was lost
   * for another reason.
   */
  connectionBack(): Promise<boolean> {
    this.settling ??= this.settleCut().finally(() => {
      this.settling = null;
    });
    return this.settling;
  }

  private async settleCut(): Promise<boolean> {
    if (await siteAnswers()) {
      if (Date.now() - this.lastCutAt > SAME_CUT_MS) {
        this.lastCutAt = Date.now();
        this.consecutiveCuts++;
      }
      if (this.consecutiveCuts >= this.options.breakerThreshold) this.stopReason ??= "network";
      return false;
    }
    this.cutSince = Date.now();
    this.options.onCut?.(true);
    for (let look = 0; !this.finished && !this.stopped; look++) {
      await pauseOrOnline(LOOK_AGAIN_MS[Math.min(look, LOOK_AGAIN_MS.length - 1)]);
      if (!(await siteAnswers())) continue;
      this.cutSince = null;
      this.lastProgressAt = Date.now();
      this.options.onCut?.(false);
      break;
    }
    return true;
  }

  reportSuccess(): void {
    this.lastProgressAt = Date.now();
    this.consecutiveFailures = 0;
    this.consecutiveCuts = 0;
    this.overloadStreak = 0;
    if (this.limit < this.options.maxConcurrency) this.limit++;
  }

  reportUpstreamFailure(kind: UpstreamFailureKind, retryAfterSeconds?: number | null): void {
    // Requests that were already in flight when an overload pause began fail
    // on the SAME saturation episode: they count once, not once each — four
    // parallel parts hitting one 429 burst must not trip the breaker at once.
    const sameEpisode = kind === "overload" && Date.now() < this.pauseUntil;
    if (!sameEpisode) this.consecutiveFailures++;
    if (kind === "overload" && !sameEpisode) {
      this.overloadStreak++;
      this.limit = Math.max(1, Math.floor(this.limit / 2));
      // An explicit Retry-After (provider, or this app's own rate limiter) is
      // honoured as given; otherwise exponential 12 s → 60 s.
      const pause = retryAfterSeconds && retryAfterSeconds > 0 ? retryAfterSeconds * 1000 : Math.min(OVERLOAD_MAX_PAUSE_MS, OVERLOAD_BASE_PAUSE_MS * 2 ** (this.overloadStreak - 1));
      this.pauseUntil = Date.now() + pause;
      // A pause that outlasts the budget can only end in a timeout: stop now instead.
      if (pause > this.remainingMs() - this.options.minAttemptWindowMs) this.stopReason = "deadline";
    }
    if (this.consecutiveFailures >= this.options.breakerThreshold) this.stopReason = "overload";
  }
}

/** Maps an HTTP-ish status to an upstream failure kind, or null when it is not the provider's fault. */
export function classifyUpstreamStatus(status: number): UpstreamFailureKind | null {
  if (status === 429 || status === 503 || status === 529) return "overload";
  if (status === 0) return "network";
  if (status >= 500 && status !== 504) return "server";
  return null;
}
