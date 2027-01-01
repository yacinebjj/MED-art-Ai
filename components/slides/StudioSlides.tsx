"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CircleDashed, GalleryHorizontalEnd, ImageIcon, Loader2, Minus, PenLine, Play, RefreshCw, Shapes, Trash2 } from "lucide-react";
import { ReportErrorButton } from "@/components/support/ReportErrorButton";
import { presentAccount } from "@/lib/account-memory";
import { chooseGenerationLanguage } from "@/lib/generation-language-gate";
import { callDeck, createSlides, deleteSlides, refreshSlides, takeWish, useSlides, useSlidesDecks } from "@/lib/slides/client";
import { DISCIPLINES, FILIERE_LABELS, choiceOf } from "@/lib/slides/constants";
import { picturesOf, preload } from "@/lib/slides/preload";
import type { DeckView, SlidesStatus } from "@/lib/slides/types";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/store/useLanguageStore";
import { Miniature } from "./Miniature";
import { Words } from "./parts";
import { SlidesPresentation } from "./SlidesPresentation";

/**
 * Studio « Slides » — the tile's own panel: it creates the course's deck
 * (one Studio generation), shows how far it is, then its result, a card that
 * opens straight into the presentation. The work goes on when the student
 * leaves the tile (lib/slides/client.ts).
 *
 * The Studio's FR | EN switch says which of the course's two decks is shown:
 * changing it never touches the other one.
 */

const TEXT = {
  fr: {
    kicker: "Présentation",
    title: "Slides",
    lead: "Ton cours devient une présentation illustrée de 12 à 22 slides, à ouvrir en plein écran.",
    features: ["12 illustrations sur mesure", "Schémas, tableaux, scores", "Stylo et surligneur"],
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
    other: { fr: "Tes slides en français sont toujours là.", en: "Tes slides en anglais sont toujours là.", ar: "Tes slides en arabe sont toujours là." },
    openOther: "Les ouvrir",
    remove: "Supprimer",
    removeConfirm: "Supprimer définitivement",
    removeNote: "Tes annotations seront effacées. Recréer les slides de ce cours redonnera les mêmes et comptera une génération.",
    cancel: "Annuler",
    errors: { lost: "Tes slides n'ont pas pu être créés. Réessaie dans un instant.", undeleted: "La suppression n'a pas abouti. Réessaie dans un instant." },
  },
  en: {
    kicker: "Presentation",
    title: "Slides",
    lead: "Your course becomes an illustrated presentation of 12 to 22 slides, to open full screen.",
    features: ["12 custom illustrations", "Diagrams, tables, scores", "Pen and highlighter"],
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
    other: { fr: "Your French slides are still here.", en: "Your English slides are still here.", ar: "Your Arabic slides are still here." },
    openOther: "Open them",
    remove: "Delete",
    removeConfirm: "Delete for good",
    removeNote: "Your annotations will be erased. Creating this course's slides again gives the same ones and counts one generation.",
    cancel: "Cancel",
    errors: { lost: "Your slides could not be created. Try again in a moment.", undeleted: "The deletion did not go through. Try again in a moment." },
  },
} as const;
type PanelText = (typeof TEXT)["fr" | "en"];

const FEATURE_ICONS = [ImageIcon, Shapes, PenLine] as const;
const RELINK_MS = 60_000;

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60";
const PRIMARY = `inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 ${FOCUS}`;
const SECONDARY = `inline-flex items-center gap-2 rounded-xl border border-black/[0.08] bg-white/70 px-4 py-2.5 text-sm font-medium text-foreground transition hover:bg-white disabled:opacity-50 dark:border-white/[0.1] dark:bg-white/[0.04] dark:hover:bg-white/[0.08] ${FOCUS}`;

export function StudioSlides({ courseId, courseTitle, uiLanguage }: { courseId: number; courseTitle: string; uiLanguage: string }) {
  const language = useLanguageStore((state) => state.language);
  // English slides come with English words around them.
  const ui = language === "en" || uiLanguage === "en" ? "en" : "fr";
  const text = TEXT[ui];
  const { status, unreachable, error } = useSlides(courseId, language);
  const decks = useSlidesDecks(courseId);
  /** The deck whose deletion is being asked. */
  const [confirming, setConfirming] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ view: DeckView; account: string } | null>(null);

  const running = status?.running ?? null;
  const current = status?.current ?? null;
  const deckId = current?.deck.deck_id;
  const other = decks.find((deck) => choiceOf(deck.language) !== language);
  // The illustrations that arrive meanwhile reach the deck being presented.
  const presented = opened && status ? { ...opened, view: current && deckId === opened.view.deck.deck_id ? current : opened.view } : null;
  useEffect(() => {
    if (!current) return;
    // The first two slides have their pictures before they are opened.
    preload(picturesOf(current, [0, 1]), "high");
    // Chosen in the list of results: no second click here.
    const act = takeWish(courseId, current.deck.deck_id);
    if (act === "open") setOpened({ view: current, account: presentAccount() ?? "" });
    if (act === "remove") setConfirming(current.deck.deck_id);
  }, [courseId, current]);

  const create = async () => {
    // The question of every Studio generation: the language picked is the one the panel then shows.
    const picked = await chooseGenerationLanguage(text.title);
    if (picked) void createSlides(courseId, picked);
  };
  const remove = () => {
    setConfirming(null);
    void deleteSlides(courseId, language);
  };
  const close = useCallback(() => setOpened(null), []);
  // An illustration that does not load any more: its link is asked again.
  const relinked = useRef(0);
  const relink = useCallback(() => {
    if (Date.now() - relinked.current < RELINK_MS) return;
    relinked.current = Date.now();
    void refreshSlides(courseId, language);
  }, [courseId, language]);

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
                <button type="button" className={SECONDARY} onClick={() => void refreshSlides(courseId, language)}>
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
            {!current ? (
              <>
                <p className="text-xs leading-relaxed text-muted-foreground">{text.cost}</p>
                <button type="button" className={cn(PRIMARY, "mt-3")} onClick={() => void create()}>
                  <GalleryHorizontalEnd className="h-4 w-4" aria-hidden="true" />
                  {text.create}
                </button>
                {other && (
                  <p className="mt-4 text-sm text-muted-foreground">
                    {text.other[other.language]}{" "}
                    <button type="button" onClick={() => callDeck(courseId, other, "open")} className={cn("rounded font-medium text-sky-700 underline-offset-4 hover:underline dark:text-sky-300", FOCUS)}>
                      {text.openOther}
                    </button>
                  </p>
                )}
              </>
            ) : confirming !== deckId ? (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <button type="button" className={cn("-ml-3 inline-flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition hover:text-rose-600 dark:hover:text-rose-300", FOCUS)} onClick={() => setConfirming(deckId ?? null)}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  {text.remove}
                </button>
                <ReportErrorButton place={`${text.title} — ${courseTitle}`} />
              </div>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">{text.removeNote}</p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={remove}
                    className={cn("inline-flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-left text-sm font-medium text-rose-800 transition hover:bg-rose-500/15 dark:text-rose-200", FOCUS)}
                  >
                    <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {text.removeConfirm}
                  </button>
                  <button type="button" onClick={() => setConfirming(null)} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
                    {text.cancel}
                  </button>
                </div>
              </>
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
        <Miniature deck={deck} index={0} images={images} urgent />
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
