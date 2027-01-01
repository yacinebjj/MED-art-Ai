import { logActivity } from "@/lib/activity-log";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { CHEAP_MODEL, LAB_FALLBACK_MODEL, LAB_PRIMARY_MODEL, OpenRouterError } from "@/lib/ai/openrouter";
import { callOpenRouterChain, type ChainAttempt } from "@/lib/ai/call-resilient";
import { LAB_CHAIN_DEADLINE_MS } from "@/lib/ai/lab-generation";
import { labContentHash, labToolTypeFor, lookupLabCache, ownsLabResult, recordLabHistory, storeLabCache } from "@/lib/lab-course-cache";
import { buildLanguageDirective, parseContentLanguage, type ContentLanguage } from "@/lib/ai/language-directive";
import { openRouterTranslator, repairFrenchInJson, withEnglishLock } from "@/lib/ai/english-guard";
import { courseExcerpt, MIND_MAP_CHARS } from "@/lib/course-excerpt";
import { parseJsonResponse, upstreamStatusForClient } from "@/lib/course-generation-shared";
import { quotaBlockedResponse } from "@/lib/quota-response";
import { refundGeneration, reserveGeneration } from "@/lib/subscription";
import { errorCode, reportIncident } from "@/lib/military/report";
import { plainFailure, studentErrorMessage } from "@/lib/plain-failure";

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
const MAX_SOURCE_CHARS_FOR_MINDMAP = MIND_MAP_CHARS;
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
 * The map is written in two short steps instead of one long answer: a PLAN
 * (title, root, the 6-7 axes), then every branch IN PARALLEL. The single
 * 40-60-node answer was ~8k tokens of output: ~60 s on the fast model and
 * past the deadline on the fallback, so one slow provider meant "trop de
 * temps à répondre". Each step is now ~1-2k tokens (~20-30 s end to end),
 * and a branch that fails costs that branch only.
 */
const PLAN_MAX_TOKENS = 1800;
/** One branch: 5-9 explained nodes ≈ 1-1.5k tokens of JSON. */
const BRANCH_MAX_TOKENS = 2600;
/** The plan leaves the branches most of the route budget. */
const PLAN_DEADLINE_MS = 110_000;
/** Below this share of branches written, the map is too thin to deliver: the request fails and is refunded. */
const MIN_BRANCH_SUCCESS_RATIO = 0.5;
/** Model ladders sized for these short answers (labAttempts() is sized for a full Lab answer). */
const PLAN_ATTEMPTS: ChainAttempt[] = [
  { model: LAB_PRIMARY_MODEL, timeoutMs: 35_000 },
  { model: LAB_FALLBACK_MODEL, timeoutMs: 50_000 },
  { model: CHEAP_MODEL, timeoutMs: 35_000 },
];
const BRANCH_ATTEMPTS: ChainAttempt[] = [
  { model: LAB_PRIMARY_MODEL, timeoutMs: 45_000 },
  { model: LAB_FALLBACK_MODEL, timeoutMs: 75_000 },
  { model: CHEAP_MODEL, timeoutMs: 50_000 },
];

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

/** What each axis must teach: the plan names the axes, each branch call writes one of them. */
function axisGuide(language: ContentLanguage): string {
  const axes = MINDMAP_AXES[language];
  return `1. "${axes[0]}" (kind "physiopathologie") : la définition précise, les données épidémiologiques utiles, puis le mécanisme PAS À PAS (cause → lésion → conséquence → signe), une étape par nœud.
2. "${axes[1]}" (kind "etiologie") : les causes classées (les plus fréquentes d'abord), les facteurs de risque et le terrain.
3. "${axes[2]}" (kind "clinique") : circonstances de découverte, signes fonctionnels et physiques, formes cliniques, et les SIGNES DE GRAVITÉ qui imposent d'agir vite.
4. "${axes[3]}" (kind "diagnostic") : chaque examen avec ce qu'il recherche, la valeur seuil ou le critère diagnostique, et comment l'interpréter.
5. "${axes[4]}" (kind "diagnostic") : chaque diagnostic différentiel avec l'argument qui permet de l'écarter.
6. "${axes[5]}" (kind "traitement") : objectifs, mesures d'urgence, traitement de première intention (molécule, posologie si le cours la donne), alternatives, contre-indications, surveillance (quoi, à quel rythme) et prévention.
7. "${axes[6]}" (kind "complication") — seulement si le cours en parle.
Cours fondamental (anatomie, physiologie, biochimie, histologie, pharmacologie générale…) : suis plutôt les grandes parties du cours (kind le plus proche, sinon "autre"), avec la même exigence d'explication.`;
}

function mindMapRules(language: ContentLanguage): string {
  return `EXACTITUDE :
- Tout vient du cours ou, à défaut, de la connaissance médicale standard, consensuelle et vérifiée. N'invente jamais un chiffre, une dose, un seuil, une molécule ou un signe.
- Si le cours ne donne pas de valeur chiffrée, explique sans chiffre plutôt que d'en inventer un.
- Mieux vaut un nœud de moins qu'un nœud faux.
- ${language === "en" ? "Every title, label and detail is written in English." : "Tout en français."}`;
}

function buildPlanSystemPrompt(language: ContentLanguage): string {
  return `Tu es professeur de médecine dans une faculté d'Algérie et un pédagogue d'exception. À partir du cours fourni, prépare le PLAN d'une carte mentale qui enseigne TOUT le cours : le sujet central et ses grandes branches. Chaque branche sera ensuite développée à part, en détail.

Réponds UNIQUEMENT avec ce JSON — aucun texte autour, aucun markdown, aucun bloc de code :
{"title": "...", "root": {"label": "...", "detail": "..."}, "branches": [{"label": "...", "kind": "...", "detail": "..."}]}

BRANCHES — cours de pathologie ou de clinique : 6 ou 7 branches, dans cet ordre et avec ces titres :
${axisGuide(language)}

CHAMPS :
- "title" : le titre de la carte (le sujet du cours).
- "root.label" : le sujet central (80 caractères maximum) ; "root.detail" : sa définition et son enjeu clinique (fréquence, gravité) en 1 à 2 phrases.
- Chaque branche : "label" = son titre ; "detail" = 1 à 2 phrases (150 à 300 caractères) qui résument l'essentiel de ce que le cours dit de cet axe ; "kind" = EXACTEMENT l'une de ces valeurs, sans accent : "etiologie", "physiopathologie", "clinique", "diagnostic", "traitement", "complication", "autre".
- N'écris PAS les sous-nœuds : seulement le plan.

${mindMapRules(language)}`;
}

function buildBranchSystemPrompt(language: ContentLanguage): string {
  const example =
    language === "en"
      ? `"Hypoxia → pulmonary vasoconstriction" ou "Troponin > 99th percentile", jamais un mot vague comme "Biology"`
      : `"Hypoxie → vasoconstriction pulmonaire" ou "Troponine > 99e percentile", jamais un mot vague comme "Biologie"`;
  return `Tu es professeur de médecine dans une faculté d'Algérie et un pédagogue d'exception. La carte mentale du cours fourni est construite branche par branche : tu développes UNE SEULE branche, celle indiquée à la fin du message, si complète et si claire qu'un étudiant peut réviser cette partie du cours en lisant uniquement la carte. Chaque nœud enseigne quelque chose : jamais un mot-clé isolé de deux mots.

Réponds UNIQUEMENT avec ce JSON — aucun texte autour, aucun markdown, aucun bloc de code :
{"children": [{"label": "...", "detail": "...", "children": [{"label": "...", "detail": "..."}]}]}

CONTENU ATTENDU SELON L'AXE :
${axisGuide(language)}

STRUCTURE : 3 à 5 sous-nœuds directs ; les 1 ou 2 plus riches se détaillent en 2 ou 3 petits-enfants, jamais plus profond. Total : 5 à 9 nœuds pour la branche. Reste STRICTEMENT dans le périmètre de ta branche : les autres branches du plan sont développées à part, ne répète pas leur contenu.

CHAQUE NŒUD :
- "label" : un titre court et informatif de 3 à 9 mots (80 caractères maximum) qui nomme l'idée précise — par exemple ${example}.
- "detail" : OBLIGATOIRE pour chaque nœud. 1 à 3 phrases complètes (150 à 400 caractères) qui EXPLIQUENT : le mécanisme (pourquoi, comment), la valeur seuil ou le critère chiffré, la conduite pratique ou le piège classique d'examen. Style direct d'un professeur, sans répéter le label.
- Omets "children" pour une feuille.

${mindMapRules(language)}`;
}

/** Keys of the map that hold codes, never text: never translated by the English repair (lib/ai/english-guard.ts). */
const MINDMAP_CODE_KEYS = ["format", "kind", "id"];

interface PlanBranch {
  label: string;
  kind: MindMapNodeKind;
  detail: string | null;
}

/** The tail of a branch call's user message: the whole outline (to stay in scope) and the one branch to write. */
function branchRequest(language: ContentLanguage, rootLabel: string, outline: string, index: number, branch: PlanBranch): string {
  const summary = branch.detail ? ` — ${cleanText(branch.detail, MAX_DETAIL_CHARS)}` : "";
  return language === "en"
    ? `Map outline — "${rootLabel}":\n${outline}\n\nBRANCH TO WRITE: ${index + 1}. "${branch.label}" (kind "${branch.kind}")${summary}`
    : `Plan de la carte — « ${rootLabel} » :\n${outline}\n\nBRANCHE À DÉVELOPPER : ${index + 1}. "${branch.label}" (kind "${branch.kind}")${summary}`;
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

const MindMapPlanSchema = z.object({
  title: z.string().nullish(),
  root: z.object({ label: z.string(), detail: z.string().nullish() }),
  branches: z.array(z.object({ label: z.string(), kind: z.string().nullish(), detail: z.string().nullish() })).min(MIN_BRANCHES),
});

const MindMapBranchSchema = z.object({ children: z.array(RawNodeSchema).min(1) });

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
  return courseExcerpt(source, MAX_SOURCE_CHARS_FOR_MINDMAP);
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
  logActivity(user.id, "mindmap");

  const rl = await sharedRateLimit(`studio-mindmap:${user.id}`, RATE_LIMITS.ai);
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
    return NextResponse.json({ success: false, error: plainFailure("request", error) }, { status: 400 });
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
    return NextResponse.json({ success: false, error: plainFailure("read", courseError) }, { status: 500 });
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
      return quotaBlockedResponse(gate);
    }
  }
  const cached = await lookupLabCache(contentHash, toolType);
  if (isStoredMindMap(cached)) {
    await recordLabHistory({ userId: user.id, contentHash, toolType, courseId: course.id, title: cached.title });
    // English: a map shared before the English-mode fix may still hold French — translated on the way out.
    const mindmap =
      language === "en"
        ? await repairFrenchInJson(cached, { translate: openRouterTranslator(), deadlineAt: Date.now() + 45_000, skipKeys: MINDMAP_CODE_KEYS, label: "[studio:mindmap]" })
        : cached;
    return NextResponse.json({ success: true, mindmap, cached: true });
  }

  try {
    const startedAt = Date.now();
    const courseMessage =
      language === "en"
        ? `Course: "${course.title}"\n\nCourse content:\n"""\n${sourceText}\n"""`
        : `Cours : "${course.title}"\n\nContenu du cours :\n"""\n${sourceText}\n"""`;

    // Step 1 — the plan (short answer). Fast model first, stronger fallbacks
    // next; an invalid answer is rejected by `validate` and the NEXT model is
    // asked. Concurrent identical requests (double tap, two tabs) generate once.
    const { value: plan } = await callOpenRouterChain(
      [
        { role: "system", content: buildPlanSystemPrompt(language) + buildLanguageDirective(language) },
        { role: "user", content: language === "en" ? withEnglishLock(courseMessage) : courseMessage },
      ],
      {
        label: "[studio:mindmap:plan]",
        ledger: { namespace: "lab:mindmap:plan", peerWaitMs: 30_000, leaseMs: PLAN_DEADLINE_MS + 10_000 },
        attempts: PLAN_ATTEMPTS,
        deadlineMs: PLAN_DEADLINE_MS,
        maxTokens: PLAN_MAX_TOKENS,
        temperature: 0.2,
        bypassMock: true,
        responseFormat: { type: "json_object" },
        providerSort: "throughput",
        validate: (raw) => {
          const parsed = parseJsonResponse(raw);
          const candidate = (parsed.plan && typeof parsed.plan === "object" && !Array.isArray(parsed.plan) ? parsed.plan : parsed) as Record<string, unknown>;
          // A model falling back to the one-tree shape ("root.children") still gives a usable plan.
          const rootChildren = (candidate.root as { children?: unknown } | null | undefined)?.children;
          const validation = MindMapPlanSchema.safeParse({ ...candidate, branches: candidate.branches ?? rootChildren });
          if (!validation.success) {
            console.error("[studio:mindmap] Plan invalide :", validation.error.flatten());
            throw new Error("La réponse de l'IA ne respecte pas le format attendu de la carte mentale. Réessaie.");
          }
          const branches: PlanBranch[] = validation.data.branches
            .map((branch) => ({ label: cleanText(branch.label, MAX_LABEL_CHARS), kind: normalizeKind(branch.kind, "autre"), detail: branch.detail ?? null }))
            .filter((branch) => branch.label.length > 0)
            .slice(0, MAX_BRANCHES);
          if (branches.length < MIN_BRANCHES) throw new Error("La carte mentale générée est trop pauvre pour être utile. Réessaie.");
          return { title: validation.data.title ?? null, root: { label: validation.data.root.label, detail: validation.data.root.detail ?? null }, branches };
        },
      }
    );

    // Step 2 — every branch at once, all under what remains of the budget.
    const outline = plan.branches.map((branch, index) => `${index + 1}. ${branch.label}`).join("\n");
    const branchDeadlineMs = Math.max(0, LAB_CHAIN_DEADLINE_MS - (Date.now() - startedAt));
    const results = await Promise.allSettled(
      plan.branches.map((branch, index) =>
        callOpenRouterChain(
          [
            // Same system prompt and course for every branch (provider prefix caching); only the tail differs.
            { role: "system", content: buildBranchSystemPrompt(language) + buildLanguageDirective(language) },
            {
              role: "user",
              content:
                language === "en"
                  ? withEnglishLock(`${courseMessage}\n\n${branchRequest(language, plan.root.label, outline, index, branch)}`)
                  : `${courseMessage}\n\n${branchRequest(language, plan.root.label, outline, index, branch)}`,
            },
          ],
          {
            label: `[studio:mindmap:branch ${index + 1}]`,
            ledger: { namespace: "lab:mindmap:branch", peerWaitMs: 30_000, leaseMs: branchDeadlineMs + 10_000 },
            attempts: BRANCH_ATTEMPTS,
            deadlineMs: branchDeadlineMs,
            maxTokens: BRANCH_MAX_TOKENS,
            temperature: 0.2,
            bypassMock: true,
            responseFormat: { type: "json_object" },
            providerSort: "throughput",
            validate: (raw) => {
              const parsed = parseJsonResponse(raw);
              const candidate = !Array.isArray(parsed.children) && parsed.branch && typeof parsed.branch === "object" ? parsed.branch : parsed;
              const validation = MindMapBranchSchema.safeParse(candidate);
              if (!validation.success) {
                console.error("[studio:mindmap] Branche invalide :", validation.error.flatten());
                throw new Error("La réponse de l'IA ne respecte pas le format attendu de la carte mentale. Réessaie.");
              }
              const written = buildTree([{ label: branch.label, kind: branch.kind, children: validation.data.children }])[0]?.children ?? [];
              if (written.length < MIN_BRANCHES) throw new Error("La carte mentale générée est trop pauvre pour être utile. Réessaie.");
              const nodes = countNodes(written);
              if (nodes >= 3 && countExplained(written) / nodes < MIN_DETAIL_COVERAGE) {
                throw new Error("La carte mentale générée n'explique pas assez ses nœuds. Réessaie.");
              }
              return validation.data.children;
            },
          }
        ).then(({ value }) => value)
      )
    );

    // A branch that could not be written keeps its title and summary: the map
    // is delivered as long as most branches are developed.
    const developed = results.filter((result) => result.status === "fulfilled").length;
    if (developed < Math.max(MIN_BRANCHES, Math.ceil(plan.branches.length * MIN_BRANCH_SUCCESS_RATIO))) {
      const failure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
      throw failure?.reason ?? new Error("La carte mentale n'a pas pu être construite. Réessaie.");
    }
    const children = buildTree(
      plan.branches.map((branch, index): RawNode => {
        const result = results[index];
        return { ...branch, children: result.status === "fulfilled" ? result.value : null };
      })
    );

    const rootLabel = cleanText(plan.root.label, MAX_LABEL_CHARS) || cleanText(course.title, MAX_LABEL_CHARS) || (language === "en" ? "Course" : "Cours");
    const title = cleanText(plan.title, MAX_TITLE_CHARS) || cleanText(course.title, MAX_TITLE_CHARS) || rootLabel;
    const rootDetail = cleanDetail(plan.root.detail);
    console.log(
      `[studio:mindmap] Carte générée (cours ${course.id}) en ${Math.round((Date.now() - startedAt) / 1000)} s : ${developed}/${plan.branches.length} branches développées, ${countNodes(children) + 1} nœuds, ${countExplained(children)} expliqués.`
    );

    const assembled = { title, format: MINDMAP_FORMAT, root: { label: rootLabel, ...(rootDetail ? { detail: rootDetail } : {}), children } };
    // English: any French left in a label or detail is translated before the map is shared (fail-open).
    const mindmap =
      language === "en"
        ? await repairFrenchInJson(assembled, {
            translate: openRouterTranslator(),
            deadlineAt: startedAt + LAB_CHAIN_DEADLINE_MS + 15_000,
            skipKeys: MINDMAP_CODE_KEYS,
            label: "[studio:mindmap]",
          })
        : assembled;
    // Only a complete map is shared platform-wide; an incomplete one is still
    // delivered, and the next request (free for this student) completes it.
    if (developed === plan.branches.length) await storeLabCache({ contentHash, toolType, courseId: course.id, content: mindmap });
    await recordLabHistory({ userId: user.id, contentHash, toolType, courseId: course.id, title: mindmap.title });

    return NextResponse.json({ success: true, mindmap, cached: false });
  } catch (error) {
    if (charged) await refundGeneration(user.id);
    const status = error instanceof OpenRouterError ? upstreamStatusForClient(error.status) : 502;
    console.error(`[studio:mindmap] Échec (cours ${course.id}):`, error);
    reportIncident("SLD-STUDIO", { severity: "warning", route: "/api/studio/mindmap", title: "Mind map not delivered, student refunded", code: errorCode(error), facts: { tool: "mindmap" }, userId: user.id });
    return NextResponse.json({ success: false, error: studentErrorMessage(error) }, { status });
  }
}
