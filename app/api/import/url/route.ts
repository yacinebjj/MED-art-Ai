import { NextRequest, NextResponse } from "next/server";
import { assertPublicUrl, ImportError, publicWeb } from "@/lib/public-page";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 3;
const MIN_TEXT_CHARS = 200;
const MAX_TEXT_CHARS = 400_000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", eacute: "é", egrave: "è", ecirc: "ê", agrave: "à", ccedil: "ç", ocirc: "ô", ucirc: "û", icirc: "î", rsquo: "’", lsquo: "‘", hellip: "…", laquo: "«", raquo: "»", ndash: "–", mdash: "—" };

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const code = entity[1].toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/** Readable text of an HTML page: main/article first, chrome (nav, header, footer, scripts) dropped. */
function htmlToText(html: string): { title: string; text: string } {
  const title = decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
  let body = html.match(/<(article|main)[^>]*>([\s\S]*?)<\/\1>/i)?.[2] ?? html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? html;
  body = body
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|iframe|template)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)[^>]*>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ");
  const text = decodeEntities(body)
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v ]+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
  return { title, text };
}

async function readLimited(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new ImportError("Cette page est trop volumineuse (3 Mo maximum).", 413);
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks.map((c) => Buffer.from(c))));
}

/**
 * POST /api/import/url { url } — fetches ONE public web page and returns its
 * readable text ({ title, text }), which the import modal then feeds into
 * the exact same "texte direct" course creation as pasted text. Public hosts
 * only (lib/public-page.ts: checked on every redirect, and by the connection
 * itself), size- and time-limited. Never stores anything itself.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });

  const rl = rateLimit(`import-url:${user.id}`, RATE_LIMITS.mutation);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: "Trop de requêtes — réessaie dans quelques minutes." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } }
    );
  }

  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  if (!body || typeof body.url !== "string" || body.url.length > 2048) {
    return NextResponse.json({ success: false, error: "'url' est requis." }, { status: 400 });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const web = publicWeb();
  try {
    let current = await assertPublicUrl(body.url.trim());
    let response: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      response = await fetch(current, {
        redirect: "manual",
        cache: "no-store",
        signal: controller.signal,
        // Not in the standard type: undici's own option, as in lib/ai/openrouter.ts.
        dispatcher: web,
        headers: { "User-Agent": "MedArtAI-Importer/1.0 (+course import)", Accept: "text/html,text/plain;q=0.9,*/*;q=0.1" },
      } as RequestInit);
      if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
        void response.body?.cancel().catch(() => undefined);
        current = await assertPublicUrl(new URL(response.headers.get("location") as string, current).toString());
        response = null;
        continue;
      }
      break;
    }
    if (!response) throw new ImportError("Trop de redirections.", 400);
    if (!response.ok) throw new ImportError(`La page a répondu avec une erreur (${response.status}).`, 502);

    const contentType = response.headers.get("content-type") ?? "";
    if (!/text\/html|text\/plain|application\/xhtml/i.test(contentType)) {
      throw new ImportError("Ce lien n'est pas une page web lisible. Pour un PDF ou un document, utilise l'onglet Fichiers.", 415);
    }

    const raw = await readLimited(response);
    const { title, text } = /text\/plain/i.test(contentType) ? { title: "", text: raw.trim() } : htmlToText(raw);
    if (text.length < MIN_TEXT_CHARS) {
      throw new ImportError("Cette page ne contient pas assez de texte lisible (elle est peut-être protégée ou générée par JavaScript).", 422);
    }
    return NextResponse.json({ success: true, title: title || current.hostname, text: text.slice(0, MAX_TEXT_CHARS), sourceUrl: current.toString() });
  } catch (error) {
    // Refused before the request, or by its connection (fetch gives that reason as its `cause`).
    const refusal = error instanceof ImportError ? error : error instanceof Error && error.cause instanceof ImportError ? error.cause : null;
    if (refusal) return NextResponse.json({ success: false, error: refusal.message }, { status: refusal.status });
    if (error instanceof Error && error.name === "AbortError") return NextResponse.json({ success: false, error: "La page met trop de temps à répondre." }, { status: 504 });
    console.error("[import/url] Échec:", error);
    return NextResponse.json({ success: false, error: "Impossible de récupérer cette page." }, { status: 502 });
  } finally {
    clearTimeout(timer);
    void web.destroy().catch(() => undefined);
  }
}
