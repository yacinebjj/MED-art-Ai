"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AlertTriangle, ArrowLeft, Check, ChevronDown, ChevronRight, ChevronUp, ClipboardCopy, ExternalLink, Lock, Mail, Pencil, Send, Star, Stethoscope, X, ZoomIn } from "lucide-react";
import { Avatar, Spinner, buttonClass, copyText, fmtDateTime, postAdmin, timeAgo, useFlash } from "@/components/admin/ui";
import { CATEGORY_LOOK, ratingName } from "@/components/support/SupportFields";
import { STATUS_LOOK } from "@/components/support/SupportHistory";
import { SUPPORT_NOTE_MAX, SUPPORT_REPLY_MAX, SUPPORT_STATUSES, cleanText, countChars, ticketReference, type SupportAdminRow, type SupportChanged, type SupportStatus } from "@/lib/support";
import { contextFacts, readyAnswers, supportReport } from "@/lib/support-desk";
import { aboutName, categoryName, statusName, topicName } from "@/lib/translations/support";
import { cn } from "@/lib/utils";

/**
 * One message of « Support & Avis », opened by the team
 * (components/admin/SupportTab.tsx): beside the list on a wide screen, over the
 * page elsewhere. What the student wrote and what their browser sent are shown
 * as plain text, never as links.
 */

export const SUPPORT_API = "/api/admin/support";

/** What is being typed, by message: closing one, or refreshing the console, loses nothing. */
const drafts = new Map<string, { reply?: string; note?: string }>();
const draftOf = (id: string) => drafts.get(id) ?? {};
const keepDraft = (id: string, part: { reply?: string; note?: string }) => void drafts.set(id, { ...draftOf(id), ...part });

export function Stars({ rating, className }: { rating: number; className?: string }) {
  return (
    <span role="img" aria-label={`${rating} sur 5`} className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star key={star} aria-hidden className={cn("h-3 w-3", className, star <= rating ? "fill-amber-400 text-amber-400" : "fill-current text-muted-foreground/40")} />
      ))}
    </span>
  );
}

function Part({ title, aside, children }: { title: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-border/60 px-4 py-4 sm:px-5">
      <div className="mb-2.5 flex min-h-[1.5rem] flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** « Nouveau → En cours → Résolu »: the step reached, and the two others one tap away. */
function StatusSteps({ status, busy, onChange }: { status: SupportStatus; busy: boolean; onChange: (status: SupportStatus) => void }) {
  return (
    <div role="radiogroup" aria-label="Statut du message" className="grid grid-cols-3 gap-1 rounded-2xl bg-muted/70 p-1">
      {SUPPORT_STATUSES.map((step) => {
        const on = step === status;
        return (
          <button
            key={step}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={busy}
            onClick={() => !on && onChange(step)}
            className={cn(
              "flex min-h-[44px] min-w-0 items-center justify-center gap-2 rounded-xl px-1.5 text-[13px] font-semibold transition-colors sm:text-sm",
              on ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground disabled:opacity-60"
            )}
          >
            {on && busy ? <Spinner className="h-3.5 w-3.5" /> : <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", STATUS_LOOK[step].bar, !on && "opacity-40")} />}
            {statusName(step, "fr")}
          </button>
        );
      })}
    </div>
  );
}

function PictureViewer({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  const [large, setLarge] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.focus({ preventScroll: true }), []);
  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}
      className="fixed inset-0 z-[70] flex flex-col bg-zinc-950 outline-none"
    >
      <div className="flex items-center gap-2 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-white">
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</p>
        <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Ouvrir dans un nouvel onglet" className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10">
          <ExternalLink className="h-5 w-5" aria-hidden />
        </a>
        <button type="button" onClick={onClose} aria-label="Fermer la capture" className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15">
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain" onClick={(event) => event.target === event.currentTarget && onClose()}>
        <div className="flex min-h-full items-center justify-center p-3" onClick={(event) => event.target === event.currentTarget && onClose()}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a private picture behind a 10-minute signed link: next/image would copy it through the optimiser */}
          <img
            src={url}
            alt={title}
            onClick={() => setLarge(!large)}
            className={cn("rounded-lg bg-white", large ? "w-full max-w-[1600px] cursor-zoom-out self-start" : "max-h-[calc(100dvh-5.5rem)] max-w-full cursor-zoom-in object-contain")}
          />
        </div>
      </div>
    </div>
  );
}

const small = "inline-flex min-h-[40px] min-w-0 max-w-full items-center gap-1.5 rounded-xl border border-border px-3 text-[13px] font-medium transition-colors hover:bg-muted sm:min-h-[36px]";

interface SupportMessageProps {
  row: SupportAdminRow;
  /** Beside the list; otherwise it covers the page. */
  beside: boolean;
  now: number;
  onPrevious?: () => void;
  onNext?: () => void;
  onClose: () => void;
  onOpenStudent: (id: string) => void;
  onChanged: (ticket: SupportChanged) => void;
}

export function SupportMessage({ row, beside, now, onPrevious, onNext, onClose, onOpenStudent, onChanged }: SupportMessageProps) {
  const [busy, setBusy] = useState<"status" | "reply" | "note" | null>(null);
  const [asked, setAsked] = useState<SupportStatus | null>(null);
  const [notice, setNotice] = useState<{ on: "status" | "reply" | "note"; ok: boolean; text: string } | null>(null);
  const [reply, setReply] = useState(() => draftOf(row.id).reply ?? "");
  const [editing, setEditing] = useState(() => draftOf(row.id).reply !== undefined && row.reply !== null);
  const [note, setNote] = useState(() => draftOf(row.id).note ?? row.note ?? "");
  const [picture, setPicture] = useState(row.screenshotUrl);
  const [zoomed, setZoomed] = useState(false);
  const [allFacts, setAllFacts] = useState(false);
  const [flash, triggerFlash] = useFlash();
  const root = useRef<HTMLDivElement>(null);
  const answer = useRef<HTMLTextAreaElement>(null);
  const [replyId, noteId] = [useId(), useId()];

  // Over the page: the page behind stays still, and the keyboard starts here.
  useEffect(() => {
    if (beside) return;
    const { body, documentElement } = document;
    const previous = [body.style.overflow, documentElement.style.overflow];
    body.style.overflow = "hidden";
    documentElement.style.overflow = "hidden";
    root.current?.focus({ preventScroll: true });
    return () => {
      body.style.overflow = previous[0];
      documentElement.style.overflow = previous[1];
    };
  }, [beside]);

  const change = async (on: "status" | "reply" | "note", body: Record<string, unknown>, done: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(on);
    setNotice(null);
    try {
      const { ticket } = await postAdmin<{ ticket: SupportChanged }>(SUPPORT_API, { id: row.id, ...body });
      onChanged(ticket);
      setNotice(done ? { on, ok: true, text: done } : null);
      return true;
    } catch (error) {
      setNotice({ on, ok: false, text: error instanceof Error ? error.message : "Action impossible. Réessaie." });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const changeStatus = async (status: SupportStatus) => {
    setAsked(status);
    await change("status", { status }, "");
    setAsked(null);
  };

  const send = async (status?: SupportStatus) => {
    const text = reply.trim();
    if (!text) return;
    if (!(await change("reply", { reply: text, ...(status ? { status } : {}) }, "Réponse envoyée : l'étudiant la lit dans « Mes messages »."))) return;
    drafts.set(row.id, { note: draftOf(row.id).note });
    setReply("");
    setEditing(false);
  };

  const takeBack = async () => {
    if (!window.confirm("Retirer cette réponse ? L'étudiant ne la verra plus.")) return;
    if (!(await change("reply", { reply: null }, "Réponse retirée."))) return;
    drafts.set(row.id, { note: draftOf(row.id).note });
    setReply("");
    setEditing(false);
  };

  const saveNote = async () => {
    if (await change("note", { note }, note.trim() ? "Note enregistrée." : "Note effacée.")) drafts.set(row.id, { reply: draftOf(row.id).reply });
  };

  const typeReply = (text: string) => {
    setReply(text);
    keepDraft(row.id, { reply: text });
  };

  const ready = readyAnswers(row);
  const language = row.context.language ?? "fr";
  const insertReady = (text: string) => {
    // One ready answer replaces another; what the admin typed is never lost.
    const untouched = !reply.trim() || ready.some((one) => one.fr === reply || one.en === reply);
    typeReply(untouched ? text : `${reply.trimEnd()}\n${text}`);
    window.requestAnimationFrame(() => {
      const field = answer.current;
      field?.focus({ preventScroll: beside });
      field?.setSelectionRange(field.value.length, field.value.length);
      if (beside) field?.closest("section")?.scrollIntoView({ block: "nearest" });
    });
  };

  const copy = async (key: string, text: string) => {
    if (await copyText(text)) triggerFlash(key);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.stopPropagation();
    onClose();
  };

  const look = row.category ? CATEGORY_LOOK[row.category] : null;
  const KindIcon = look?.icon ?? Star;
  const facts = contextFacts(row.context);
  const troubles = facts.filter((fact) => fact.trouble);
  const plain = facts.filter((fact) => !fact.trouble);
  const shownFacts = allFacts ? plain : plain.filter((fact) => fact.main);
  const status = asked ?? row.status;
  const writing = row.reply === null || editing;
  const tooLong = countChars(reply) > SUPPORT_REPLY_MAX;
  // Compared as the server keeps it: a stray space is not a change left to save.
  const noteChanged = cleanText(note) !== (row.note ?? "");
  const pictureTitle = `Capture de ${row.name}`;

  const said = (on: "status" | "reply" | "note") =>
    notice?.on === on ? (
      <p role={notice.ok ? "status" : "alert"} className={cn("mt-2 flex items-start gap-1.5 text-[13px]", notice.ok ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300")}>
        {notice.ok ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />}
        {notice.text}
      </p>
    ) : null;

  const step = (label: string, Icon: typeof ChevronUp, go: (() => void) | undefined) => (
    <button type="button" onClick={go} disabled={!go} aria-label={label} title={label} className="flex h-11 w-9 items-center justify-center rounded-xl text-muted-foreground transition-colors enabled:hover:bg-muted enabled:hover:text-foreground disabled:opacity-30">
      <Icon className="h-5 w-5" aria-hidden />
    </button>
  );

  const message = (
    <article
      ref={root}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      {...(beside ? { "aria-label": `Message de ${row.name}` } : { role: "dialog", "aria-modal": true, "aria-label": `Message de ${row.name}` })}
      className={cn(
        "flex min-w-0 flex-col outline-none",
        beside ? "max-h-[calc(100dvh-6.5rem)] overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm" : "relative h-full w-full bg-card shadow-2xl md:max-w-[680px] md:border-l md:border-border/70"
      )}
    >
      <header className={cn("flex items-center gap-2.5 px-3 pb-3 sm:px-4", beside ? "pt-3" : "pt-[calc(env(safe-area-inset-top)+0.75rem)]")}>
        {beside ? null : (
          <button type="button" onClick={onClose} aria-label="Revenir à la liste" className="-ml-1 flex h-11 w-10 shrink-0 items-center justify-center rounded-xl hover:bg-muted">
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
        )}
        <button type="button" onClick={() => onOpenStudent(row.userId)} aria-label={`Ouvrir la fiche de ${row.name}`} className="group flex min-w-0 flex-1 items-center gap-2.5 rounded-xl text-left">
          <span className="hidden min-[380px]:block">
            <Avatar name={row.name} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold">{row.name}</span>
            <span className="flex items-center text-xs text-muted-foreground group-hover:text-foreground">
              <span className="truncate">{row.study ? `${row.study} · fiche` : "Fiche étudiant"}</span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </span>
          </span>
        </button>
        <div className="flex shrink-0 items-center">
          {step("Message précédent", ChevronUp, onPrevious)}
          {step("Message suivant", ChevronDown, onNext)}
          {beside ? step("Fermer le message", X, onClose) : null}
        </div>
      </header>

      <div className={cn("relative min-h-0 flex-1 overflow-y-auto overscroll-contain", !beside && "pb-[calc(env(safe-area-inset-bottom)+1rem)]")}>
        <div className="px-3 pb-3 sm:px-4">
          <StatusSteps status={status} busy={busy === "status"} onChange={(next) => void changeStatus(next)} />
          {said("status")}
        </div>

        <div className="px-4 pb-5 pt-2 sm:px-5">
          <div className="flex items-start gap-3">
            <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", look?.tint ?? "bg-amber-500/10 text-amber-600 dark:text-amber-400")}>
              <KindIcon className="h-[18px] w-[18px]" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold">
                {row.category ? categoryName(row.category, "fr") : `Avis : ${ratingName(row.rating ?? 3, "fr")}`}
                {row.rating !== null ? <Stars rating={row.rating} className="h-3.5 w-3.5" /> : null}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {fmtDateTime(row.createdAt)} · {timeAgo(row.createdAt, now)} · <span className="tabular-nums">{ticketReference(row.id)}</span>
              </p>
            </div>
          </div>

          {row.context.topics?.length ? (
            <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Sujets de l'avis">
              {row.context.topics.map((topic) => (
                <li key={topic} className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
                  {topicName(topic, "fr")}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="mt-3.5 flex flex-col gap-4 sm:flex-row sm:items-start">
            <p dir="auto" className="min-w-0 flex-1 whitespace-pre-wrap text-[15px] leading-relaxed [overflow-wrap:anywhere]">
              {row.message}
            </p>
            {picture ? (
              <button
                type="button"
                onClick={() => setZoomed(true)}
                aria-label={`Agrandir la capture de ${row.name}`}
                className="relative self-start overflow-hidden rounded-xl border border-border bg-muted sm:max-w-[45%] sm:shrink-0"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- a private picture behind a 10-minute signed link */}
                <img src={picture} alt="" onError={() => setPicture(row.screenshotUrl !== picture ? row.screenshotUrl : null)} className="max-h-56 min-h-[6rem] w-auto max-w-full object-contain" />
                <span className="absolute bottom-1.5 right-1.5 flex h-8 w-8 items-center justify-center rounded-lg bg-black/65 text-white">
                  <ZoomIn className="h-4 w-4" aria-hidden />
                </span>
              </button>
            ) : null}
          </div>

          {row.context.about ? (
            <figure className="mt-4 rounded-xl border border-orange-500/30 bg-orange-500/[0.07] px-3 py-2.5">
              <figcaption className="text-xs font-semibold text-orange-800 dark:text-orange-200">{aboutName(row.context.about.kind, "fr")}</figcaption>
              <blockquote dir="auto" className="mt-1 whitespace-pre-line text-[13px] leading-relaxed [overflow-wrap:anywhere]">
                {row.context.about.text}
              </blockquote>
            </figure>
          ) : null}
          {troubles.length > 0 ? (
            <dl className="mt-4 space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-amber-900 dark:text-amber-100">
              {troubles.map(({ label, value }) => (
                <div key={label}>
                  <dt className="text-xs font-semibold">{label}</dt>
                  <dd className="mt-0.5 whitespace-pre-line font-mono text-xs leading-relaxed [overflow-wrap:anywhere]">{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {plain.length > 0 ? (
            <dl className="mt-4 grid grid-cols-1 gap-x-4 gap-y-2.5 border-t border-border/60 pt-3.5 text-[13px] sm:grid-cols-2">
              {shownFacts.map(({ label, value, long }) => (
                <div key={label} className={cn("min-w-0", long && "sm:col-span-2")}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className={cn("mt-0.5 whitespace-pre-line leading-snug [overflow-wrap:anywhere]", long && "font-mono text-xs text-muted-foreground")}>{value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-4 text-[13px] text-muted-foreground">Aucun contexte technique n&apos;a été transmis avec ce message.</p>
          )}

          <div className="mt-3.5 flex flex-wrap gap-2">
            {plain.length > shownFacts.length || allFacts ? (
              <button type="button" aria-expanded={allFacts} onClick={() => setAllFacts(!allFacts)} className={small}>
                <ChevronDown className={cn("h-3.5 w-3.5 text-muted-foreground transition-transform", allFacts && "rotate-180")} aria-hidden />
                {allFacts ? "Réduire" : "Tout le contexte"}
              </button>
            ) : null}
            <button type="button" onClick={() => void copy("report", supportReport(row))} title="Sans le nom ni l'e-mail de l'étudiant" className={small}>
              {flash === "report" ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <ClipboardCopy className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />}
              {flash === "report" ? "Rapport copié" : "Copier le rapport"}
            </button>
            {row.email ? (
              <button type="button" onClick={() => void copy("email", row.email)} title="Copier l'e-mail" className={small}>
                {flash === "email" ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden /> : <Mail className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />}
                <span className="truncate">{flash === "email" ? "E-mail copié" : row.email}</span>
              </button>
            ) : null}
          </div>
        </div>

        <Part
          title={
            <>
              <Stethoscope className="h-4 w-4 text-primary-600 dark:text-primary-300" aria-hidden />
              Réponse à l&apos;étudiant
            </>
          }
        >
          {row.reply !== null && !editing ? (
            <div className="rounded-2xl rounded-tl-md bg-primary-500/10 px-3.5 py-3">
              <p dir="auto" className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">
                {row.reply}
              </p>
              <p className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                Envoyée {timeAgo(row.repliedAt, now)}
                <button
                  type="button"
                  onClick={() => {
                    setReply(row.reply ?? "");
                    setEditing(true);
                    setNotice(null);
                  }}
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2 font-semibold text-primary-700 hover:underline dark:text-primary-300"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden />
                  Modifier
                </button>
              </p>
            </div>
          ) : null}
          {writing ? (
            <>
              <div className="mb-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Réponses prêtes à modifier">
                {ready.map((one) => (
                  <button key={one.label} type="button" onClick={() => insertReady(one[language])} className="min-h-[36px] rounded-full bg-muted px-3 text-xs font-semibold transition-colors hover:bg-primary-500/15 sm:min-h-[32px]">
                    {one.label}
                  </button>
                ))}
              </div>
              <label htmlFor={replyId} className="sr-only">
                Réponse à l&apos;étudiant
              </label>
              <textarea
                ref={answer}
                id={replyId}
                dir="auto"
                value={reply}
                onChange={(event) => typeReply(event.target.value)}
                rows={4}
                placeholder={language === "en" ? "L'étudiant utilise l'application en anglais…" : "Écris ta réponse…"}
                className="block w-full resize-y rounded-xl border border-border bg-background px-3 py-2.5 text-base leading-relaxed placeholder:text-muted-foreground focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 sm:text-sm"
              />
              <p className={cn("mt-1.5 text-xs", tooLong ? "text-rose-700 dark:text-rose-300" : "text-muted-foreground")}>
                {tooLong ? `Trop long : ${countChars(reply)} caractères sur ${SUPPORT_REPLY_MAX}.` : "Visible dans « Mes messages », avec une alerte sur sa cloche."}
              </p>
              <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
                {row.status === "resolved" ? (
                  <button type="button" disabled={busy !== null || !reply.trim() || tooLong} onClick={() => void send()} className={buttonClass.primary}>
                    {busy === "reply" ? <Spinner /> : <Send className="h-4 w-4" aria-hidden />}
                    {editing ? "Enregistrer la réponse" : "Envoyer"}
                  </button>
                ) : (
                  <>
                    <button type="button" disabled={busy !== null || !reply.trim() || tooLong} onClick={() => void send("resolved")} className={buttonClass.primary}>
                      {busy === "reply" ? <Spinner /> : <Send className="h-4 w-4" aria-hidden />}
                      Envoyer et résoudre
                    </button>
                    <button type="button" disabled={busy !== null || !reply.trim() || tooLong} onClick={() => void send("in_progress")} className={buttonClass.ghost}>
                      Envoyer, garder en cours
                    </button>
                  </>
                )}
                {editing ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        drafts.set(row.id, { note: draftOf(row.id).note });
                        setReply("");
                        setEditing(false);
                      }}
                      className={buttonClass.ghost}
                    >
                      Annuler
                    </button>
                    <button type="button" disabled={busy !== null} onClick={() => void takeBack()} className={buttonClass.danger}>
                      Retirer
                    </button>
                  </>
                ) : null}
              </div>
            </>
          ) : null}
          {said("reply")}
        </Part>

        <Part
          title={
            <>
              <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
              Note interne
            </>
          }
          aside={<span className="text-xs text-muted-foreground">Jamais visible par l&apos;étudiant</span>}
        >
          <label htmlFor={noteId} className="sr-only">
            Note interne
          </label>
          <textarea
            id={noteId}
            dir="auto"
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
              keepDraft(row.id, { note: event.target.value });
            }}
            rows={2}
            maxLength={SUPPORT_NOTE_MAX}
            placeholder="Cause trouvée, à revoir, à prévenir…"
            className="block w-full resize-y rounded-xl border border-border bg-background px-3 py-2.5 text-base leading-relaxed placeholder:text-muted-foreground focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 sm:text-sm"
          />
          {noteChanged ? (
            <button type="button" disabled={busy !== null} onClick={() => void saveNote()} className={cn(buttonClass.ghost, "mt-2 w-full sm:w-auto")}>
              {busy === "note" ? <Spinner /> : null}
              Enregistrer la note
            </button>
          ) : null}
          {said("note")}
        </Part>
      </div>
    </article>
  );

  return (
    <>
      {beside ? (
        message
      ) : (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button type="button" aria-label="Fermer" tabIndex={-1} onClick={onClose} className="absolute inset-0 hidden bg-black/40 md:block" />
          {message}
        </div>
      )}
      {zoomed && picture ? <PictureViewer url={picture} title={pictureTitle} onClose={() => setZoomed(false)} /> : null}
    </>
  );
}
