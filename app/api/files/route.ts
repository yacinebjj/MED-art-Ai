import { NextRequest, NextResponse } from "next/server";
import { fileLink, MissingFileError } from "@/lib/file-links";
import { plainFailure } from "@/lib/plain-failure";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { mayOpen, storedFile } from "@/lib/stored-file";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";

export const runtime = "nodejs";

const answer = (body: Record<string, unknown>, status = 200, headers: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
const missing = () => answer({ success: false, error: "Ce fichier est introuvable." }, 404);

/**
 * The link that opens one of the student's files: their original course file,
 * their audio lesson or synthesis sheet (lib/stored-file.ts).
 * `?file=` the address the database keeps; `&fresh=1` after a link that failed.
 */
export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return answer({ success: false, error: "Tu dois être connecté(e)." }, 401);

  const rl = rateLimit(`files:${user.id}`, RATE_LIMITS.fileLink);
  if (!rl.allowed) return answer({ success: false, error: "Trop de requêtes — réessaie dans quelques minutes." }, 429, { "Retry-After": String(retryAfterSeconds(rl)) });

  const file = storedFile(request.nextUrl.searchParams.get("file"));
  // Somebody else's file and a file that does not exist get the same answer.
  if (!file || !mayOpen(file, user.id)) return missing();
  if (!isSupabaseConfigured()) return answer({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, 500);

  try {
    return answer({ success: true, ...(await fileLink(file, request.nextUrl.searchParams.get("fresh") === "1")) });
  } catch (error) {
    return error instanceof MissingFileError ? missing() : answer({ success: false, error: plainFailure("read", error) }, 502);
  }
}
