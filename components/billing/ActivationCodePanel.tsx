"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CalendarCheck, CheckCircle2, Info, KeyRound, Loader2, ShieldCheck, Sparkles } from "lucide-react";
import { CyberPanel, ParticleBurst } from "@/components/cyber/primitives";
import {
  ACTIVATION_PLAN_LABELS,
  CODE_BODY_LENGTH,
  bodyFromInput,
  codeShape,
  formatActivationCode,
  formatCodeBody,
  isActivationPlanId,
  type ActivationPlanId,
  type CodeShape,
} from "@/lib/activation-codes";
import { isPlanId, PLANS } from "@/lib/pricing";
import { cn } from "@/lib/utils";

/**
 * « Tu as un code d'activation ? » (billing page): the student types or
 * pastes the code bought in cash from a partner. Upper case, dashes and the
 * MED- prefix are handled while typing, the check character catches a
 * mistyped character before anything is sent, and the server activates the
 * plan in a single transaction (app/api/activation/redeem).
 */

interface Notice {
  tone: "error" | "info";
  title: string;
  detail: string;
}

interface Activation {
  plan: ActivationPlanId;
  periodEnd: string;
  extended: boolean;
  months: number | null;
  /** Courses a month of the better plan still running, which the code did not replace. */
  keptCourses: number | null;
}

/** The better plan kept by the server, as its courses a month. */
function keptCoursesOf(json: Record<string, unknown>): number | null {
  return typeof json.keptPlan === "string" && isPlanId(json.keptPlan) ? PLANS[json.keptPlan].coursesPerMonth : null;
}

/** Characters no code contains (0/O, 1/I/L): typed, they are always a misreading. */
const LOOKALIKES = /[01OIL]/;

function longDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

/** Caret position after `count` characters of the body, once the dashes are in. */
function caretAfter(count: number): number {
  return count + Math.floor(Math.max(0, count - 1) / 4);
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n > 1 ? "s" : ""}`;
}

/** Without an answer by then (a stalled mobile connection), the request is dropped, then asked once more. */
const REDEEM_TIMEOUT_MS = 20_000;
const REASK_DELAY_MS = 1500;

interface RedeemReply {
  status: number;
  json: Record<string, unknown> | null;
}

/** One activation request; null when no answer came back (connection cut, timeout): the code may or may not have been activated. */
async function postRedeem(code: string): Promise<RedeemReply | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REDEEM_TIMEOUT_MS);
  try {
    const res = await fetch("/api/activation/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
      cache: "no-store",
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { status: res.status, json };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/** No definite answer: nothing came back, or a server failure: the activation may have gone through just before. */
function outcomeUnknown(reply: RedeemReply | null): boolean {
  return reply === null || (reply.status >= 500 && reply.json?.success !== true);
}

/** The same code can always be tried again: the server never uses it twice, and says so when it is already on this account. */
const RETRY_SAFE = "Il ne peut jamais servir deux fois : s'il a déjà été pris en compte, tu le verras aussitôt.";

const CONNECTION_NOTICE: Notice = { tone: "error", title: "Connexion interrompue", detail: `Vérifie ta connexion, puis réessaie avec le même code. ${RETRY_SAFE}` };

function localNotice(shape: CodeShape, body: string): Notice {
  if (shape === "foreign" && LOOKALIKES.test(body)) {
    return { tone: "error", title: "Ce caractère n'existe pas dans les codes", detail: "Les codes MedArt n'utilisent jamais 0, O, 1, I ni L, pour éviter les confusions : relis ce caractère sur ton ticket." };
  }
  if (shape === "checksum") {
    return { tone: "error", title: "Il y a une faute de frappe", detail: "Ce code n'est pas valide tel quel : un caractère a dû être mal recopié. Compare-les un par un avec ton ticket." };
  }
  if (shape === "foreign") return { tone: "error", title: "Ce code n'a pas le bon format", detail: "Un code MedArt ressemble à MED-XXXX-XXXX-XXXX (lettres et chiffres)." };
  return { tone: "error", title: "Code incomplet", detail: `Il manque ${plural(CODE_BODY_LENGTH - body.length, "caractère")} : un code complet ressemble à MED-XXXX-XXXX-XXXX.` };
}

function serverNotice(status: number, json: Record<string, unknown> | null): Notice {
  const reason = typeof json?.reason === "string" ? json.reason : status === 401 ? "auth" : "server";
  switch (reason) {
    case "invalid": {
      const left = typeof json?.attemptsLeft === "number" ? json.attemptsLeft : null;
      const warning = left !== null && left <= 5 ? ` Encore ${plural(left, "essai")} avant un blocage temporaire.` : "";
      return { tone: "error", title: "Ce code n'existe pas", detail: `Vérifie-le caractère par caractère sur ton ticket.${warning}` };
    }
    case "used":
      return { tone: "error", title: "Ce code a déjà été utilisé", detail: "Chaque code ne sert qu'une seule fois. Si tu viens de l'acheter, retourne voir le commerçant avec ton ticket." };
    case "already_yours": {
      const end = typeof json?.periodEnd === "string" ? longDate(json.periodEnd) : "";
      return { tone: "info", title: "Tu as déjà activé ce code", detail: end ? `Il a prolongé ton abonnement jusqu'au ${end}.` : "Il est déjà appliqué à ton abonnement." };
    }
    case "pack":
      return { tone: "info", title: "Ce ticket est pour un ami de ton groupe", detail: "Tu as déjà activé un ticket de ce pack : chacun sert à une personne différente. Celui-ci reste bon, donne-le à un ami." };
    case "revoked":
      return { tone: "error", title: "Ce code a été désactivé", detail: "Il n'est plus valable. Contacte le commerçant qui te l'a vendu ou le support MedArt." };
    case "locked": {
      const minutes = Math.max(1, Math.ceil((typeof json?.retryAfterSeconds === "number" ? json.retryAfterSeconds : 3600) / 60));
      if (json?.network === true) {
        return { tone: "info", title: "Trop d'essais depuis ce réseau", detail: `Beaucoup de personnes partagent ta connexion, ton compte n'est pas en cause et ton code reste bon. Passe du Wi-Fi à la 4G (ou l'inverse), ou réessaie dans ${plural(minutes, "minute")}.` };
      }
      return { tone: "error", title: "Trop d'essais infructueux", detail: `Par sécurité, l'activation de codes est suspendue sur ton compte : réessaie dans ${plural(minutes, "minute")}.` };
    }
    case "checksum":
      return localNotice("checksum", "");
    case "format":
      return localNotice("foreign", "");
    case "auth":
      return { tone: "error", title: "Ta session a expiré", detail: "Reconnecte-toi, puis saisis à nouveau ton code : il n'a pas été utilisé." };
    default:
      return { tone: "error", title: "Activation momentanément indisponible", detail: `Réessaie dans un instant avec le même code. ${RETRY_SAFE}` };
  }
}

function hintFor(shape: CodeShape, body: string): { text: string; tone: string } {
  switch (shape) {
    case "empty":
      return { text: "12 caractères, sans 0, O, 1, I ni L : majuscules et tirets se mettent tout seuls.", tone: "text-slate-400" };
    case "partial":
      return { text: `Encore ${plural(CODE_BODY_LENGTH - body.length, "caractère")}…`, tone: "text-slate-400" };
    case "valid":
      return { text: "Code complet et valide : il ne reste qu'à l'activer.", tone: "text-emerald-300" };
    case "checksum":
      return { text: "Un caractère semble mal recopié : compare le code avec ton ticket.", tone: "text-amber-300" };
    default:
      return { text: LOOKALIKES.test(body) ? "0, O, 1, I et L n'existent pas dans les codes MedArt : relis ce caractère." : "Lettres et chiffres uniquement.", tone: "text-amber-300" };
  }
}

export function ActivationCodePanel({ onActivated }: { onActivated?: () => void | Promise<void> }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const refocus = useRef(false);
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [activation, setActivation] = useState<Activation | null>(null);
  const [burst, setBurst] = useState(0);

  // A link carrying the code (the QR of a printed ticket, activationLink; `?code=` in older links) fills the field and
  // shows it. Activating stays the student's own tap. The code then leaves the address bar: it is worth money until used.
  useEffect(() => {
    const url = new URL(window.location.href);
    const fromLink = url.searchParams.get("ticket") ?? url.searchParams.get("code");
    if (!fromLink) return;
    setBody(bodyFromInput(fromLink));
    document.getElementById("activer-un-code")?.scrollIntoView({ block: "center" });
    url.searchParams.delete("ticket");
    url.searchParams.delete("code");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  const shape = codeShape(body);
  const hint = hintFor(shape, body);
  const flawed = shape === "checksum" || shape === "foreign";

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const raw = event.target.value;
    const next = bodyFromInput(raw);
    const caret = caretAfter(Math.min(next.length, bodyFromInput(raw.slice(0, event.target.selectionStart ?? raw.length)).length));
    setBody(next);
    setNotice(null);
    requestAnimationFrame(() => inputRef.current?.setSelectionRange(caret, caret));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    if (shape !== "valid") {
      setNotice(localNotice(shape, body));
      inputRef.current?.focus();
      return;
    }
    setSubmitting(true);
    setNotice(null);
    const code = formatActivationCode(body);
    try {
      let reply = await postRedeem(code);
      let reasked = false;
      if (outcomeUnknown(reply)) {
        // No definite answer (a cut mobile connection, a server hiccup): asked once more, always safe —
        // a code already activated on this account answers « already yours », never a second activation.
        await new Promise((resolve) => window.setTimeout(resolve, REASK_DELAY_MS));
        reasked = true;
        reply = await postRedeem(code);
      }
      const json = reply?.json ?? null;
      if (reply && reply.status >= 200 && reply.status < 300 && json?.success === true && isActivationPlanId(json.plan) && typeof json.periodEnd === "string") {
        showActivation({ plan: json.plan, periodEnd: json.periodEnd, extended: json.extended === true, months: typeof json.durationMonths === "number" ? json.durationMonths : null, keptCourses: keptCoursesOf(json) });
      } else if (reasked && json?.reason === "already_yours" && isActivationPlanId(json.plan) && typeof json.periodEnd === "string") {
        // The first request went through: only its answer was lost on the way back.
        showActivation({ plan: json.plan, periodEnd: json.periodEnd, extended: false, months: null, keptCourses: null });
      } else {
        setNotice(reply ? serverNotice(reply.status, json) : CONNECTION_NOTICE);
        // Already on this account: the page shows the plan as it now is.
        if (json?.reason === "already_yours") refreshAccount();
      }
    } finally {
      setSubmitting(false);
    }
  }

  function refreshAccount() {
    void Promise.resolve(onActivated?.()).catch(() => undefined);
    router.refresh();
  }

  function showActivation(next: Activation) {
    setActivation(next);
    setBurst((n) => n + 1);
    setBody("");
    refreshAccount();
  }

  return (
    <CyberPanel id="activer-un-code" accent="violet" className="relative scroll-mt-24 overflow-hidden p-5 sm:p-6">
      <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-violet-500/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-cyan-500/10 blur-3xl" />
      <AnimatePresence mode="wait" initial={false}>
        {activation ? (
          <motion.div
            key="activated"
            role="status"
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ type: "spring", stiffness: 260, damping: 24 }}
            // In the narrow column of a computer, the button goes under the text instead of squeezing it.
            className="relative flex flex-col items-center gap-4 text-center sm:flex-row sm:flex-wrap sm:text-left"
          >
            <div className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/40 bg-emerald-500/15 shadow-[0_0_40px_rgba(16,185,129,0.35)]">
              <CheckCircle2 className="h-8 w-8 text-emerald-300" />
              <ParticleBurst nonce={burst} color="rgb(52 211 153)" count={14} />
            </div>
            <div className="min-w-0 flex-1 sm:min-w-[12rem]">
              <p className="text-[11px] font-black uppercase tracking-[0.2em] text-emerald-300">Abonnement activé</p>
              <p className="mt-1 text-xl font-black text-white">{ACTIVATION_PLAN_LABELS[activation.plan].fr}</p>
              <p className="mt-1 inline-flex flex-wrap items-center justify-center gap-1.5 text-sm text-slate-300 sm:justify-start">
                <CalendarCheck className="h-4 w-4 text-emerald-300" />
                Valable jusqu'au <strong className="text-white">{longDate(activation.periodEnd)}</strong>
              </p>
              {activation.extended && (
                <p className="mt-1 text-xs text-slate-400">{activation.months ? `+${activation.months} mois ajoutés` : "Ajouté"} à la suite de ton abonnement en cours : aucun jour perdu.</p>
              )}
              {activation.keptCourses !== null && <p className="mt-1 text-xs font-semibold text-emerald-200">Tu gardes ton offre en cours : {activation.keptCourses} cours par mois jusqu'à cette date.</p>}
            </div>
            <button
              type="button"
              onClick={() => {
                refocus.current = true;
                setActivation(null);
              }}
              className="shrink-0 rounded-xl border border-white/15 px-4 py-2 text-xs font-bold text-slate-200 transition hover:bg-white/10"
            >
              Activer un autre code
            </button>
          </motion.div>
        ) : (
          <motion.form
            key="form"
            noValidate
            onSubmit={(event) => void submit(event)}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
            onAnimationComplete={() => {
              if (!refocus.current) return;
              refocus.current = false;
              inputRef.current?.focus();
            }}
            className="relative"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-violet-400/40 bg-violet-500/15 shadow-[0_0_24px_rgba(139,92,246,0.35)]">
                <KeyRound className="h-5 w-5 text-violet-200" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-black text-white">Tu as un code d'activation ?</h2>
                <p className="mt-0.5 text-xs text-slate-400">Payé en espèces chez un partenaire MedArt : saisis-le ici, ton abonnement démarre aussitôt.</p>
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <label className="relative block flex-1">
                <span className="sr-only">Code d'activation</span>
                <span aria-hidden className="pointer-events-none absolute inset-y-0 left-4 flex items-center font-mono text-base font-bold tracking-[0.12em] text-slate-500 sm:text-lg">
                  MED-
                </span>
                <input
                  ref={inputRef}
                  value={formatCodeBody(body)}
                  onChange={handleChange}
                  placeholder="XXXX-XXXX-XXXX"
                  autoComplete="off"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={40}
                  aria-invalid={flawed}
                  aria-describedby="activation-code-hint"
                  className={cn(
                    "h-14 w-full rounded-2xl border bg-slate-950/70 pl-[4.25rem] pr-11 font-mono text-base font-bold uppercase tracking-[0.12em] text-white placeholder:text-slate-600 focus:outline-none focus:ring-2 sm:pl-[4.75rem] sm:text-lg",
                    shape === "valid"
                      ? "border-emerald-400/50 focus:ring-emerald-500/30"
                      : flawed
                        ? "border-amber-400/50 focus:ring-amber-500/30"
                        : "border-white/15 focus:border-violet-400/60 focus:ring-violet-500/30"
                  )}
                />
                {shape === "valid" && <CheckCircle2 aria-hidden className="absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-emerald-300" />}
              </label>
              <button
                type="submit"
                disabled={submitting || body.length === 0}
                className="inline-flex h-14 shrink-0 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-400 via-sky-400 to-violet-500 px-6 text-sm font-black text-slate-950 shadow-[0_0_30px_rgba(56,189,248,0.35)] transition enabled:hover:brightness-110 enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {submitting ? "Activation…" : "Activer"}
              </button>
            </div>

            <div className="mt-3 flex items-center gap-3">
              <div aria-hidden className="flex flex-1 gap-1.5">
                {[0, 1, 2].map((group) => (
                  <div key={group} className="flex flex-1 gap-1">
                    {[0, 1, 2, 3].map((slot) => (
                      <span
                        key={slot}
                        className={cn(
                          "h-1.5 flex-1 rounded-full transition-colors duration-200",
                          group * 4 + slot < body.length ? (shape === "valid" ? "bg-emerald-400" : flawed ? "bg-amber-400" : "bg-gradient-to-r from-cyan-400 to-violet-400") : "bg-white/10"
                        )}
                      />
                    ))}
                  </div>
                ))}
              </div>
              <span className="text-[11px] font-bold tabular-nums text-slate-400">
                {body.length}/{CODE_BODY_LENGTH}
              </span>
            </div>
            <p id="activation-code-hint" className={cn("mt-2 text-xs", hint.tone)}>
              {hint.text}
            </p>

            <AnimatePresence initial={false}>
              {notice && (
                <motion.div
                  key={notice.title}
                  role="alert"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  className={cn(
                    "mt-3 flex items-start gap-3 rounded-2xl border p-3 text-sm",
                    notice.tone === "info" ? "border-cyan-400/30 bg-cyan-500/10 text-cyan-100" : "border-rose-400/30 bg-rose-500/10 text-rose-100"
                  )}
                >
                  {notice.tone === "info" ? <Info className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
                  <div className="min-w-0">
                    <p className="font-bold">{notice.title}</p>
                    <p className="mt-0.5 text-xs opacity-90">{notice.detail}</p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              Usage unique : le code se lie à ton compte dès son activation.
            </p>
          </motion.form>
        )}
      </AnimatePresence>
    </CyberPanel>
  );
}

/** Header link of the billing page, for admins only. */
export function ActivationCodesAdminLink() {
  return (
    <Link
      href="/dashboard/admin/codes"
      className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-xs font-bold text-slate-300 hover:bg-white/10 hover:text-white"
    >
      <KeyRound className="h-3.5 w-3.5" />
      Codes d'activation (admin)
    </Link>
  );
}
