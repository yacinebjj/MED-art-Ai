"use client";

import { useCallback, useId, useRef, useState } from "react";
import { Check, CircleDashed, GalleryHorizontalEnd, ImageIcon, Loader2, Minus, PenLine, Play, RefreshCw, Shapes, Trash2 } from "lucide-react";
import { presentAccount } from "@/lib/account-memory";
import { createSlides, deleteSlides, refreshSlides, useSlides } from "@/lib/slides/client";
import { DISCIPLINES, FILIERE_LABELS, SLIDES_LANGUAGES, type SlidesLanguage } from "@/lib/slides/constants";
import type { DeckView, SlidesStatus } from "@/lib/slides/types";
import { cn } from "@/lib/utils";
import { Miniature } from "./Miniature";
import { Words } from "./parts";
import { SlidesPresentation } from "./SlidesPresentation";

/**
 * Studio « Slides » — the tile's own panel: it creates the course's deck
 * (one Studio generation), shows how far it is, then its result, a card that
 * opens straight into the presentation. The work goes on when the student
 * leaves the tile (lib/slides/client.ts).
 */

const TEXT = {
  fr: {
    kicker: "Présentation",
    title: "Slides",
    lead: "Ton cours devient une présentation illustrée de 12 à 22 slides, à ouvrir en plein écran.",
    features: ["12 illustrations sur mesure", "Schémas, tableaux, scores", "Stylo et surligneur"],
    language: "Langue des slides",
    loading: "Un instant…",
    unreachable: "Impossible de retrouver tes slides pour l'instant.",
    retry: "Réessayer",
    cost: "Une génération Studio. Tes slides restent enregistrés : tu les rouvres gratuitement.",
    create: "Créer mes slides",
    open: "Ouvrir mes slides",
    count: (n: number) => `${n}\u00a0slides`,
    making: "Tes slides se préparent",
    steps: ["Lecture du cours et plan", "Rédaction de chaque slide", "Dessin des 12 illustrations"],
    undrawnStep: "Illustrations indisponibles : schémas à la place",
    leave: "Tu peux continuer à réviser ailleurs dans l'application : tes slides t'attendront ici.",
    drawing: "Les illustrations arrivent. Tu peux déjà ouvrir tes slides.",
    undrawn: "Les illustrations n'ont pas pu être dessinées : tes slides affichent leurs schémas.",
    renew: "Nouvelle version",
    renewConfirm: "Confirmer : nouvelle version (1 génération)",
    renewNote: "Elle remplacera ces slides et tes annotations.",
    remove: "Supprimer",
    removeConfirm: "Supprimer définitivement",
    removeNote: "Ces slides et tes annotations seront effacés.",
    cancel: "Annuler",
    errors: { lost: "Tes slides n'ont pas pu être créés. Réessaie dans un instant.", undeleted: "La suppression n'a pas abouti. Réessaie dans un instant." },
  },
  en: {
    kicker: "Presentation",
    title: "Slides",
    lead: "Your course becomes an illustrated presentation of 12 to 22 slides, to open full screen.",
    features: ["12 custom illustrations", "Diagrams, tables, scores", "Pen and highlighter"],
    language: "Slides language",
    loading: "One moment…",
    unreachable: "Your slides can't be reached right now.",
    retry: "Try again",
    cost: "One Studio generation. Your slides stay saved: you reopen them free.",
    create: "Create my slides",
    open: "Open my slides",
    count: (n: number) => `${n}\u00a0slides`,
    making: "Your slides are being prepared",
    steps: ["Reading the course, outline", "Writing each slide", "Drawing the 12 illustrations"],
    undrawnStep: "Illustrations unavailable: diagrams instead",
    leave: "Keep studying anywhere in the app: your slides will be waiting here.",
    drawing: "The illustrations are on their way. You can already open your slides.",
    undrawn: "The illustrations could not be drawn: your slides show their diagrams.",
    renew: "New version",
    renewConfirm: "Confirm: new version (1 generation)",
    renewNote: "It will replace these slides and your annotations.",
    remove: "Delete",
    removeConfirm: "Delete for good",
    removeNote: "These slides and your annotations will be erased.",
    cancel: "Cancel",
    errors: { lost: "Your slides could not be created. Try again in a moment.", undeleted: "The deletion did not go through. Try again in a moment." },
  },
} as const;
type PanelText = (typeof TEXT)["fr" | "en"];

const LANGUAGE_NAMES: Record<SlidesLanguage, string> = { fr: "Français", en: "English", ar: "العربية" };
const FEATURE_ICONS = [ImageIcon, Shapes, PenLine] as const;
const RELINK_MS = 60_000;

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60";
const PRIMARY = `inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 ${FOCUS}`;
const SECONDARY = `inline-flex items-center gap-2 rounded-xl border border-black/[0.08] bg-white/70 px-4 py-2.5 text-sm font-medium text-foreground transition hover:bg-white disabled:opacity-50 dark:border-white/[0.1] dark:bg-white/[0.04] dark:hover:bg-white/[0.08] ${FOCUS}`;

export function StudioSlides({ courseId, courseTitle, uiLanguage }: { courseId: number; courseTitle: string; uiLanguage: string }) {
  const ui = uiLanguage === "en" ? "en" : "fr";
  const text = TEXT[ui];
  const { status, unreachable, error } = useSlides(courseId);
  const [chosen, setChosen] = useState<SlidesLanguage | null>(null);
  const [confirming, setConfirming] = useState<"renew" | "remove" | null>(null);
  const [opened, setOpened] = useState<{ view: DeckView; account: string } | null>(null);
  const labelId = useId();

  const running = status?.running ?? null;
  const current = status?.current ?? null;
  const language = chosen ?? current?.deck.language ?? ui;
  // A newer version that arrives meanwhile does not replace the deck being presented; its illustrations do reach it.
  const presented = opened && status ? { ...opened, view: current?.deck.deck_id === opened.view.deck.deck_id ? current : opened.view } : null;

  const create = () => {
    setConfirming(null);
    void createSlides(courseId, language, ui);
  };
  const remove = () => {
    setConfirming(null);
    void deleteSlides(courseId);
  };
  const close = useCallback(() => setOpened(null), []);
  // An illustration that does not load any more: its link is asked again.
  const relinked = useRef(0);
  const relink = useCallback(() => {
    if (Date.now() - relinked.current < RELINK_MS) return;
    relinked.current = Date.now();
    void refreshSlides(courseId);
  }, [courseId]);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col px-4 py-[clamp(1rem,5%,2.5rem)]">
      <div className="relative overflow-hidden rounded-3xl border border-black/[0.06] bg-white/80 p-[clamp(1.25rem,5%,2rem)] shadow-soft dark:border-white/[0.08] dark:bg-white/[0.04]">
        <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-sky-500/10 blur-3xl" />
        <div className="relative flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-500/10 text-sky-600 ring-1 ring-sky-500/20 dark:text-sky-300">
            <GalleryHorizontalEnd className="h-6 w-6" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-600 dark:text-sky-300">{text.kicker}</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{text.title}</h2>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{courseTitle}</p>
          </div>
        </div>

        <div className="relative mt-5 space-y-5" aria-live="polite">
          {!status &&
            (unreachable ? (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm text-muted-foreground">{text.unreachable}</p>
                <button type="button" className={SECONDARY} onClick={() => void refreshSlides(courseId)}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  {text.retry}
                </button>
              </div>
            ) : (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {text.loading}
              </p>
            ))}

          {running && <Progress running={running} text={text} />}

          {current && <DeckCard view={current} text={text} ui={ui} onOpen={() => setOpened({ view: current, account: presentAccount() ?? "" })} />}

          {status && !running && !current && (
            <>
              <p className="text-sm leading-relaxed text-muted-foreground">{text.lead}</p>
              <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10.5rem),1fr))] gap-1.5">
                {text.features.map((label, i) => {
                  const Icon = FEATURE_ICONS[i];
                  return (
                    <li key={label} className="flex items-center gap-2 rounded-xl border border-black/[0.05] bg-black/[0.02] px-3 py-1.5 text-xs font-medium text-foreground/80 dark:border-white/[0.06] dark:bg-white/[0.03]">
                      <Icon className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-300" aria-hidden="true" />
                      {label}
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {error && !running && (
            <p role="alert" className="rounded-xl border border-rose-500/25 bg-rose-500/[0.07] px-3.5 py-2.5 text-sm text-rose-800 dark:text-rose-200">
              {error in text.errors ? text.errors[error as keyof typeof text.errors] : error}
            </p>
          )}
        </div>

        {status && !running && (
          <div className="relative mt-6">
            <p id={labelId} className="text-xs font-medium text-muted-foreground">
              {text.language}
            </p>
            <div role="radiogroup" aria-labelledby={labelId} className="mt-2 flex w-full max-w-[19rem] rounded-xl border border-black/[0.08] bg-black/[0.03] p-1 dark:border-white/[0.08] dark:bg-white/[0.04]">
              {SLIDES_LANGUAGES.map((code) => (
                <button
                  key={code}
                  type="button"
                  role="radio"
                  aria-checked={language === code}
                  lang={code}
                  onClick={() => setChosen(code)}
                  className={cn(
                    "min-w-0 flex-1 rounded-lg px-1 py-1.5 text-sm font-medium transition",
                    FOCUS,
                    language === code ? "bg-white text-foreground shadow-sm dark:bg-white/[0.12]" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {LANGUAGE_NAMES[code]}
                </button>
              ))}
            </div>

            {!current ? (
              <>
                <p className="mt-4 text-xs leading-relaxed text-muted-foreground">{text.cost}</p>
                <button type="button" className={cn(PRIMARY, "mt-3")} onClick={create}>
                  <GalleryHorizontalEnd className="h-4 w-4" aria-hidden="true" />
                  {text.create}
                </button>
              </>
            ) : !confirming ? (
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button type="button" className={SECONDARY} onClick={() => setConfirming("renew")}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  {text.renew}
                </button>
                <button type="button" className={cn("inline-flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition hover:text-rose-600 dark:hover:text-rose-300", FOCUS)} onClick={() => setConfirming("remove")}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  {text.remove}
                </button>
              </div>
            ) : (
              <div className="mt-4">
                <p className="text-sm text-muted-foreground">{confirming === "renew" ? text.renewNote : text.removeNote}</p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={confirming === "renew" ? create : remove}
                    className={cn(
                      "inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-left text-sm font-medium transition",
                      FOCUS,
                      confirming === "renew" ? "border-amber-500/40 bg-amber-500/10 text-amber-800 hover:bg-amber-500/15 dark:text-amber-200" : "border-rose-500/40 bg-rose-500/10 text-rose-800 hover:bg-rose-500/15 dark:text-rose-200"
                    )}
                  >
                    {confirming === "renew" ? <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" /> : <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />}
                    {confirming === "renew" ? text.renewConfirm : text.removeConfirm}
                  </button>
                  <button type="button" onClick={() => setConfirming(null)} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
                    {text.cancel}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      {presented && <SlidesPresentation key={presented.view.deck.deck_id} view={presented.view} userId={presented.account} language={ui} onClose={close} onImageError={relink} />}
    </div>
  );
}

/** The result: the whole card opens the presentation. */
function DeckCard({ view, text, ui, onOpen }: { view: DeckView; text: PanelText; ui: "fr" | "en"; onOpen: () => void }) {
  const { deck, sheet, images } = view;
  const rtl = deck.direction === "rtl";
  const facts = [FILIERE_LABELS[deck.filiere][ui], DISCIPLINES[deck.module].label[ui], text.count(deck.slides.length)];
  return (
    <div>
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "group block w-full overflow-hidden rounded-2xl border border-black/[0.08] bg-white text-left shadow-soft transition duration-200 hover:border-sky-500/40 hover:shadow-[0_18px_40px_-22px_rgba(14,165,233,0.6)] dark:border-white/[0.1] dark:bg-white/[0.04]",
          FOCUS
        )}
      >
        <Miniature deck={deck} index={0} images={images} />
        <span className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
          <span className="min-w-0 grow-[999] basis-56">
            <span dir={deck.direction} lang={deck.language} className="line-clamp-2 text-start text-[15px] font-semibold leading-snug text-foreground">
              <Words rtl={rtl}>{deck.title}</Words>
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">{facts.join(" · ")}</span>
          </span>
          <span className="inline-flex grow items-center justify-center gap-2 rounded-xl bg-sky-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm transition group-hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950 dark:group-hover:bg-sky-400">
            <Play className="h-4 w-4" aria-hidden="true" />
            {text.open}
          </span>
        </span>
      </button>
      {sheet !== "ready" && (
        <p className="mt-2.5 flex items-start gap-2 text-xs text-muted-foreground">
          {sheet === "failed" ? <Shapes className="h-4 w-4 shrink-0" aria-hidden="true" /> : <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-600 dark:text-sky-300" aria-hidden="true" />}
          {sheet === "failed" ? text.undrawn : text.drawing}
        </p>
      )}
    </div>
  );
}

/** What is really done, and what is under way: no invented percentage. */
function Progress({ running, text }: { running: NonNullable<SlidesStatus["running"]>; text: PanelText }) {
  const { outlined, sheet } = running;
  const states = [outlined ? "done" : "active", outlined ? "active" : "waiting", !outlined ? "waiting" : sheet === "ready" ? "done" : sheet === "failed" ? "skipped" : "active"] as const;
  return (
    <div className="rounded-2xl border border-sky-500/20 bg-sky-500/[0.05] p-4 dark:bg-sky-400/[0.06]">
      <p className="text-sm font-semibold text-foreground">{text.making}</p>
      <ul className="mt-3 space-y-2.5">
        {states.map((state, i) => (
          <li key={i} className={cn("flex items-center gap-2.5 text-sm", state === "active" ? "font-medium text-foreground" : "text-muted-foreground")}>
            {state === "done" && <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />}
            {state === "active" && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-600 dark:text-sky-300" aria-hidden="true" />}
            {state === "waiting" && <CircleDashed className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />}
            {state === "skipped" && <Minus className="h-4 w-4 shrink-0" aria-hidden="true" />}
            {state === "skipped" ? text.undrawnStep : text.steps[i]}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{text.leave}</p>
    </div>
  );
}
