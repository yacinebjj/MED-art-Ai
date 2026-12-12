"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import Link from "next/link";
import { AlertTriangle, Check, CheckCircle2, Copy, FileAudio, FileDown, History, Loader2, Mic, RotateCcw, ShieldCheck, Sparkles, UploadCloud, Wand2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useLanguage } from "@/providers/LanguageProvider";
import { VocalMarkdown } from "@/components/vocal/VocalMarkdown";
import {
  VOCAL_ACCEPT,
  VOCAL_KINDS,
  formatMegabytes,
  vocalFileProblem,
  type VocalJob,
  type VocalJobSummary,
  type VocalKind,
  type VocalQuota,
  type VocalStatus,
} from "@/lib/vocal/shared";

type Phase = "idle" | "hashing" | "uploading" | "starting" | "processing" | "done" | "failed";
type UploadSlot = { path: string; token: string };
type ApiReply = {
  success?: boolean;
  error?: string;
  nextAt?: string | null;
  reason?: string;
  setup?: boolean;
  cached?: boolean;
  jobId?: string;
  bucket?: string;
  partBytes?: number;
  uploads?: UploadSlot[];
  job?: VocalJob;
  jobs?: VocalJobSummary[];
  quota?: VocalQuota;
};

const POLL_MS = 3500;
const POLL_LIMIT_MS = 9 * 60 * 1000;

const FR = {
  kicker: "Vocal IA · Nouveau",
  title: "Le vocal du prof, expliqué en darija",
  subtitle:
    "Importe l'enregistrement d'un TD, d'un cours ou d'une discussion : MedArt AI capte chaque point, chaque chiffre et chaque question, puis explique tout en profondeur — prêt à réviser et à exporter en PDF.",
  chips: ["100 Mo max", "Silences retirés · ×1,65", "Darija + termes médicaux FR", "PDF filigrané"],
  drop: "Dépose l'audio du prof ici",
  dropHint: "ou touche pour choisir · MP3, M4A, WAV, OGG, OPUS, WEBM… · 100 Mo max",
  change: "Changer de fichier",
  kind: "Type de séance",
  topic: "Module / thème (optionnel)",
  topicPlaceholder: "ex. Rhumatologie — bilan inflammatoire",
  start: "Lancer l'explication",
  guard: "1 vocal / 24 h · un échec technique n'est jamais décompté",
  quotaUsed: (when: string) => `Vocal du jour utilisé — prochain : ${when}`,
  quotaFree: "Vocal du jour disponible",
  unlimited: "Accès illimité",
  working: "Analyse de ta séance en cours",
  leave: "Tu peux quitter cette page : l'explication continue sur nos serveurs et t'attendra dans « Mes vocaux ».",
  live: "Rédaction en direct",
  steps: [
    ["Préparation", "Empreinte du fichier (anti-doublon)"],
    ["Envoi sécurisé", "Directement vers le stockage privé"],
    ["Optimisation audio", "Silences retirés · ×1,65 · mono compressé"],
    ["Écoute de la séance", "Prof, étudiants, chiffres, questions"],
    ["Rédaction en darija", "Explication exhaustive + compléments"],
  ] as [string, string][],
  pdf: "Exporter en PDF",
  copy: "Copier",
  copied: "Copié",
  again: "Nouveau vocal",
  retry: "Réessayer (non décompté)",
  pickAgain: "Choisis à nouveau le fichier pour relancer — cet essai n'a pas été décompté.",
  cachedNotice: "Cet enregistrement a déjà été analysé : résultat instantané, non décompté.",
  history: "Mes vocaux",
  noHistory: "Tes explications apparaîtront ici.",
  status: { uploading: "Envoi", processing: "En cours", done: "Prêt", failed: "Échec" } as Record<VocalStatus, string>,
  howTitle: "Ce que tu obtiens",
  how: [
    "Chaque point, chiffre, seuil et exception du prof.",
    "Les questions des étudiants et les réponses du prof.",
    "Mécanismes, clinique et différentiels pour chaque partie.",
    "Tableaux comparatifs, fiche de synthèse et QCM d'entraînement.",
  ],
  slow: "L'analyse prend plus de temps que prévu — reviens dans quelques minutes, elle apparaîtra dans « Mes vocaux ».",
  network: "Connexion perdue — vérifie ton réseau puis réessaie.",
  uploadFailed: "Envoi interrompu — vérifie ta connexion puis réessaie (essai non décompté).",
  setup: "Le module Vocal est en cours d'activation — réessaie un peu plus tard.",
  ready: "Explication prête",
  next: "Prochain vocal",
};

type Dict = typeof FR;

const EN: Dict = {
  kicker: "AI voice · New",
  title: "Your professor's recording, explained",
  subtitle:
    "Upload a tutorial, lecture or discussion recording: MedArt AI captures every point, number and question, then explains everything in depth (Algerian Darija) — ready to revise and export as a PDF.",
  chips: ["100 MB max", "Silences removed · ×1.65", "Darija + French medical terms", "Watermarked PDF"],
  drop: "Drop the professor's audio here",
  dropHint: "or tap to choose · MP3, M4A, WAV, OGG, OPUS, WEBM… · 100 MB max",
  change: "Change file",
  kind: "Session type",
  topic: "Module / topic (optional)",
  topicPlaceholder: "e.g. Rheumatology — inflammatory work-up",
  start: "Explain this recording",
  guard: "1 recording / 24 h · a technical failure never counts",
  quotaUsed: (when: string) => `Today's recording used — next: ${when}`,
  quotaFree: "Today's recording available",
  unlimited: "Unlimited access",
  working: "Analysing your session",
  leave: "You can leave this page: the explanation keeps going on our servers and will wait for you in “My recordings”.",
  live: "Writing live",
  steps: [
    ["Preparing", "File fingerprint (duplicate check)"],
    ["Secure upload", "Straight to private storage"],
    ["Audio optimisation", "Silences removed · ×1.65 · compressed mono"],
    ["Listening", "Professor, students, numbers, questions"],
    ["Writing in Darija", "Exhaustive explanation + expert notes"],
  ],
  pdf: "Export PDF",
  copy: "Copy",
  copied: "Copied",
  again: "New recording",
  retry: "Try again (not counted)",
  pickAgain: "Choose the file again to retry — this attempt was not counted.",
  cachedNotice: "This recording was already analysed: instant result, not counted.",
  history: "My recordings",
  noHistory: "Your explanations will appear here.",
  status: { uploading: "Uploading", processing: "Running", done: "Ready", failed: "Failed" },
  howTitle: "What you get",
  how: [
    "Every point, number, cut-off and exception from the professor.",
    "Students' questions and the professor's answers.",
    "Mechanisms, clinical links and differentials for each part.",
    "Comparison tables, a revision sheet and practice MCQs.",
  ],
  slow: "This is taking longer than usual — come back in a few minutes, it will appear in “My recordings”.",
  network: "Connection lost — check your network and try again.",
  uploadFailed: "Upload interrupted — check your connection and try again (not counted).",
  setup: "The recording module is being switched on — try again a little later.",
  ready: "Explanation ready",
  next: "Next recording",
};

const STATUS_DOT: Record<VocalStatus, string> = {
  uploading: "bg-slate-400",
  processing: "animate-pulse bg-amber-400",
  done: "bg-emerald-500",
  failed: "bg-rose-500",
};

async function callApi(url: string, init?: RequestInit): Promise<{ status: number; data: ApiReply }> {
  try {
    const response = await fetch(url, { cache: "no-store", ...init });
    const data = (await response.json().catch(() => ({}))) as ApiReply;
    return { status: response.status, data };
  } catch {
    return { status: 0, data: {} };
  }
}

function postJson(url: string, body: unknown) {
  return callApi(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

function formatWhen(iso: string, fr: boolean, compact = false): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(fr ? "fr-FR" : "en-GB", compact ? { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" } : { weekday: "long", hour: "2-digit", minute: "2-digit" });
}

function formatClock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Hex SHA-256 of the file, or null where the browser can't (no secure context, memory): the server hashes again anyway. */
async function sha256Hex(file: File): Promise<string | null> {
  try {
    if (typeof crypto === "undefined" || !crypto.subtle) return null;
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

/** 5 MB slices, 3 at a time, each retried with backoff, straight to Storage through its signed slot. */
async function uploadParts(file: File, bucket: string, partBytes: number, uploads: UploadSlot[], onProgress: (value: number) => void, signal: AbortSignal, failure: string): Promise<void> {
  const storage = createClient().storage.from(bucket);
  const sent = new Array<number>(uploads.length).fill(0);
  let next = 0;
  const worker = async () => {
    while (next < uploads.length) {
      const index = next++;
      const slot = uploads[index];
      const blob = file.slice(index * partBytes, Math.min(file.size, (index + 1) * partBytes));
      let ok = false;
      for (let attempt = 0; attempt < 4 && !ok; attempt++) {
        if (signal.aborted) throw new Error("aborted");
        if (attempt) await new Promise((resolve) => setTimeout(resolve, 900 * 2 ** attempt));
        const { error } = await storage.uploadToSignedUrl(slot.path, slot.token, blob, { upsert: true, contentType: "application/octet-stream" });
        ok = !error;
      }
      if (!ok) throw new Error(failure);
      sent[index] = blob.size;
      onProgress(sent.reduce((sum, value) => sum + value, 0) / file.size);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, uploads.length) }, worker));
}

/** /dashboard/vocal — upload a professor's session, follow the analysis live, read / copy / export the Darija explanation. */
export function VocalStudio() {
  const { language } = useLanguage();
  const fr = language !== "en";
  const T = fr ? FR : EN;

  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<VocalKind>("td");
  const [topic, setTopic] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [job, setJob] = useState<VocalJob | null>(null);
  const [jobs, setJobs] = useState<VocalJobSummary[]>([]);
  const [quota, setQuota] = useState<VocalQuota | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [copied, setCopied] = useState(false);
  const [setupPending, setSetupPending] = useState(false);

  const pollRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const aliveRef = useRef(true);
  const startedAtRef = useRef(0);
  const topRef = useRef<HTMLDivElement | null>(null);
  const slowRef = useRef(T.slow);
  slowRef.current = T.slow;

  const busy = phase === "hashing" || phase === "uploading" || phase === "starting" || phase === "processing";

  const loadJobs = useCallback(async (): Promise<VocalJobSummary[]> => {
    const reply = await callApi("/api/vocal/jobs");
    if (!reply.data.success || !aliveRef.current) return [];
    setJobs(reply.data.jobs ?? []);
    setQuota(reply.data.quota ?? null);
    setSetupPending(Boolean(reply.data.setup));
    return reply.data.jobs ?? [];
  }, []);

  const fetchJob = useCallback(async (id: string): Promise<VocalJob | null> => {
    const reply = await callApi(`/api/vocal/jobs?id=${encodeURIComponent(id)}`);
    return reply.data.success && reply.data.job ? reply.data.job : null;
  }, []);

  const follow = useCallback(
    (id: string) => {
      if (pollRef.current) window.clearTimeout(pollRef.current);
      setPhase("processing");
      const began = Date.now();
      const tick = async () => {
        const next = await fetchJob(id);
        if (!aliveRef.current) return;
        if (next) {
          setJob(next);
          if (next.status === "done") {
            setPhase("done");
            void loadJobs();
            return;
          }
          if (next.status === "failed") {
            setPhase("failed");
            setError(next.error);
            void loadJobs();
            return;
          }
        }
        if (Date.now() - began > POLL_LIMIT_MS) {
          setPhase("failed");
          setError(slowRef.current);
          return;
        }
        pollRef.current = window.setTimeout(tick, POLL_MS);
      };
      pollRef.current = window.setTimeout(tick, 1200);
    },
    [fetchJob, loadJobs]
  );

  // Back on the page while a vocal is running: pick it up where it is.
  useEffect(() => {
    aliveRef.current = true;
    void loadJobs().then((list) => {
      const live = list.find((item) => item.status === "processing");
      if (!live || !aliveRef.current) return;
      startedAtRef.current = Date.parse(live.createdAt) || Date.now();
      setJob({ ...live, resultMd: null });
      follow(live.id);
    });
    return () => {
      aliveRef.current = false;
      if (pollRef.current) window.clearTimeout(pollRef.current);
      abortRef.current?.abort();
    };
  }, [loadJobs, follow]);

  useEffect(() => {
    if (!busy) return;
    const update = () => setElapsed(Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  const replyError = (reply: { status: number; data: ApiReply }): string => {
    if (reply.status === 0) return T.network;
    const base = reply.data.error || `${fr ? "Erreur serveur" : "Server error"} (${reply.status}).`;
    return reply.data.nextAt ? `${base} ${T.next} : ${formatWhen(reply.data.nextAt, fr)}.` : base;
  };

  const pick = (candidate: File | null | undefined) => {
    if (!candidate || busy) return;
    const problem = vocalFileProblem(candidate);
    setError(problem);
    setNotice(null);
    setFile(problem ? null : candidate);
    if (!problem && phase !== "idle") {
      setPhase("idle");
      setJob(null);
    }
  };

  const start = async () => {
    if (!file || busy) return;
    const problem = vocalFileProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    startedAtRef.current = Date.now();
    setError(null);
    setNotice(null);
    setJob(null);
    setProgress(0);
    setElapsed(0);
    try {
      setPhase("hashing");
      const sha256 = await sha256Hex(file);
      const created = await postJson("/api/vocal/jobs", { fileName: file.name, fileSize: file.size, mimeType: file.type, sha256, kind, topic: topic.trim() });
      const jobId = created.data.jobId;
      if (!created.data.success || !jobId) throw new Error(replyError(created));
      if (created.data.cached) {
        const ready = await fetchJob(jobId);
        if (ready && aliveRef.current) {
          setJob(ready);
          setPhase("done");
          setNotice(T.cachedNotice);
          void loadJobs();
          return;
        }
      }
      const { bucket, partBytes, uploads } = created.data;
      if (!bucket || !partBytes || !uploads?.length) throw new Error(replyError(created));
      setPhase("uploading");
      await uploadParts(file, bucket, partBytes, uploads, setProgress, controller.signal, T.uploadFailed);
      setPhase("starting");
      const launched = await postJson("/api/vocal/process", { jobId });
      if (!launched.data.success && launched.data.reason !== "state") throw new Error(replyError(launched));
      if (aliveRef.current) follow(jobId);
    } catch (caught) {
      if (controller.signal.aborted || !aliveRef.current) return;
      setPhase("failed");
      setError(caught instanceof Error && caught.message ? caught.message : T.network);
      void loadJobs();
    }
  };

  const open = async (id: string) => {
    if (busy) return;
    const loaded = await fetchJob(id);
    if (!loaded || !aliveRef.current) return;
    setError(null);
    setNotice(null);
    setJob(loaded);
    if (loaded.status === "done") setPhase("done");
    else if (loaded.status === "processing") {
      startedAtRef.current = Date.parse(loaded.createdAt) || Date.now();
      follow(loaded.id);
    } else {
      setPhase("failed");
      setError(loaded.error);
    }
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const reset = () => {
    setFile(null);
    setJob(null);
    setPhase("idle");
    setError(null);
    setNotice(null);
    setProgress(0);
  };

  const copy = async () => {
    if (!job?.resultMd) return;
    try {
      await navigator.clipboard.writeText(job.resultMd);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked: nothing to undo */
    }
  };

  const onDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragging(false);
    pick(event.dataTransfer.files?.[0]);
  };

  const step = phase === "hashing" ? 0 : phase === "uploading" ? 1 : phase === "starting" ? 2 : job?.stage === "writing" ? 4 : job?.stage === "listening" ? 3 : 2;
  const view = phase === "done" && job?.resultMd ? "result" : busy ? "progress" : "composer";
  const quotaBlocked = Boolean(quota && !quota.unlimited && quota.nextAt);
  const quotaLine = !quota ? null : quota.unlimited ? T.unlimited : quota.nextAt ? T.quotaUsed(formatWhen(quota.nextAt, fr)) : T.quotaFree;
  const kindLabel = (value: VocalKind) => VOCAL_KINDS.find((item) => item.id === value)?.[fr ? "fr" : "en"] ?? "";
  const card = "rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-slate-900/70";
  const ghostButton =
    "inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10";

  return (
    <div ref={topRef} className="mx-auto w-full max-w-6xl scroll-mt-4 px-3 pb-24 pt-4 sm:px-6 sm:pt-6">
      <header className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-indigo-950 to-violet-900 p-5 text-white shadow-xl shadow-violet-950/30 sm:p-7">
        <span aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_85%_0%,rgba(167,139,250,0.38),transparent_55%)]" />
        <div className="relative flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-400 to-fuchsia-600 shadow-lg shadow-fuchsia-500/30 sm:h-14 sm:w-14">
            <Mic className="h-6 w-6 sm:h-7 sm:w-7" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-violet-200">{T.kicker}</p>
            <h1 className="mt-1 text-xl font-extrabold leading-tight sm:text-3xl">{T.title}</h1>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-white/75">{T.subtitle}</p>
          </div>
        </div>
        <div className="relative mt-4 flex flex-wrap gap-2">
          {T.chips.map((chip) => (
            <span key={chip} className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white/85 ring-1 ring-white/15">
              {chip}
            </span>
          ))}
          {quotaLine && (
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${quotaBlocked ? "bg-amber-400/15 text-amber-100 ring-amber-300/30" : "bg-emerald-400/15 text-emerald-100 ring-emerald-300/30"}`}>
              {quotaLine}
            </span>
          )}
        </div>
      </header>

      {setupPending && (
        <p className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {T.setup}
        </p>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="min-w-0">
          {view === "composer" && (
            <div className={`${card} p-4 sm:p-6`}>
              {error && (
                <div role="alert" className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-100">
                  <p className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </p>
                  {phase === "failed" &&
                    (file ? (
                      <button type="button" onClick={start} className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-xl bg-rose-600 px-3 text-xs font-bold text-white transition hover:bg-rose-700">
                        <RotateCcw className="h-3.5 w-3.5" />
                        {T.retry}
                      </button>
                    ) : job ? (
                      <p className="mt-2 text-xs opacity-80">{T.pickAgain}</p>
                    ) : null)}
                </div>
              )}
              <label
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-4 py-9 text-center transition-colors ${
                  dragging
                    ? "border-violet-500 bg-violet-50 dark:bg-violet-500/10"
                    : "border-slate-300 hover:border-violet-400 hover:bg-violet-50/60 dark:border-white/15 dark:hover:border-violet-400/60 dark:hover:bg-white/5"
                }`}
              >
                <input
                  type="file"
                  accept={VOCAL_ACCEPT}
                  className="sr-only"
                  onChange={(event) => {
                    pick(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
                {file ? (
                  <>
                    <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white shadow-lg shadow-violet-500/30">
                      <FileAudio className="h-7 w-7" />
                    </span>
                    <span className="max-w-full truncate text-sm font-bold text-slate-900 dark:text-white">{file.name}</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {formatMegabytes(file.size)} · <span className="font-semibold text-violet-600 dark:text-violet-300">{T.change}</span>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300">
                      <UploadCloud className="h-7 w-7" />
                    </span>
                    <span className="text-base font-bold text-slate-900 dark:text-white">{T.drop}</span>
                    <span className="max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">{T.dropHint}</span>
                  </>
                )}
              </label>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">{T.kind}</p>
                  <div role="radiogroup" aria-label={T.kind} className="grid grid-cols-3 gap-1.5 rounded-2xl bg-slate-100 p-1 dark:bg-white/5">
                    {VOCAL_KINDS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={kind === item.id}
                        onClick={() => setKind(item.id)}
                        className={`h-9 rounded-xl text-sm font-bold transition ${
                          kind === item.id ? "bg-white text-violet-700 shadow-sm dark:bg-slate-800 dark:text-violet-200" : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                        }`}
                      >
                        {fr ? item.fr : item.en}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="block">
                  <span className="mb-2 block text-xs font-bold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">{T.topic}</span>
                  <input
                    value={topic}
                    onChange={(event) => setTopic(event.target.value)}
                    maxLength={120}
                    placeholder={T.topicPlaceholder}
                    className="h-11 w-full rounded-2xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-slate-950/40 dark:text-white"
                  />
                </label>
              </div>

              <button
                type="button"
                onClick={start}
                disabled={!file}
                className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-fuchsia-600 text-sm font-bold text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Wand2 className="h-4 w-4" />
                {T.start}
              </button>
              <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-[11px] text-slate-500 dark:text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                {T.guard}
              </p>
            </div>
          )}

          {view === "progress" && (
            <div className={`${card} p-5 sm:p-7`}>
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white shadow-lg shadow-violet-500/30">
                  <Sparkles className="h-6 w-6 animate-pulse" />
                </span>
                <div className="min-w-0">
                  <p className="text-base font-extrabold text-slate-900 dark:text-white">{T.working}</p>
                  <p className="truncate text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    {file?.name ?? job?.fileName ?? ""} · {formatClock(elapsed)}
                  </p>
                </div>
              </div>
              <ol className="mt-6 space-y-4">
                {T.steps.map(([label, detail], index) => {
                  const state = index < step ? "done" : index === step ? "active" : "todo";
                  return (
                    <li key={label} className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          state === "done"
                            ? "bg-emerald-500 text-white"
                            : state === "active"
                              ? "bg-violet-600 text-white shadow-lg shadow-violet-500/30"
                              : "bg-slate-100 text-slate-400 dark:bg-white/5 dark:text-slate-500"
                        }`}
                      >
                        {state === "done" ? <Check className="h-4 w-4" /> : state === "active" ? <Loader2 className="h-4 w-4 animate-spin" /> : index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-bold ${state === "todo" ? "text-slate-400 dark:text-slate-500" : "text-slate-900 dark:text-white"}`}>{label}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{detail}</p>
                        {index === 1 && state === "active" && (
                          <div className="mt-2 flex items-center gap-2">
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                              <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-[width] duration-500" style={{ width: `${Math.round(progress * 100)}%` }} />
                            </div>
                            <span className="w-10 text-end text-xs font-bold tabular-nums text-violet-700 dark:text-violet-300">{Math.round(progress * 100)}%</span>
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
              <p className="mt-6 rounded-2xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600 dark:bg-white/5 dark:text-slate-400">{T.leave}</p>
              {job?.resultMd && (
                <div className="mt-6">
                  <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-violet-600 dark:text-violet-300">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-fuchsia-500" />
                    {T.live}
                  </p>
                  <div className="max-h-[460px] overflow-y-auto rounded-2xl border border-slate-200 p-4 dark:border-white/10 sm:p-6">
                    <VocalMarkdown markdown={job.resultMd} />
                  </div>
                </div>
              )}
            </div>
          )}

          {view === "result" && job && (
            <article className={`${card} overflow-hidden`}>
              <div className="flex flex-col gap-3 border-b border-slate-100 bg-gradient-to-r from-violet-50 via-white to-fuchsia-50 px-4 py-4 dark:border-white/10 dark:from-violet-500/10 dark:via-transparent dark:to-fuchsia-500/10 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-600 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {T.ready} · {kindLabel(job.kind)}
                    {job.sourceSeconds ? ` · ${Math.round(job.sourceSeconds / 60)} min` : ""}
                  </p>
                  <p className="mt-1 truncate text-sm font-bold text-slate-900 dark:text-white">{job.title || job.fileName}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    href={`/dashboard/vocal-print/${job.id}?auto=1`}
                    target="_blank"
                    rel="noopener"
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white shadow-lg shadow-slate-900/20 transition hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100"
                  >
                    <FileDown className="h-4 w-4" />
                    {T.pdf}
                  </Link>
                  <button type="button" onClick={copy} className={ghostButton}>
                    {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                    {copied ? T.copied : T.copy}
                  </button>
                  <button type="button" onClick={reset} className={ghostButton}>
                    <Mic className="h-4 w-4" />
                    {T.again}
                  </button>
                </div>
              </div>
              {notice && (
                <p className="border-b border-emerald-100 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 dark:border-emerald-400/10 dark:bg-emerald-500/10 dark:text-emerald-200 sm:px-6">{notice}</p>
              )}
              <div className="px-4 py-6 sm:px-8 sm:py-8">
                <VocalMarkdown markdown={job.resultMd ?? ""} />
              </div>
            </article>
          )}
        </section>

        <aside className="space-y-4">
          <div className={`${card} p-4`}>
            <p className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
              <History className="h-4 w-4 text-violet-500" />
              {T.history}
            </p>
            {jobs.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{T.noHistory}</p>
            ) : (
              <ul className="mt-3 space-y-1">
                {jobs.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => void open(item.id)}
                      disabled={busy}
                      className={`w-full rounded-2xl px-3 py-2.5 text-start transition hover:bg-slate-50 disabled:opacity-60 dark:hover:bg-white/5 ${job?.id === item.id ? "bg-violet-50 dark:bg-violet-500/10" : ""}`}
                    >
                      <span className="block truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{item.title || item.fileName || "Vocal"}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[item.status]}`} />
                        {T.status[item.status]} · {formatWhen(item.createdAt, fr, true)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-3xl border border-slate-200 bg-gradient-to-br from-white to-violet-50/70 p-4 dark:border-white/10 dark:from-slate-900/70 dark:to-violet-500/5">
            <p className="text-sm font-extrabold text-slate-900 dark:text-white">{T.howTitle}</p>
            <ul className="mt-2 space-y-2">
              {T.how.map((line) => (
                <li key={line} className="flex gap-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-500" />
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
