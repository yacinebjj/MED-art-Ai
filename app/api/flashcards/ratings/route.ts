import { NextRequest, NextResponse } from "next/server";
import type { FlashcardRating } from "@/components/study/FlipFlashcard";
import { plainFailure } from "@/lib/plain-failure";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { withRating, type CardMemory } from "@/lib/study/card-memory";
import { readCardMemory, writeCardMemory } from "@/lib/study/card-memory-store";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PER_REQUEST = 100;
/** As for an answer to a question (app/api/srs/attempt): dated by its age, this much at most. */
const OLDEST_RATING_MS = 30 * 24 * 60 * 60 * 1000;
const RATINGS: FlashcardRating[] = ["hard", "medium", "easy"];

interface Rated {
  cardId: string;
  courseId: number;
  rating: FlashcardRating;
  ageMs: number;
}

function isRated(value: unknown): value is Rated {
  if (!value || typeof value !== "object") return false;
  const { cardId, courseId, rating, ageMs } = value as Partial<Rated>;
  return typeof cardId === "string" && cardId.length > 0 && cardId.length <= 100 && Number.isInteger(courseId) && RATINGS.includes(rating!) && Number.isFinite(ageMs);
}

/**
 * POST /api/flashcards/ratings { account, ratings: [{ cardId, courseId, rating, ageMs }] }
 * — how the student rated their cards (lib/study/card-ratings.ts). It decides
 * which cards open their next session (app/api/flashcards/pool). No AI, no cost.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  if (!isSupabaseConfigured()) return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });
  const rl = rateLimit(`card-ratings:${user.id}`, RATE_LIMITS.mutation);
  if (!rl.allowed) {
    return NextResponse.json({ success: false, error: "Trop de requêtes. Réessaie dans quelques minutes." }, { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } });
  }

  let body: { account?: unknown; ratings?: unknown };
  try {
    body = ((await request.json()) ?? {}) as typeof body;
  } catch (error) {
    return NextResponse.json({ success: false, error: plainFailure("request", error) }, { status: 400 });
  }
  if (typeof body.account === "string" && body.account !== user.id) {
    return NextResponse.json({ success: false, error: "Ces cartes appartiennent à un autre compte." }, { status: 409 });
  }
  const ratings = (Array.isArray(body.ratings) ? body.ratings.slice(0, MAX_PER_REQUEST) : []).filter(isRated);
  if (ratings.length === 0) return NextResponse.json({ success: true, kept: 0 });

  // The student's own courses only; one deleted since has nothing left to remember.
  const asked = Array.from(new Set(ratings.map((rated) => rated.courseId)));
  const [courses, memories] = await Promise.all([
    getSupabaseAdmin().from("studio_courses").select("id").eq("user_id", user.id).in("id", asked),
    readCardMemory(user.id, asked),
  ]);
  if (courses.error || !memories) return NextResponse.json({ success: false, error: plainFailure("read", courses.error) }, { status: 500 });
  const own = new Set((courses.data as { id: number }[]).map((course) => course.id));

  const now = Date.now();
  const changed = new Map<number, CardMemory>();
  let kept = 0;
  // Oldest first: the last word on a card is the last one said.
  for (const { cardId, courseId, rating, ageMs } of ratings.sort((a, b) => b.ageMs - a.ageMs)) {
    if (!own.has(courseId)) continue;
    const at = now - Math.min(Math.max(ageMs, 0), OLDEST_RATING_MS);
    changed.set(courseId, withRating(changed.get(courseId) ?? memories.get(courseId) ?? {}, cardId, rating, at));
    kept += 1;
  }
  if (changed.size > 0 && !(await writeCardMemory(user.id, changed))) {
    return NextResponse.json({ success: false, error: plainFailure("save", "card-memory") }, { status: 500 });
  }
  return NextResponse.json({ success: true, kept });
}
