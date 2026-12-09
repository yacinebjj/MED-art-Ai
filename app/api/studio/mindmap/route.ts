import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { OpenRouterError } from "@/lib/ai/openrouter";
import { callOpenRouterChain } from "@/lib/ai/call-resilient";
import { LAB_CHAIN_DEADLINE_MS, labAttempts } from "@/lib/ai/lab-generation";
import { labContentHash, labToolTypeFor, lookupLabCache, ownsLabResult, recordLabHistory, storeLabCache } from "@/lib/lab-course-cache";
import { buildLanguageDirective, parseContentLanguage, type ContentLanguage } from "@/lib/ai/language-directive";
import { errorMessage, parseJsonResponse, upstreamStatusForClient } from "@/lib/course-generation-shared";
import { refundGeneration, reserveGeneration } from "@/lib/subscription";

export const runtime = "nodejs";
// 300: the generation runs through a model fallback chain (lib/ai/lab-generation.ts)
// whose own deadline (250 s) leaves room for the DB reads and the cache write.
export const maxDuration = 300;

type MindMapNodeKind = "etiologie" | "physiopathologie" | "clinique" | "diagnostic" | "traitement" | "complication" | "autre";

interface MindMapNode {
  label: string;
  kind: MindMapNodeKind;
  detail?: string;
  children?: MindMapNode[];
}

/**
 * The course excerpt the map is built from (explication first, else the raw
 * text): ~8k tokens, enough for a whole course — the map must cover every
 * axis of it, not just its first pages.
 */
const MAX_SOURCE_CHARS_FOR_MINDMAP = 28_000;
/** Hard structural limits, enforced after validation by truncation (the prompt asks for less, this is the guarantee). */
const MAX_TOTAL_NODES = 70; // root included
const MAX_DEPTH = 3; // levels below the root
const MAX_BRANCHES = 8;
const MIN_BRANCHES = 2;
const MAX_LABEL_CHARS = 90;
/** The prompt asks for 150-400 characters; the margin keeps a slightly long explanation whole. */
const MAX_DETAIL_CHARS = 520;
const MAX_TITLE_CHARS = 120;
/**
 * Map format, stored IN the map: 2 = every node explained. Maps saved before
 * it (no `format`) stay valid everywhere; the client only offers to upgrade them.
 */
const MINDMAP_FORMAT = 2;
/** An answer explaining fewer nodes than this is the old skeletal style: rejected, and the next model is asked. */
const MIN_DETAIL_COVERAGE = 0.3;
/** A node counts as explained from this length on — a few words are not an explanation. */
const MIN_EXPLAINED_CHARS = 40;
/**
 * 9000: 40-60 explained nodes are ~5-7k tokens of JSON. Fits every model of
 * the lab chain, CHEAP_MODEL's 32K context included (prompt + 28k chars ≈ 10k).
 */
const MINDMAP_MAX_TOKENS = 9000;

/** Titles of the clinical axes, in the order of the map, per content language. */
const MINDMAP_AXES: Record<ContentLanguage, readonly string[]> = {
  fr: [
    "Définition & physiopathologie",
    "Étiologies & facteurs de risque",
    "Clinique & signes d'alarme",
    "Examens complémentaires & seuils",
    "Diagnostics différentiels",
    "Prise en charge & surveillance",
    "Complications & pronostic",
  ],
  en: [
    "Definition & pathophysiology",
    "Causes & risk factors",
    "Clinical features & red flags",
    "Investigations & thresholds",
    "Differential diagnoses",
    "Management & monitoring",
    "Complications & prognosis",
  ],
};

/**
 * The map must TEACH the course: every node is a short title plus a real
 * explanation (mechanism, threshold, practical conduct), so a student can
 * revise the whole course by reading the map alone.
 */
function buildMindMapSystemPrompt(language: ContentLanguage): string {
  const axes = MINDMAP_AXES[language];
  return `Tu es professeur de médecine dans une faculté d'Algérie et un pédagogue d'exception. À partir du cours fourni, construis une CARTE MENTALE APPROFONDIE : un arbre qui EXPLIQUE vraiment le cours, si complet et si clair qu'un étudiant peut réviser TOUT le cours en lisant uniquement la carte. Chaque nœud enseigne quelque chose : jamais un mot-clé isolé de deux mots.

Réponds UNIQUEMENT avec ce JSON — aucun texte autour, aucun markdown, aucun bloc de code :
{"title": "...", "root": {"label": "...", "detail": "...", "children": [{"label": "...", "kind": "...", "detail": "...", "children": [{"label": "...", "kind": "...", "detail": "..."}]}]}}

ARCHITECTURE — cours de pathologie ou de clinique : 6 ou 7 branches de premier niveau, dans cet ordre et avec ces titres :
1. "${axes[0]}" (kind "physiopathologie") : la définition précise, les données épidémiologiques utiles, puis le mécanisme PAS À PAS (cause → lésion → conséquence → signe), une étape par nœud.
2. "${axes[1]}" (kind "etiologie") : les causes classées (les plus fréquentes d'abord), les facteurs de risque et le terrain.
3. "${axes[2]}" (kind "clinique") : circonstances de découverte, signes fonctionnels et physiques, formes cliniques, et les SIGNES DE GRAVITÉ qui imposent d'agir vite.
4. "${axes[3]}" (kind "diagnostic") : chaque examen avec ce qu'il recherche, la valeur seuil ou le critère diagnostique, et comment l'interpréter.
5. "${axes[4]}" (kind "diagnostic") : chaque diagnostic différentiel avec l'argument qui permet de l'écarter.
6. "${axes[5]}" (kind "traitement") : objectifs, mesures d'urgence, traitement de première intention (molécule, posologie si le cours la donne), alternatives, contre-indications, surveillance (quoi, à quel rythme) et prévention.
7. "${axes[6]}" (kind "complication") — seulement si le cours en parle.
Cours fondamental (anatomie, physiologie, biochimie, histologie, pharmacologie générale…) : suis plutôt les grandes parties du cours (kind le plus proche, sinon "autre"), avec la même exigence d'explication.

PROFONDEUR : au maximum 3 niveaux sous la racine. Chaque branche porte 3 à 6 sous-nœuds ; un sous-nœud riche se détaille en 2 à 4 petits-enfants. Total : 40 à 60 nœuds, jamais plus de 70.

CHAQUE NŒUD :
- "label" : un titre court et informatif de 3 à 9 mots (80 caractères maximum) qui nomme l'idée précise — par exemple "Hypoxie → vasoconstriction pulmonaire" ou "Troponine > 99e percentile", jamais un mot vague comme "Biologie".
- "detail" : OBLIGATOIRE pour chaque nœud, racine comprise. 1 à 3 phrases complètes (150 à 400 caractères) qui EXPLIQUENT : le mécanisme (pourquoi, comment), la valeur seuil ou le critère chiffré, la conduite pratique ou le piège classique d'examen. Style direct d'un professeur, sans répéter le label.
- "root.label" : le sujet central (80 caractères maximum) ; "root.detail" : sa définition et son enjeu clinique (fréquence, gravité) en 1 à 2 phrases.
- "kind" : EXACTEMENT l'une de ces valeurs, sans accent : "etiologie", "physiopathologie", "clinique", "diagnostic", "traitement", "complication", "autre". Un nœud enfant reprend le "kind" de sa branche.
- Omets "children" pour une feuille.

EXACTITUDE :
- Tout vient du cours ou, à défaut, de la connaissance médicale standard, consensuelle et vérifiée. N'invente jamais un chiffre, une dose, un seuil, une molécule ou un signe.
- Si le cours ne donne pas de valeur chiffrée, explique sans chiffre plutôt que d'en inventer un.
- Mieux vaut un nœud de moins qu'un nœud faux.
- ${language === "en" ? "Every title, label and detail is written in English." : "Tout en français."}`;
}

interface StudioCourseRow {
  id: number;
  title: string;
  raw_text: string | null;
  explication: string | null;
}

interface RawNode {
  label: string;
  kind?: string | null;
  detail?: string | null;
  children?: RawNode[] | null;
}

const RawNodeSchema: z.ZodType<RawNode> = z.lazy(() =>
  z.object({
    label: z.string(),
    kind: z.string().nullish(),
    detail: z.string().nullish(),
    children: z.array(RawNodeSchema).nullish(),
  })
);

const MindMapAiSchema = z.object({
  title: z.string().nullish(),
  root: z.object({
    label: z.string(),
    detail: z.string().nullish(),
    children: z.array(RawNodeSchema).min(1),
  }),
});

function cleanText(value: string | null | undefined, maxChars: number): string {
  if (!value) return "";
  const text = value
    .replace(/\*\*|__|`/g, "")
    // Leading list/heading markers only — never "<" / ">", which are real content in medical labels ("> 50 ans").
    .replace(/^[\s\-–•*#]+/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= maxChars) return text;
  // Cut on a word boundary when one is reasonably close, so a label never ends mid-word.
  const hard = text.slice(0, maxChars - 1);
  const lastSpace = hard.lastIndexOf(" ");
  return `${(lastSpace > maxChars * 0.6 ? hard.slice(0, lastSpace) : hard).trimEnd()}…`;
}

/**
 * An explanation over the cap ends on its last full sentence when one is
 * reasonably close, so the student never reads a half-cut explanation.
 */
function cleanDetail(value: string | null | undefined): string {
  const text = cleanText(value, Number.MAX_SAFE_INTEGER);
  if (text.length <= MAX_DETAIL_CHARS) return text;
  const window = text.slice(0, MAX_DETAIL_CHARS);
  const sentenceEnd = Math.max(window.lastIndexOf(". "), window.lastIndexOf(" ; "), window.lastIndexOf("! "), window.lastIndexOf("? "));
  if (sentenceEnd > MAX_DETAIL_CHARS * 0.55) return window.slice(0, sentenceEnd + 1).trim();
  return cleanText(text, MAX_DETAIL_CHARS);
}

/** Maps whatever the model wrote ("Étiologies", "Signes cliniques", "Prise en charge"...) onto the fixed kind enum. */
function normalizeKind(raw: string | null | undefined, fallback: MindMapNodeKind): MindMapNodeKind {
  if (!raw) return fallback;
  const key = raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
  if (key.startsWith("etio") || key.startsWith("cause") || key.includes("facteur")) return "etiologie";
  if (key.startsWith("physio") || key.includes("mecanisme")) return "physiopathologie";
  if (key.startsWith("clin") || key.includes("signe") || key.includes("symptom") || key.includes("semiolog")) return "clinique";
  if (key.startsWith("diag") || key.includes("examen") || key.includes("bilan") || key.includes("paraclin")) return "diagnostic";
  if (key.startsWith("trait") || key.includes("therap") || key.includes("prise en charge") || key.includes("prevention")) return "traitement";
  if (key.startsWith("compli") || key.includes("evolution") || key.includes("pronostic")) return "complication";
  if (key.startsWith("autre")) return "autre";
  return fallback;
}

/**
 * Builds the final tree with every structural limit enforced. Children are
 * admitted level by level and round-robin across siblings (1st child of
 * every parent, then 2nd child of every parent...), so when the node budget
 * runs out it trims the deepest, least important nodes evenly instead of
 * starving the last branches entirely.
 */
function buildTree(rawChildren: RawNode[]): MindMapNode[] {
  const usableChildren = new Map<RawNode, RawNode[]>();
  const childrenOf = (raw: RawNode): RawNode[] => {
    let list = usableChildren.get(raw);
    if (!list) {
      list = (raw.children ?? []).filter((child) => cleanText(child.label, MAX_LABEL_CHARS).length > 0);
      usableChildren.set(raw, list);
    }
    return list;
  };

  const makeNode = (raw: RawNode, kind: MindMapNodeKind): MindMapNode => {
    const node: MindMapNode = { label: cleanText(raw.label, MAX_LABEL_CHARS), kind };
    const detail = cleanDetail(raw.detail);
    if (detail && detail !== node.label) node.detail = detail;
    return node;
  };

  interface Pending {
    raw: RawNode;
    node: MindMapNode;
    depth: number;
  }

  let budget = MAX_TOTAL_NODES - 1;
  const branches: MindMapNode[] = [];
  let level: Pending[] = [];

  for (const raw of rawChildren.filter((child) => cleanText(child.label, MAX_LABEL_CHARS).length > 0).slice(0, MAX_BRANCHES)) {
    if (budget <= 0) break;
    const node = makeNode(raw, normalizeKind(raw.kind, "autre"));
    branches.push(node);
    level.push({ raw, node, depth: 1 });
    budget--;
  }

  while (level.length > 0 && budget > 0 && level[0].depth < MAX_DEPTH) {
    const next: Pending[] = [];
    const widest = Math.max(...level.map((pending) => childrenOf(pending.raw).length));
    for (let index = 0; index < widest && budget > 0; index++) {
      for (const pending of level) {
        if (budget <= 0) break;
        const rawChild = childrenOf(pending.raw)[index];
        if (!rawChild) continue;
        const child = makeNode(rawChild, normalizeKind(rawChild.kind, pending.node.kind));
        (pending.node.children ??= []).push(child);
        next.push({ raw: rawChild, node: child, depth: pending.depth + 1 });
        budget--;
      }
    }
    level = next;
  }

  return branches;
}

function countNodes(nodes: MindMapNode[]): number {
  return nodes.reduce((total, node) => total + 1 + countNodes(node.children ?? []), 0);
}

function countExplained(nodes: MindMapNode[]): number {
  return nodes.reduce((total, node) => total + ((node.detail?.length ?? 0) >= MIN_EXPLAINED_CHARS ? 1 : 0) + countExplained(node.children ?? []), 0);
}

/** A cached row must still look like a renderable tree: a titled root with at least MIN_BRANCHES children, each node labelled. */
function isStoredMindMap(value: unknown): value is { title: string; root: { label: string; children: MindMapNode[] } } {
  if (!value || typeof value !== "object") return false;
  const v = value as { title?: unknown; root?: { label?: unknown; children?: unknown } };
  if (typeof v.title !== "string" || !v.root || typeof v.root.label !== "string" || !Array.isArray(v.root.children)) return false;
  const validNode = (node: unknown): boolean => {
    if (!node || typeof node !== "object") return false;
    const n = node as { label?: unknown; kind?: unknown; children?: unknown };
    if (typeof n.label !== "string" || typeof n.kind !== "string") return false;
    return n.children === undefined || (Array.isArray(n.children) && n.children.every(validNode));
  };
  return v.root.children.length >= MIN_BRANCHES && v.root.children.every(validNode);
}

function pickSourceText(course: StudioCourseRow): string {
  const explication = course.explication?.trim();
  const source = explication ? explication : (course.raw_text ?? "").trim();
  return source.slice(0, MAX_SOURCE_CHARS_FOR_MINDMAP);
}

/**
 * On-demand interactive "Carte mentale" for one course — a structured tree
 * the client lays out and renders itself (no image model, no Mermaid). One
 * real generation: reserves one unit of courseCap before the OpenRouter call
 * and refunds it on any failure after that point. Nothing is persisted
 * server-side; the client caches the map per student/course.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  }

  const rl = rateLimit(`studio-mindmap:${user.id}`, RATE_LIMITS.ai);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: "Trop de requêtes — réessaie dans quelques minutes." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch (error) {
    return NextResponse.json({ success: false, error: `Corps de requête JSON invalide : ${errorMessage(error)}` }, { status: 400 });
  }

  const { courseId, language: languageRaw } = (body ?? {}) as { courseId?: unknown; language?: unknown };
  // Global AI-content language (store/useLanguageStore.ts): drives the prompt AND the cache key.
  const language = parseContentLanguage(languageRaw);
  // "mindmap:v2": the explained format has its own cache key, so a request
  // never gets served a skeletal map cached before it. Maps of the old key
  // keep rendering (history, local cache) — they are only never served anew.
  const toolType = labToolTypeFor("mindmap:v2", language);
  const legacyToolType = labToolTypeFor("mindmap", language);
  if (typeof courseId !== "number" || !Number.isInteger(courseId) || courseId <= 0) {
    return NextResponse.json({ success: false, error: "'courseId' est requis (entier positif)." }, { status: 400 });
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });
  }

  const { data: courseRow, error: courseError } = await getSupabaseAdmin()
    .from("studio_courses")
    .select("id, title, raw_text, explication")
    .eq("id", courseId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (courseError) {
    return NextResponse.json({ success: false, error: `Lecture échouée : ${courseError.message}` }, { status: 500 });
  }
  if (!courseRow) {
    return NextResponse.json({ success: false, error: "Cours introuvable." }, { status: 404 });
  }

  const course = courseRow as StudioCourseRow;
  const sourceText = pickSourceText(course);
  if (!sourceText) {
    return NextResponse.json(
      { success: false, error: "Ce cours n'a pas encore de contenu exploitable pour construire une carte mentale." },
      { status: 422 }
    );
  }

  // Platform-wide cache FIRST (see lib/lab-course-cache.ts): a hit returns the
  // stored map for 0 tokens (our bill) — the student's unit was charged above.
  const contentHash = labContentHash(course.raw_text?.trim() ? course.raw_text : sourceText);
  // BILLING RULE: every NEW request for this result consumes the student's
  // standard unit, even when it is then served from the platform-wide cache
  // (that cache only cuts OUR model bill). The one exception is a re-open of
  // a result this same student already obtained (their own Lab history) —
  // not a new request. Refunded below only if nothing could be delivered.
  // A student who already obtained the old map of this course gets the
  // explained one without spending a unit again: it is the same request, improved.
  const [ownsCurrent, ownsLegacy] = await Promise.all([
    ownsLabResult(user.id, contentHash, toolType),
    ownsLabResult(user.id, contentHash, legacyToolType),
  ]);
  const charged = !ownsCurrent && !ownsLegacy;
  if (charged) {
    const gate = await reserveGeneration(user);
    if (!gate.allowed) {
      return NextResponse.json({ success: false, error: gate.reason }, { status: 403 });
    }
  }
  const cached = await lookupLabCache(contentHash, toolType);
  if (isStoredMindMap(cached)) {
    await recordLabHistory({ userId: user.id, contentHash, toolType, courseId: course.id, title: cached.title });
    return NextResponse.json({ success: true, mindmap: cached, cached: true });
  }

  try {
    // Fast model first, stronger fallbacks next, all under one deadline; an
    // invalid or too-thin answer is rejected by `validate` and the NEXT model
    // is asked, instead of failing the student.
    const { value: generated } = await callOpenRouterChain(
      [
        { role: "system", content: buildMindMapSystemPrompt(language) + buildLanguageDirective(language) },
        { role: "user", content: `Cours : "${course.title}"\n\nContenu du cours :\n"""\n${sourceText}\n"""` },
      ],
      {
        label: "[studio:mindmap]",
        // Concurrent identical requests (double tap, two tabs) generate once;
        // a request that didn't pay gets its course credit back.
        ledger: { namespace: "lab:mindmap", peerWaitMs: 30_000, leaseMs: LAB_CHAIN_DEADLINE_MS + 10_000 },
        attempts: labAttempts(),
        deadlineMs: LAB_CHAIN_DEADLINE_MS,
        maxTokens: MINDMAP_MAX_TOKENS,
        temperature: 0.2,
        bypassMock: true,
        responseFormat: { type: "json_object" },
        providerSort: "throughput",
        validate: (raw) => {
          const parsed = parseJsonResponse(raw);
          const candidate = parsed.mindmap && typeof parsed.mindmap === "object" && !Array.isArray(parsed.mindmap) ? parsed.mindmap : parsed;
          const validation = MindMapAiSchema.safeParse(candidate);
          if (!validation.success) {
            console.error("[studio:mindmap] Validation zod échouée :", validation.error.flatten());
            throw new Error("La réponse de l'IA ne respecte pas le format attendu de la carte mentale. Réessaie.");
          }
          const tree = buildTree(validation.data.root.children);
          if (tree.length < MIN_BRANCHES) throw new Error("La carte mentale générée est trop pauvre pour être utile. Réessaie.");
          const nodes = countNodes(tree);
          if (nodes >= 8 && countExplained(tree) / nodes < MIN_DETAIL_COVERAGE) {
            throw new Error("La carte mentale générée n'explique pas assez ses nœuds. Réessaie.");
          }
          return { data: validation.data, children: tree };
        },
      }
    );
    const validation = { data: generated.data };
    const children = generated.children;

    const rootLabel = cleanText(validation.data.root.label, MAX_LABEL_CHARS) || cleanText(course.title, MAX_LABEL_CHARS) || "Cours";
    const title = cleanText(validation.data.title, MAX_TITLE_CHARS) || cleanText(course.title, MAX_TITLE_CHARS) || rootLabel;

    const rootDetail = cleanDetail(validation.data.root.detail);
    console.log(
      `[studio:mindmap] Carte générée (cours ${course.id}) : ${children.length} branches, ${countNodes(children) + 1} nœuds, ${countExplained(children)} expliqués.`
    );

    const mindmap = { title, format: MINDMAP_FORMAT, root: { label: rootLabel, ...(rootDetail ? { detail: rootDetail } : {}), children } };
    await storeLabCache({ contentHash, toolType, courseId: course.id, content: mindmap });
    await recordLabHistory({ userId: user.id, contentHash, toolType, courseId: course.id, title: mindmap.title });

    return NextResponse.json({ success: true, mindmap, cached: false });
  } catch (error) {
    if (charged) await refundGeneration(user.id);
    const status = error instanceof OpenRouterError ? upstreamStatusForClient(error.status) : 502;
    console.error(`[studio:mindmap] Échec (cours ${course.id}):`, error);
    return NextResponse.json({ success: false, error: errorMessage(error) }, { status });
  }
}
