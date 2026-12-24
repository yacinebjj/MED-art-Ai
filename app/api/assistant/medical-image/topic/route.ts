import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { MAX_TOPIC_CHARS } from "@/lib/medical-images";
import { MAX_TOPIC_IMAGES, MAX_TOPIC_ROUND, findTopicImages, type TopicLanguage } from "@/lib/medical-topic-images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// "main": the article, then its files' details beside Commons and Wellcome (6 s at most each); "pmc": Open-i (9 s at most).
export const maxDuration = 30;

/**
 * GET ?q=<a reply's subject>[&q=<another>…]&lang=fr|en|ar   (subjects best first, at most 4 — lib/reply-image-topic.ts)
 *     [&ctx=<the conversation's subject>]  beside a subject that does not say medicine by itself (« onde P »)
 *     [&round=1…]                          the next pictures of the same subject (« plus d'images »)
 *   200 { images }       the topic's verified pictures (lib/medical-topic-images.ts)
 *   404 { images: [] }   none fits
 * Costs nothing: public APIs, no AI. The answer depends only on the query
 * string, never on who asks — browsers and Vercel's edge may keep it; errors
 * are never kept.
 */
const NO_STORE = { "Cache-Control": "no-store" };
const FOUND_CACHE = { "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400" };
const NOT_FOUND_CACHE = { "Cache-Control": "public, max-age=3600, s-maxage=3600" };
// A source missing (Wikimedia pausing its anonymous traffic…): shown, then asked again soon for the whole answer.
const PARTIAL_CACHE = { "Cache-Control": "public, max-age=120, s-maxage=120" };
const LANGUAGES: ReadonlySet<string> = new Set<TopicLanguage>(["fr", "en", "ar"]);
const MAX_SUBJECTS = 4;

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ images: [], error: "Tu dois être connecté(e)." }, { status: 401, headers: NO_STORE });
  }

  const rl = rateLimit(`medical-image-topic:${user.id}`, RATE_LIMITS.medicalImage);
  if (!rl.allowed) {
    return NextResponse.json(
      { images: [], error: "Trop d'images demandées d'un coup — réessaie dans un instant." },
      { status: 429, headers: { ...NO_STORE, "Retry-After": String(retryAfterSeconds(rl)) } }
    );
  }

  const subjects = Array.from(new Set(request.nextUrl.searchParams.getAll("q").map((subject) => subject.replace(/\s+/g, " ").trim())));
  const lang = request.nextUrl.searchParams.get("lang") ?? "fr";
  const set = request.nextUrl.searchParams.get("set") === "pmc" ? "pmc" : "main";
  const context = (request.nextUrl.searchParams.get("ctx") ?? "").replace(/\s+/g, " ").trim();
  const round = Number(request.nextUrl.searchParams.get("round") ?? "0");
  const isSubject = (subject: string) => subject.length >= 3 && subject.length <= MAX_TOPIC_CHARS && /\p{L}/u.test(subject);
  if (
    subjects.length === 0 ||
    subjects.length > MAX_SUBJECTS ||
    !subjects.every(isSubject) ||
    (context !== "" && !isSubject(context)) ||
    !Number.isInteger(round) ||
    round < 0 ||
    round > MAX_TOPIC_ROUND ||
    !LANGUAGES.has(lang)
  ) {
    return NextResponse.json({ images: [], error: "Sujet invalide." }, { status: 400, headers: NO_STORE });
  }

  try {
    const { images, complete } = await findTopicImages(subjects, lang as TopicLanguage, { set, context: context || null, round });
    if (images.length > 0) return NextResponse.json({ images: images.slice(0, MAX_TOPIC_IMAGES), complete }, { status: 200, headers: complete ? FOUND_CACHE : PARTIAL_CACHE });
    if (complete) return NextResponse.json({ images: [] }, { status: 404, headers: NOT_FOUND_CACHE });
    return NextResponse.json({ images: [], error: "Les banques d'images sont momentanément injoignables." }, { status: 502, headers: NO_STORE });
  } catch (error) {
    console.error("[medical-image/topic] Recherche indisponible:", error instanceof Error ? error.message : error);
    return NextResponse.json({ images: [], error: "Les banques d'images sont momentanément injoignables." }, { status: 502, headers: NO_STORE });
  }
}
