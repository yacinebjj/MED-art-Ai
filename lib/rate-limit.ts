/**
 * Limits counted in the memory of ONE copy of the server. Several copies run
 * at once on Vercel, each with its own count, and a release starts them all
 * from zero: enough against a page that loops, not a promise kept to the
 * number. What costs money or protects a code or a payment goes through
 * lib/rate-limit-shared.ts, counted once for the whole site.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

// Cheap, amortized cleanup instead of a per-request sweep or a setInterval
// (which would keep a serverless instance alive) — piggybacks on whatever
// request happens to run after the interval has elapsed.
let lastSweepAt = 0;
const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

function sweepExpired(now: number) {
  if (now - lastSweepAt < SWEEP_INTERVAL_MS) return;
  lastSweepAt = now;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

export interface RateLimitConfig {
  /** Max requests allowed within the window. */
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Epoch ms when the window resets — use to compute a Retry-After header. */
  resetAt: number;
}

/** Fixed-window counter keyed by whatever string the caller provides (typically `${routeName}:${userId}`). */
export function rateLimit(key: string, { limit, windowMs }: RateLimitConfig): RateLimitResult {
  const now = Date.now();
  sweepExpired(now);

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, resetAt: now + windowMs };
  }

  if (existing.count >= limit) {
    return { allowed: false, remaining: 0, resetAt: existing.resetAt };
  }

  existing.count += 1;
  return { allowed: true, remaining: limit - existing.count, resetAt: existing.resetAt };
}

/** Named presets so every route shares the same tuned numbers instead of picking its own. Adjust here, not per-route. */
export const RATE_LIMITS = {
  /** Routes that trigger a real, billed AI call (OpenRouter/Ideogram/embeddings): chat, section generation, course/mind-map creation. */
  ai: { limit: 20, windowMs: 5 * 60 * 1000 },
  /** Plain-write mutations with no AI cost: create module, rename/delete a course. */
  mutation: { limit: 30, windowMs: 5 * 60 * 1000 },
  /** A note saved by itself while it is being written (app/api/notes/[id]): many small writes, no AI, no cost. */
  noteSave: { limit: 120, windowMs: 5 * 60 * 1000 },
  /** The link of one of the student's own files (app/api/files): one per file opened, no cost. */
  fileLink: { limit: 120, windowMs: 5 * 60 * 1000 },
  /** Group chat message sends — a real conversation legitimately fires far more often than an ordinary mutation, so this gets its own, looser bucket instead of starving normal chatting under `mutation`'s cap. */
  chatMessage: { limit: 120, windowMs: 5 * 60 * 1000 },
  /** app/api/dashboard-assistant/route.ts's free-tier (":free" models) assistant — per-student, so one student can't alone consume a disproportionate share of the shared daily ceiling in lib/platform-spend-guard.ts's reserveDashboardAssistantCapacity. */
  freeAssistant: { limit: 15, windowMs: 60 * 1000 },
  /** app/api/lecture-notes/transcribe-chunk/route.ts (and its upload-url signer, counted separately) — one real billed OpenRouter call PER CHUNK of a single lecture upload (30 chunks for a 2h recording at 4 min/chunk, plus a few automatic retries), genuinely more calls per legitimate use than RATE_LIMITS.ai's single-call-per-feature-use routes. Not individually quota-gated via reserveGeneration (see that route's own comment) — this rate limit is this endpoint's only real cost guardrail. */
  lectureChunk: { limit: 70, windowMs: 10 * 60 * 1000 },
  /** app/api/assistant/transcribe/route.ts — one short Whisper call per voice-dictated question in the MedArt Assistant composer (replaces the old browser SpeechRecognition dictation). A student can plausibly redo a short clip a few times in a row (mis-heard, changed their mind), so this is looser than `ai`'s general cap but still bounded — same guardrail role as `lectureChunk`, just for single-shot clips instead of a chunked lecture upload. */
  assistantDictation: { limit: 30, windowMs: 5 * 60 * 1000 },
  /** app/api/assistant/medical-image/route.ts — no AI, no cost: one Wikimedia Commons lookup per image of a Copilot reply. Opening a long conversation checks all its images at once, hence the room; the bound keeps one account from hammering Wikimedia through us. */
  medicalImage: { limit: 120, windowMs: 60 * 1000 },
  /** app/api/assistant/medical-image/view/route.ts — each picture of a Copilot reply, served from MedArt's own address (no AI, no cost; the CDN answers repeats). Reopening a long conversation loads all its pictures at once and a failed one tries an alternative, hence the room; the bound keeps one account from pulling repository pictures through us at will. */
  medicalImageView: { limit: 240, windowMs: 60 * 1000 },
  /** app/api/upload/relay/route.ts — the fallback carrier of an upload whose direct Storage PUT failed (no AI, no cost; up to 4 requests per file: 3 parts + assembly). Room for a batch of 10 files; the bound keeps one account from pushing bytes through us at will. */
  uploadRelay: { limit: 45, windowMs: 10 * 60 * 1000 },
  /** The same route, one small piece (1 MB at most): about as many bytes as above, in more requests. */
  uploadPiece: { limit: 160, windowMs: 10 * 60 * 1000 },
} satisfies Record<string, RateLimitConfig>;

/** Seconds until the window resets, for a Retry-After header. */
export function retryAfterSeconds(result: RateLimitResult): number {
  return Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000));
}
