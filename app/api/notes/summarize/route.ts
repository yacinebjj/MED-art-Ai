import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { callOpenRouter, CHEAP_MODEL, OpenRouterError } from "@/lib/ai/openrouter";
import { quotaBlockedResponse } from "@/lib/quota-response";
import { refundGeneration, reserveGeneration } from "@/lib/subscription";
import { plainFailure, studentErrorMessage } from "@/lib/plain-failure";

export const runtime = "nodejs";
// Raised with the 2026-10 timeout pass: the model call may now run up to the value below, so maxDuration leaves headroom for one fast transient retry.
export const maxDuration = 120;

const SUMMARIZE_SYSTEM_PROMPT = `Tu es un assistant médical expert pour les étudiants en médecine.
On te donne une note brute écrite par un étudiant. Génère un résumé "TL;DR" très court de cette note.

Consignes STRICTES :
1. Réponds UNIQUEMENT avec un JSON valide de la forme exacte {"summary": "..."} — aucun texte autour, aucun markdown.
2. Le résumé fait 3 à 5 lignes maximum, en texte brut (pas de HTML, pas de Markdown), phrases courtes.
3. Garde uniquement l'essentiel médical — ce qu'un étudiant doit retenir en un coup d'œil avant un examen.
4. Garde l'exactitude médicale stricte. Si la note ne contient rien de médical, résume-la telle quelle.`;

/**
 * On-demand, ephemeral TL;DR for the note currently open in the editor —
 * click-only (the "Résumé" sparkle button in the editor toolbar), never
 * persisted (no new column on user_notes, nothing cached server-side).
 * Mirrors app/api/notes/organize/route.ts's exact pattern (stateless: takes
 * `content` directly, no note lookup by id needed), quota included: one unit
 * of the monthly fair-use pool, given back when no summary is delivered.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Tu dois être connecté(e)." }, { status: 401 });
  }

  const rl = await sharedRateLimit(`notes-summarize:${user.id}`, RATE_LIMITS.ai);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Trop de requêtes — réessaie dans quelques minutes." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch (error) {
    return NextResponse.json({ error: plainFailure("request", error) }, { status: 400 });
  }

  const { content } = (body ?? {}) as { content?: unknown };
  if (typeof content !== "string" || !content.trim()) {
    return NextResponse.json({ error: "Le contenu est vide." }, { status: 400 });
  }

  const quotaGate = await reserveGeneration(user);
  if (!quotaGate.allowed) return quotaBlockedResponse(quotaGate);

  try {
    const raw = await callOpenRouter(
      [
        { role: "system", content: SUMMARIZE_SYSTEM_PROMPT },
        { role: "user", content: content.slice(0, 12_000) },
      ],
      { maxTokens: 400, model: CHEAP_MODEL, timeoutMs: 75_000 }
    );

    const cleaned = raw.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```\s*$/i, "");
    const parsed = JSON.parse(cleaned) as { summary?: unknown };
    if (typeof parsed.summary !== "string" || !parsed.summary.trim()) {
      throw new Error("Réponse IA invalide.");
    }

    return NextResponse.json({ summary: parsed.summary.trim() });
  } catch (error) {
    await refundGeneration(user.id);
    const status = error instanceof OpenRouterError ? error.status : 500;
    console.error("[notes:summarize] Échec du résumé IA:", error);
    return NextResponse.json({ error: studentErrorMessage(error) }, { status });
  }
}
