import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { errorMessage } from "@/lib/course-generation-shared";
import { transcribeDictation } from "@/lib/ai/dictation";
import { canUsePaidAudioFallback } from "@/lib/subscription";
import { plainFailure } from "@/lib/plain-failure";

export const runtime = "nodejs";
// A single short dictation clip (a spoken chat question, two minutes at
// most) transcribes fast — same generous headroom as every other
// single-AI-call route in this app (see e.g. lecture-notes/transcribe-chunk).
export const maxDuration = 60;

/**
 * Voice dictation of both Copilot composers (lib/voice/dictation.ts): one
 * MediaRecorder clip in, `{ text, detected_lang }` out — the words exactly as
 * spoken and their language (`dz` | `ar` | `fr` | `en`), which the composer
 * sends along with the message so the reply is locked to it. The engines and
 * their free-first order live in lib/ai/dictation.ts.
 *
 * Never persisted: a dictated question is a fully ephemeral clip, read into
 * memory for this request and dropped — nothing downstream needs the audio
 * once it is text.
 *
 * Max clip size is intentionally small (8 MB — generous for a spoken
 * question, well under OpenRouter's ~24 MB multipart-safe ceiling) since
 * this is a short dictation, not a lecture chunk.
 */
const MAX_CLIP_BYTES = 8 * 1024 * 1024;

export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  }

  const rl = await sharedRateLimit(`assistant-transcribe:${user.id}`, RATE_LIMITS.assistantDictation);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: "Trop de dictées vocales — réessaie dans quelques minutes." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch (error) {
    return NextResponse.json({ success: false, error: plainFailure("request", error) }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ success: false, error: "Aucun enregistrement audio reçu." }, { status: 400 });
  }

  if (file.size === 0) {
    return NextResponse.json({ success: false, error: "L'enregistrement est vide — réessaie en parlant un peu plus longtemps." }, { status: 400 });
  }

  if (file.size > MAX_CLIP_BYTES) {
    return NextResponse.json(
      { success: false, error: `Enregistrement trop long (${(file.size / (1024 * 1024)).toFixed(1)} Mo, max ${MAX_CLIP_BYTES / (1024 * 1024)} Mo).` },
      { status: 413 }
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const startedAt = Date.now();
  try {
    // The paid engines only for a plan that grants a paid audio fallback (counts nothing: the dictated question is counted when it is sent).
    const heard = await transcribeDictation(buffer, file.type || "audio/webm", () => canUsePaidAudioFallback(user));
    console.log(`[assistant/transcribe] ${heard.engine} · ${heard.language} · ${heard.text.length} car. · ${Date.now() - startedAt} ms`);
    return NextResponse.json({ success: true, text: heard.text, detected_lang: heard.language });
  } catch (error) {
    console.error("[assistant/transcribe] Échec transcription:", errorMessage(error));
    return NextResponse.json(
      { success: false, error: "La dictée vocale est momentanément indisponible — réessaie dans un instant, ou tape ta question." },
      { status: 503 }
    );
  }
}
