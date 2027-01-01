"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CalendarCheck, Check, CheckCircle2, Clock3, Copy, ImageUp, Loader2, Lock, RefreshCw, Send, Smartphone, XCircle } from "lucide-react";
import { CyberPanel, ParticleBurst } from "@/components/cyber/primitives";
import { ACTIVATION_PLAN_LABELS } from "@/lib/activation-codes";
import {
  BARIDIMOB_PLAN_IDS,
  BARIDIMOB_RIP,
  baridiPlanAmount,
  formatRip,
  normalizeReference,
  type BaridiConfigResponse,
  type BaridiPlanId,
  type BaridiSubmissionView,
} from "@/lib/baridimob";
import { prepareReceipt } from "@/lib/baridimob-client";
import { BILLING_CYCLES, formatDZD } from "@/lib/pricing";
import { useLanguage } from "@/providers/LanguageProvider";
import { cn } from "@/lib/utils";

/**
 * « Payer par BaridiMob » (billing page): the student picks a plan, copies
 * the official RIP in one click, transfers the exact amount from the
 * BaridiMob app and uploads the receipt (app/api/billing/baridimob). The
 * MedArt AI team activates the plan from the admin console; this card
 * follows the receipt (a light check every minute while it waits, visible tab
 * only) and confirms the activation. Hidden until the feature is set up.
 */

const POLL_MS = 60_000;
const MAX_CHECKS = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Bigger than any screenshot: a photo up to this size is still shrunk by the browser before it is sent. */
const MAX_PICK_BYTES = 25 * 1024 * 1024;

type Lang = "fr" | "en";
type ErrorKey =
  | "auth"
  | "file"
  | "name"
  | "reference"
  | "size"
  | "format"
  | "dimensions"
  | "pending"
  | "processing"
  | "locked"
  | "unavailable"
  | "network"
  | "unreadable"
  | "server";

const TEXT = {
  fr: {
    kicker: "Virement BaridiMob",
    title: "Payer par BaridiMob",
    subtitle: "Vire le montant depuis l'application BaridiMob (Algérie Poste), envoie ton reçu : l'équipe MedArt AI active ton abonnement.",
    step1: "Choisis ta formule",
    step2: "Vire le montant exact à ce RIP",
    step3: "Envoie ton reçu",
    ripLabel: "RIP BaridiMob officiel · MedArt AI",
    copy: "Copier le RIP",
    copied: "RIP copié !",
    copyFailed: "Copie impossible : appuie longuement sur le RIP pour le sélectionner.",
    exact: "20 chiffres copiés exactement :",
    holder: "Titulaire",
    amount: "Montant exact à virer",
    howTo: ["Ouvre BaridiMob → « Virement ».", "Colle le RIP et saisis exactement {amount}.", "Valide, puis fais une capture d'écran du reçu."],
    firstName: "Prénom",
    lastName: "Nom",
    reference: "Référence de l'opération",
    optional: "facultatif",
    referenceHint: "Le n° de transaction indiqué sur ton reçu : il accélère la vérification.",
    dropTitle: "Téléversez votre reçu de paiement",
    dropAlt: "Upload your payment receipt",
    dropHint: "Capture d'écran du reçu BaridiMob (PNG ou JPG) — une photo lourde est allégée automatiquement.",
    dropHere: "Dépose ton reçu ici",
    previewAlt: "Aperçu de ton reçu",
    change: "Changer",
    submit: "Envoyer mon reçu",
    preparing: "Préparation de l'image…",
    sending: "Envoi sécurisé…",
    privacy: "Aucun autre étudiant ne voit ton reçu : l'équipe MedArt AI le vérifie, et Google (Gemini) en lit le montant et la référence.",
    privacyLink: "Confidentialité",
    sentTitle: "Reçu bien envoyé !",
    sentDetail: "Merci ! L'équipe MedArt AI vérifie ton virement. Tu recevras un e-mail dès que ton abonnement sera activé — inutile de renvoyer ton reçu.",
    pendingTitle: "Reçu en cours de vérification",
    pendingDetail: "L'équipe MedArt AI vérifie ton virement. Cette carte se met à jour toute seule et un e-mail te confirmera l'activation.",
    processingTitle: "Activation en cours…",
    sentOn: "Envoyé le",
    replace: "Remplacer mon reçu",
    replaceNote: "Ton nouveau reçu remplacera celui en attente.",
    cancel: "Annuler",
    activatedTitle: "Abonnement activé par l'équipe MedArt AI",
    activatedUntil: "Accès complet jusqu'au",
    newPeriod: "Payer une nouvelle période",
    rejectedTitle: "Reçu non validé",
    rejectedDetail: "Vérifie le RIP et le montant, puis envoie un nouveau reçu ci-dessous.",
    reason: "Motif",
    errors: {
      auth: ["Session expirée", "Reconnecte-toi, puis renvoie ton reçu."],
      file: ["Ajoute ton reçu", "Choisis la capture d'écran du reçu BaridiMob."],
      name: ["Prénom et nom requis", "Ils permettent à l'équipe de retrouver ton virement."],
      reference: ["Référence à corriger", "4 à 40 lettres ou chiffres — corrige-la ou laisse le champ vide."],
      size: ["Image trop lourde", "Envoie une capture d'écran plutôt qu'une photo."],
      format: ["Format non reconnu", "Envoie une capture d'écran PNG ou JPG de ton reçu."],
      dimensions: ["Image illisible", "La capture est trop petite : refais-la en plein écran."],
      pending: ["Un reçu est déjà en attente", "Tu peux le remplacer si tu t'es trompé d'image."],
      processing: ["Activation en cours", "L'équipe active ton abonnement : patiente un instant."],
      locked: ["Trop d'envois", "Réessaie dans quelques minutes."],
      unavailable: ["Paiement BaridiMob indisponible", "Réessaie plus tard, ou paie par carte Edahabia / CIB."],
      network: ["Envoi interrompu", "Vérifie ta connexion, puis réessaie."],
      unreadable: ["Image illisible", "Ton navigateur ne peut pas lire ce fichier : envoie une capture d'écran PNG ou JPG."],
      server: ["Envoi impossible", "Un souci technique est survenu : réessaie dans un instant."],
    } as Record<ErrorKey, [string, string]>,
    short: { individual_monthly: "1 Mois", individual_quad: "4 Mois", individual_annual: BILLING_CYCLES[2].label.fr } as Record<BaridiPlanId, string>,
  },
  en: {
    kicker: "BaridiMob transfer",
    title: "Pay with BaridiMob",
    subtitle: "Transfer the amount from the BaridiMob app (Algérie Poste), send your receipt: the MedArt AI team activates your subscription.",
    step1: "Choose your plan",
    step2: "Transfer the exact amount to this RIP",
    step3: "Send your receipt",
    ripLabel: "Official MedArt AI BaridiMob RIP",
    copy: "Copy RIP",
    copied: "RIP copied!",
    copyFailed: "Copy failed: long-press the RIP to select it.",
    exact: "The exact 20 digits copied:",
    holder: "Account holder",
    amount: "Exact amount to transfer",
    howTo: ["Open BaridiMob → “Virement” (transfer).", "Paste the RIP and enter exactly {amount}.", "Confirm, then take a screenshot of the receipt."],
    firstName: "First name",
    lastName: "Last name",
    reference: "Transaction reference",
    optional: "optional",
    referenceHint: "The transaction number shown on your receipt: it speeds up the check.",
    dropTitle: "Upload your payment receipt",
    dropAlt: "Téléversez votre reçu de paiement",
    dropHint: "Screenshot of the BaridiMob receipt (PNG or JPG) — a heavy photo is shrunk automatically.",
    dropHere: "Drop your receipt here",
    previewAlt: "Preview of your receipt",
    change: "Change",
    submit: "Send my receipt",
    preparing: "Preparing the image…",
    sending: "Sending securely…",
    privacy: "No other student sees your receipt: the MedArt AI team checks it, and Google (Gemini) reads its amount and reference.",
    privacyLink: "Privacy",
    sentTitle: "Receipt received!",
    sentDetail: "Thank you! The MedArt AI team is checking your transfer. You will get an e-mail as soon as your subscription is activated — no need to send it again.",
    pendingTitle: "Receipt being checked",
    pendingDetail: "The MedArt AI team is checking your transfer. This card updates by itself and an e-mail will confirm the activation.",
    processingTitle: "Activating…",
    sentOn: "Sent on",
    replace: "Replace my receipt",
    replaceNote: "Your new receipt will replace the pending one.",
    cancel: "Cancel",
    activatedTitle: "Subscription activated by the MedArt AI team",
    activatedUntil: "Full access until",
    newPeriod: "Pay for a new period",
    rejectedTitle: "Receipt not approved",
    rejectedDetail: "Check the RIP and the amount, then send a new receipt below.",
    reason: "Reason",
    errors: {
      auth: ["Session expired", "Sign in again, then send your receipt."],
      file: ["Add your receipt", "Choose the screenshot of your BaridiMob receipt."],
      name: ["First and last name required", "They help the team match your transfer."],
      reference: ["Check the reference", "4 to 40 letters or digits — fix it or leave the field empty."],
      size: ["Image too large", "Send a screenshot rather than a photo."],
      format: ["Unknown format", "Send a PNG or JPG screenshot of your receipt."],
      dimensions: ["Unreadable image", "The screenshot is too small: take it full screen."],
      pending: ["A receipt is already pending", "You can replace it if you picked the wrong image."],
      processing: ["Activation in progress", "The team is activating your subscription: wait a moment."],
      locked: ["Too many attempts", "Try again in a few minutes."],
      unavailable: ["BaridiMob payment unavailable", "Try again later, or pay by Edahabia / CIB card."],
      network: ["Upload interrupted", "Check your connection, then try again."],
      unreadable: ["Unreadable image", "Your browser cannot read this file: send a PNG or JPG screenshot."],
      server: ["Upload failed", "A technical problem occurred: try again in a moment."],
    } as Record<ErrorKey, [string, string]>,
    short: { individual_monthly: "1 month", individual_quad: "4 months", individual_annual: BILLING_CYCLES[2].label.en } as Record<BaridiPlanId, string>,
  },
};

const ERROR_KEYS: ErrorKey[] = ["auth", "file", "name", "reference", "size", "format", "dimensions", "pending", "processing", "locked", "unavailable", "network", "unreadable", "server"];

function errorKeyOf(status: number, reason: unknown): ErrorKey {
  if (status === 401) return "auth";
  if (reason === "missing") return "unavailable";
  if (reason === "plan" || reason === "origin" || reason === "storage") return "server";
  return typeof reason === "string" && (ERROR_KEYS as string[]).includes(reason) ? (reason as ErrorKey) : "server";
}

function formatDate(iso: string | null, lang: Lang, withTime = false): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(lang === "en" ? "en-GB" : "fr-FR", withTime ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "long", year: "numeric" });
}

function sizeLabel(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`;
}

function isWaiting(view: BaridiSubmissionView | null): boolean {
  return view?.status === "pending" || view?.status === "processing";
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="flex items-center gap-2 text-sm font-black text-white">
        <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-amber-200 to-yellow-500 text-[11px] font-black text-slate-950 shadow-[0_0_14px_rgba(251,191,36,0.45)]">
          {n}
        </span>
        {title}
      </h3>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function BaridiMobPanel({ onActivated, onAvailable }: { onActivated?: () => unknown; onAvailable?: (available: boolean) => void }) {
  const { language } = useLanguage();
  const lang: Lang = language === "en" ? "en" : "fr";
  const t = TEXT[lang];

  const [config, setConfig] = useState<BaridiConfigResponse | null>(null);
  const [latest, setLatest] = useState<BaridiSubmissionView | null>(null);
  const [plan, setPlan] = useState<BaridiPlanId>("individual_monthly");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [previewBroken, setPreviewBroken] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [phase, setPhase] = useState<"idle" | "preparing" | "sending">("idle");
  const [notice, setNotice] = useState<ErrorKey | null>(null);
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [justSent, setJustSent] = useState(false);
  const [activatedNow, setActivatedNow] = useState(false);
  const [newPeriod, setNewPeriod] = useState(false);
  const [burst, setBurst] = useState(0);

  const prefilled = useRef(false);
  const copyTimer = useRef<number | undefined>(undefined);
  const onActivatedRef = useRef(onActivated);
  const onAvailableRef = useRef(onAvailable);
  useEffect(() => {
    onActivatedRef.current = onActivated;
    onAvailableRef.current = onAvailable;
  });

  const load = useCallback(async (): Promise<BaridiConfigResponse | null> => {
    try {
      const response = await fetch("/api/billing/baridimob", { cache: "no-store", credentials: "same-origin" });
      if (!response.ok) return null;
      return (await response.json()) as BaridiConfigResponse;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void load().then((json) => {
      if (!alive) return;
      const available = Boolean(json?.success && json.available);
      setConfig(available && json ? json : { success: false, available: false });
      onAvailableRef.current?.(available);
      if (!available || !json) return;
      const view = json.latest ?? null;
      setLatest(view);
      if (view && view.status !== "activated") setPlan(view.plan);
      if (!prefilled.current && json.prefill) {
        prefilled.current = true;
        setFirstName(json.prefill.firstName);
        setLastName(json.prefill.lastName);
      }
    });
    return () => {
      alive = false;
    };
  }, [load]);

  // The direct link to this form (a refusal's e-mail or notification): the panel only exists once its settings are in, after the browser looked for the anchor.
  const available = config?.available === true;
  useEffect(() => {
    if (available && window.location.hash === "#payer-baridimob") document.getElementById("payer-baridimob")?.scrollIntoView();
  }, [available]);

  // While a receipt waits: one light check a minute, only while the tab is visible, at most 20.
  const waiting = isWaiting(latest);
  const latestId = latest?.id ?? null;
  useEffect(() => {
    if (!waiting) return;
    let checks = 0;
    let timer = 0;
    let stopped = false;
    const schedule = () => {
      timer = window.setTimeout(() => void tick(), POLL_MS);
    };
    const tick = async () => {
      if (stopped) return;
      if (document.visibilityState !== "visible") return schedule();
      checks += 1;
      const json = await load();
      if (stopped) return;
      const next = json?.success && json.available ? json.latest ?? null : null;
      if (next) {
        setLatest(next);
        if (next.status === "activated") {
          setActivatedNow(true);
          setJustSent(false);
          setBurst((n) => n + 1);
          void Promise.resolve(onActivatedRef.current?.()).catch(() => undefined);
          return;
        }
        if (!isWaiting(next)) return;
      }
      if (checks < MAX_CHECKS) schedule();
    };
    schedule();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [waiting, latestId, load]);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  if (!config?.available) return null;

  const rip = config.account?.rip || BARIDIMOB_RIP;
  const holder = config.account?.holder ?? null;
  const amount = baridiPlanAmount(plan);
  const recentlyActivated =
    latest?.status === "activated" && (activatedNow || (latest.reviewedAt !== null && Date.now() - Date.parse(latest.reviewedAt) < 14 * DAY_MS));
  const formVisible = waiting ? replacing : recentlyActivated ? newPeriod : true;
  const busy = phase !== "idle";

  async function copyRip() {
    let ok = false;
    try {
      await navigator.clipboard.writeText(rip);
      ok = true;
    } catch {
      try {
        const area = document.createElement("textarea");
        area.value = rip;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        // iPhone: select() alone selects nothing in a read-only field.
        area.setSelectionRange(0, rip.length);
        ok = document.execCommand("copy");
        area.remove();
      } catch {
        ok = false;
      }
    }
    setCopied(ok ? "ok" : "fail");
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(null), ok ? 2200 : 5000);
  }

  function pickFile(next: File | null | undefined) {
    setNotice(null);
    if (!next) return;
    const looksLikeImage = next.type.startsWith("image/") || /\.(png|jpe?g|webp|heic|heif)$/i.test(next.name);
    if (!looksLikeImage) return setNotice("format");
    if (next.size > MAX_PICK_BYTES) return setNotice("size");
    setPreviewBroken(false);
    setFile(next);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (!busy) pickFile(event.dataTransfer.files?.[0]);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setNotice(null);
    const first = firstName.trim();
    const last = lastName.trim();
    if (!first || !last) return setNotice("name");
    const typed = reference.trim();
    const normalized = typed ? normalizeReference(typed) : null;
    if (typed && !normalized) return setNotice("reference");
    if (!file) return setNotice("file");

    setPhase("preparing");
    let prepared: Awaited<ReturnType<typeof prepareReceipt>>;
    try {
      prepared = await prepareReceipt(file);
    } catch (error) {
      setPhase("idle");
      return setNotice(error instanceof Error && error.message === "too_large" ? "size" : "unreadable");
    }

    setPhase("sending");
    const form = new FormData();
    form.append("receipt", prepared.blob, prepared.recompressed ? "recu.jpg" : "recu");
    form.append("plan", plan);
    form.append("firstName", first);
    form.append("lastName", last);
    if (normalized) form.append("reference", normalized);
    if (prepared.recompressed) form.append("recompressed", "1");
    if (replacing) form.append("replace", "1");
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 60_000);
    try {
      const response = await fetch("/api/billing/baridimob", { method: "POST", body: form, credentials: "same-origin", signal: controller.signal });
      const json = (await response.json().catch(() => null)) as { success?: boolean; reason?: unknown; submission?: BaridiSubmissionView } | null;
      if (response.ok && json?.success && json.submission) {
        setLatest(json.submission);
        setJustSent(true);
        setReplacing(false);
        setNewPeriod(false);
        setActivatedNow(false);
        setFile(null);
        setReference("");
        setBurst((n) => n + 1);
        return;
      }
      const key = errorKeyOf(response.status, json?.reason);
      setNotice(key);
      if (key === "pending" || key === "processing") {
        const fresh = await load();
        if (fresh?.latest) setLatest(fresh.latest);
      }
    } catch {
      setNotice("network");
    } finally {
      window.clearTimeout(timer);
      setPhase("idle");
    }
  }

  const statusCard = (() => {
    if (!latest) return null;
    if (waiting) {
      const processing = latest.status === "processing";
      return (
        <motion.div
          key={`wait-${latest.id}`}
          role="status"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          className="relative mt-5 flex flex-col gap-4 rounded-2xl border border-amber-300/30 bg-amber-400/[0.07] p-4 sm:flex-row sm:items-center"
        >
          <div
            className={cn(
              "relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border",
              justSent ? "border-emerald-400/40 bg-emerald-500/15 shadow-[0_0_32px_rgba(16,185,129,0.35)]" : "border-amber-300/40 bg-amber-400/15"
            )}
          >
            {justSent ? <CheckCircle2 className="h-7 w-7 text-emerald-300" /> : processing ? <Loader2 className="h-7 w-7 animate-spin text-amber-200" /> : <Clock3 className="h-7 w-7 text-amber-200" />}
            <ParticleBurst nonce={justSent ? burst : 0} color="rgb(52 211 153)" count={14} />
          </div>
          <div className="min-w-0 flex-1">
            <p className={cn("text-[11px] font-black uppercase tracking-[0.2em]", justSent ? "text-emerald-300" : "text-amber-200")}>
              {justSent ? t.sentTitle : processing ? t.processingTitle : t.pendingTitle}
            </p>
            <p className="mt-1 text-sm text-slate-200">{justSent ? t.sentDetail : t.pendingDetail}</p>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="rounded-lg border border-amber-300/30 bg-amber-400/10 px-2 py-0.5 font-bold text-amber-100">
                {formatDZD(latest.amount)} · {t.short[latest.plan]}
              </span>
              <span>
                {t.sentOn} {formatDate(latest.createdAt, lang, true)}
              </span>
            </p>
          </div>
          {latest.status === "pending" && !replacing && (
            <button
              type="button"
              onClick={() => {
                setReplacing(true);
                setJustSent(false);
                setNotice(null);
              }}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/15 px-4 py-2 text-xs font-bold text-slate-200 transition hover:bg-white/10"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t.replace}
            </button>
          )}
        </motion.div>
      );
    }
    if (recentlyActivated) {
      const activePlan = latest.activatedPlan ?? latest.plan;
      return (
        <motion.div
          key={`done-${latest.id}`}
          role="status"
          initial={{ opacity: 0, y: 10, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8 }}
          className="relative mt-5 flex flex-col items-center gap-4 rounded-2xl border border-emerald-400/30 bg-emerald-500/[0.07] p-4 text-center sm:flex-row sm:text-left"
        >
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/40 bg-emerald-500/15 shadow-[0_0_32px_rgba(16,185,129,0.35)]">
            <CheckCircle2 className="h-7 w-7 text-emerald-300" />
            <ParticleBurst nonce={activatedNow ? burst : 0} color="rgb(52 211 153)" count={16} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-black uppercase tracking-[0.2em] text-emerald-300">{t.activatedTitle}</p>
            <p className="mt-1 text-lg font-black text-white">{ACTIVATION_PLAN_LABELS[activePlan][lang]}</p>
            {latest.periodEnd && (
              <p className="mt-1 inline-flex flex-wrap items-center justify-center gap-1.5 text-sm text-slate-300 sm:justify-start">
                <CalendarCheck className="h-4 w-4 text-emerald-300" />
                {t.activatedUntil} <strong className="text-white">{formatDate(latest.periodEnd, lang)}</strong>
              </p>
            )}
          </div>
          {!newPeriod && (
            <button
              type="button"
              onClick={() => setNewPeriod(true)}
              className="shrink-0 rounded-xl border border-white/15 px-4 py-2 text-xs font-bold text-slate-200 transition hover:bg-white/10"
            >
              {t.newPeriod}
            </button>
          )}
        </motion.div>
      );
    }
    if (latest.status === "rejected") {
      return (
        <motion.div
          key={`rejected-${latest.id}`}
          role="status"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          className="relative mt-5 flex items-start gap-3 rounded-2xl border border-rose-400/30 bg-rose-500/[0.08] p-4"
        >
          <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" />
          <div className="min-w-0">
            <p className="text-sm font-black text-rose-100">{t.rejectedTitle}</p>
            {latest.rejectReason && (
              <p className="mt-1 text-sm text-rose-100">
                <span className="font-bold">{t.reason} :</span> {latest.rejectReason}
              </p>
            )}
            <p className="mt-1 text-xs text-rose-200">{t.rejectedDetail}</p>
          </div>
        </motion.div>
      );
    }
    return null;
  })();

  const error = notice ? t.errors[notice] : null;

  return (
    <CyberPanel id="payer-baridimob" accent="amber" className="relative mt-6 scroll-mt-24 overflow-hidden p-5 sm:p-6">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-60 w-60 rounded-full bg-amber-400/15 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-28 -left-20 h-60 w-60 rounded-full bg-sky-500/10 blur-3xl" />

      <div className="relative flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-300/40 bg-amber-400/15 shadow-[0_0_24px_rgba(251,191,36,0.35)]">
          <Smartphone className="h-5 w-5 text-amber-200" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="cyber-kicker">{t.kicker}</p>
          <h2 className="mt-0.5 text-base font-black text-white sm:text-lg">{t.title}</h2>
          <p className="mt-0.5 text-xs text-slate-400">{t.subtitle}</p>
        </div>
        <span className="hidden h-8 shrink-0 items-center rounded-lg bg-gradient-to-br from-yellow-300 to-amber-500 px-3 text-[11px] font-black tracking-wide text-slate-950 shadow-[0_0_16px_rgba(251,191,36,0.35)] sm:inline-flex">
          BARIDIMOB
        </span>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {statusCard}
      </AnimatePresence>

      {formVisible && (
        <form noValidate onSubmit={(event) => void submit(event)} className="relative mt-5 grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <Step n={1} title={t.step1}>
              <div role="radiogroup" aria-label={t.step1} className="grid grid-cols-3 gap-2">
                {BARIDIMOB_PLAN_IDS.map((id) => {
                  const selected = id === plan;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setPlan(id)}
                      className={cn(
                        "flex flex-col items-center rounded-2xl border px-2 py-3 text-center transition",
                        selected
                          ? "border-amber-300/70 bg-amber-400/15 shadow-[0_0_22px_rgba(251,191,36,0.25)]"
                          : "border-white/10 bg-slate-950/50 hover:border-amber-300/40 hover:bg-white/[0.04]"
                      )}
                    >
                      <span className={cn("text-sm font-black tabular-nums sm:text-base", selected ? "text-amber-100" : "text-white")}>{formatDZD(baridiPlanAmount(id))}</span>
                      <span className={cn("mt-0.5 text-[11px] font-bold", selected ? "text-amber-200" : "text-slate-400")}>{t.short[id]}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-slate-400">{ACTIVATION_PLAN_LABELS[plan][lang]}</p>
            </Step>

            <Step n={2} title={t.step2}>
              <div className="rounded-2xl border border-amber-300/25 bg-slate-950/70 p-4">
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-200">{t.ripLabel}</p>
                <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="select-all break-all font-mono text-lg font-black tracking-[0.06em] text-white sm:text-xl" translate="no">
                    {formatRip(rip)}
                  </p>
                  <button
                    type="button"
                    onClick={() => void copyRip()}
                    aria-live="polite"
                    className={cn(
                      "inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-sm font-black transition active:scale-[0.98]",
                      copied === "ok"
                        ? "bg-emerald-400 text-slate-950 shadow-[0_0_24px_rgba(52,211,153,0.45)]"
                        : "bg-gradient-to-r from-yellow-300 to-amber-400 text-slate-950 shadow-[0_0_24px_rgba(251,191,36,0.35)] hover:brightness-110"
                    )}
                  >
                    {copied === "ok" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    {copied === "ok" ? t.copied : t.copy}
                  </button>
                </div>
                <p className="mt-2 text-[11px] text-slate-400">
                  {t.exact}{" "}
                  <span className="select-all font-mono font-bold text-slate-300" translate="no">
                    {rip}
                  </span>
                </p>
                {copied === "fail" && <p className="mt-1 text-[11px] font-semibold text-amber-200">{t.copyFailed}</p>}
                {holder && (
                  <p className="mt-1 text-[11px] text-slate-400">
                    {t.holder} : <span className="font-bold text-slate-200">{holder}</span>
                  </p>
                )}
                <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-amber-300/20 bg-amber-400/10 px-3 py-2">
                  <span className="text-xs font-semibold text-amber-200">{t.amount}</span>
                  <span className="text-base font-black tabular-nums text-amber-100">{formatDZD(amount)}</span>
                </div>
              </div>
              <ol className="mt-3 space-y-1.5 text-xs text-slate-300">
                {t.howTo.map((line, index) => (
                  <li key={line} className="flex gap-2">
                    <span className="font-black text-amber-200">{index + 1}.</span>
                    <span>{line.replace("{amount}", formatDZD(amount))}</span>
                  </li>
                ))}
              </ol>
            </Step>
          </div>

          <Step n={3} title={t.step3}>
            {replacing && (
              <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-amber-300/25 bg-amber-400/10 px-3 py-2 text-xs text-amber-100">
                <span>{t.replaceNote}</span>
                <button type="button" onClick={() => setReplacing(false)} className="shrink-0 font-bold underline-offset-2 hover:underline">
                  {t.cancel}
                </button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] font-bold text-slate-400">{t.firstName}</span>
                <input
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value.slice(0, 80))}
                  autoComplete="given-name"
                  className="mt-1 h-11 w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 text-sm text-white placeholder:text-slate-600 focus:border-amber-300/60 focus:outline-none focus:ring-2 focus:ring-amber-400/25"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-bold text-slate-400">{t.lastName}</span>
                <input
                  value={lastName}
                  onChange={(event) => setLastName(event.target.value.slice(0, 80))}
                  autoComplete="family-name"
                  className="mt-1 h-11 w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 text-sm text-white placeholder:text-slate-600 focus:border-amber-300/60 focus:outline-none focus:ring-2 focus:ring-amber-400/25"
                />
              </label>
            </div>
            <label className="mt-2 block">
              <span className="text-[11px] font-bold text-slate-400">
                {t.reference} <span className="font-normal text-slate-400">({t.optional})</span>
              </span>
              <input
                value={reference}
                onChange={(event) => setReference(event.target.value.slice(0, 60))}
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                className="mt-1 h-11 w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 font-mono text-sm uppercase text-white focus:border-amber-300/60 focus:outline-none focus:ring-2 focus:ring-amber-400/25"
              />
              <span className="mt-1 block text-[11px] text-slate-400">{t.referenceHint}</span>
            </label>

            <div
              onDragOver={(event) => {
                event.preventDefault();
                if (!busy) setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn(
                "relative mt-3 rounded-2xl border-2 border-dashed p-3 transition",
                dragging ? "border-amber-300 bg-amber-400/10" : file ? "border-emerald-400/40 bg-emerald-500/[0.06]" : "border-white/15 bg-slate-950/50 hover:border-amber-300/50"
              )}
            >
              <input
                id="baridimob-receipt"
                type="file"
                accept="image/*"
                disabled={busy}
                className="sr-only"
                onChange={(event) => {
                  pickFile(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              {file ? (
                <div className="flex items-center gap-3">
                  {preview && !previewBroken ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a local preview (blob: URL) of the student's own file, never sent anywhere by this tag
                    <img src={preview} alt={t.previewAlt} onError={() => setPreviewBroken(true)} className="h-20 w-14 shrink-0 rounded-lg object-cover object-top ring-1 ring-white/15" />
                  ) : (
                    <div className="flex h-20 w-14 shrink-0 items-center justify-center rounded-lg bg-white/5 ring-1 ring-white/15">
                      <ImageUp className="h-5 w-5 text-slate-400" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-white">{file.name || t.previewAlt}</p>
                    <p className="text-xs text-slate-400">{sizeLabel(file.size)}</p>
                  </div>
                  <label htmlFor="baridimob-receipt" className="shrink-0 cursor-pointer rounded-xl border border-white/15 px-3 py-2 text-xs font-bold text-slate-200 transition hover:bg-white/10">
                    {t.change}
                  </label>
                </div>
              ) : (
                <label htmlFor="baridimob-receipt" className="flex cursor-pointer flex-col items-center gap-1.5 px-2 py-5 text-center">
                  <span className="mb-1 flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-300/40 bg-amber-400/10">
                    <ImageUp className="h-6 w-6 text-amber-200" />
                  </span>
                  <span className="text-sm font-black text-white">{dragging ? t.dropHere : t.dropTitle}</span>
                  <span className="text-[11px] font-semibold text-slate-400">{t.dropAlt}</span>
                  <span className="text-[11px] text-slate-400">{t.dropHint}</span>
                </label>
              )}
            </div>

            <AnimatePresence initial={false}>
              {error && (
                <motion.div
                  key={notice}
                  role="alert"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  className="mt-3 flex items-start gap-3 rounded-2xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-100"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-bold">{error[0]}</p>
                    <p className="mt-0.5 text-xs opacity-90">{error[1]}</p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <button
              type="submit"
              disabled={busy}
              className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-yellow-300 via-amber-400 to-orange-400 px-6 text-sm font-black text-slate-950 shadow-[0_0_30px_rgba(251,191,36,0.35)] transition enabled:hover:brightness-110 enabled:active:scale-[0.99] disabled:cursor-wait disabled:opacity-70"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {phase === "preparing" ? t.preparing : phase === "sending" ? t.sending : `${t.submit} · ${formatDZD(amount)}`}
            </button>
            <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-400">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>
                {t.privacy}{" "}
                <a href="/confidentialite" target="_blank" rel="noreferrer" className="underline underline-offset-2">
                  {t.privacyLink}
                </a>
              </span>
            </p>
          </Step>
        </form>
      )}
    </CyberPanel>
  );
}
