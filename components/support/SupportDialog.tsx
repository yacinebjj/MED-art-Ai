"use client";

import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { ArrowLeft, Inbox, LifeBuoy, MessageCircleHeart, Send, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { useBackCloses } from "@/hooks/useBackCloses";
import { useKeyboardInset } from "@/hooks/useKeyboardInset";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { generateId } from "@/lib/generate-id";
import { haptic } from "@/lib/haptics";
import {
  SUPPORT_MAX_TOPICS,
  SUPPORT_MESSAGE_MAX,
  SUPPORT_TOPICS,
  cleanContext,
  cleanText,
  isSupportCategory,
  supportProblem,
  ticketReference,
  type SupportAbout,
  type SupportCategory,
  type SupportRefusal,
  type SupportSendResponse,
  type SupportTicketView,
  type SupportTopic,
  type SupportType,
} from "@/lib/support";
import { currentContext } from "@/lib/support-trace";
import { refusalText, tSupport, type SupportKey } from "@/lib/translations/support";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/AuthProvider";
import { useLanguage } from "@/providers/LanguageProvider";
import { useCockpitStore } from "@/store/useCockpitStore";
import { useCockpitUi, type SupportRequest } from "@/store/useCockpitUi";
import { AboutNote, CategoryField, CategoryLine, ContextNote, MessageField, RatingField, TopicsField } from "./SupportFields";
import { SupportHistory, fetchHistory, markSeen, newsIn, readSeen } from "./SupportHistory";
import { ShotField, pictureIn, useShot } from "./SupportShot";
import styles from "./support.module.css";

/** Long enough for a picture on a slow phone connection. */
const TIMEOUT_MS = 60_000;

// ─── what is being written ───────────────────────────────────────────────────

/** Both messages, kept while the student does something else — also through a new sign-in (sessionStorage: this tab only). The picture is not. */
interface Draft {
  rating: number | null;
  topics: SupportTopic[];
  category: SupportCategory | null;
  /** The lesson a medical error is in, and the words it points at. */
  place: string | null;
  about: SupportAbout | null;
  feedback: string;
  issue: string;
}

const EMPTY: Draft = { rating: null, topics: [], category: null, place: null, about: null, feedback: "", issue: "" };
const draftKey = (userId: string) => `medart:support-draft:${userId}`;

/** What a report was opened on, cut as the server cuts it: shown as it leaves. */
function pointedAt(raw: { place?: unknown; about?: unknown }): Pick<Draft, "place" | "about"> {
  const { place = null, about = null } = cleanContext({ place: raw.place, about: raw.about }, "issue");
  return { place, about };
}

function readDraft(userId: string): Draft {
  try {
    const raw = JSON.parse(sessionStorage.getItem(draftKey(userId)) ?? "null") as Partial<Draft> | null;
    if (!raw) return EMPTY;
    const text = (value: unknown) => (typeof value === "string" ? value.slice(0, SUPPORT_MESSAGE_MAX * 5) : "");
    return {
      rating: [1, 2, 3, 4, 5].includes(raw.rating as number) ? (raw.rating as number) : null,
      topics: SUPPORT_TOPICS.filter((topic) => Array.isArray(raw.topics) && raw.topics.includes(topic)).slice(0, SUPPORT_MAX_TOPICS),
      category: isSupportCategory(raw.category) ? raw.category : null,
      ...pointedAt(raw),
      feedback: text(raw.feedback),
      issue: text(raw.issue),
    };
  } catch {
    return EMPTY;
  }
}

function useDraft(userId: string) {
  const [draft, setDraft] = useState<Draft>(() => readDraft(userId));
  const edit = useCallback((change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change })), []);

  useEffect(() => {
    try {
      if (JSON.stringify(draft) === JSON.stringify(EMPTY)) sessionStorage.removeItem(draftKey(userId));
      else sessionStorage.setItem(draftKey(userId), JSON.stringify(draft));
    } catch {
      // Storage unavailable: kept as long as the page is open.
    }
  }, [draft, userId]);

  return [draft, edit] as const;
}

// ─── sending ─────────────────────────────────────────────────────────────────

type Refusal = { reason: SupportRefusal | "offline" | "network"; retryAfter?: number };

async function post(form: FormData): Promise<SupportSendResponse | Refusal> {
  const abort = new AbortController();
  const timer = window.setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const response = await fetch("/api/support", { method: "POST", body: form, signal: abort.signal });
    const body = (await response.json().catch(() => null)) as SupportSendResponse | null;
    if (body && typeof body.success === "boolean") return body;
    return { reason: response.status === 401 ? "auth" : response.status === 413 ? "image_size" : "server" };
  } catch {
    return { reason: navigator.onLine ? "network" : "offline" };
  } finally {
    window.clearTimeout(timer);
  }
}

const placeholderOf = (type: SupportType, { rating, category }: Draft): SupportKey => {
  if (type === "feedback") return rating === null ? "feedbackPlaceholder" : rating <= 2 ? "feedbackPlaceholder_low" : rating === 3 ? "feedbackPlaceholder_mid" : "feedbackPlaceholder_high";
  return category === "medical" || category === "generation" || category === "audio" || category === "account" || category === "billing" ? `issuePlaceholder_${category}` : "issuePlaceholder";
};

// ─── window ──────────────────────────────────────────────────────────────────

/**
 * « Support & Avis »: an opinion or a problem, sent straight to the team
 * (POST /api/support), and what became of the messages already sent. A dialog
 * on a computer, a sheet on a phone, over the page the student is on. Mounted
 * by SupportHost at the first opening and kept.
 */
export function SupportDialog() {
  const { user } = useAuth();
  // Signed in on every dashboard page; until the session is read, there is nothing to open.
  return user ? <SupportWindow key={user.id} userId={user.id} /> : null;
}

function SupportWindow({ userId }: { userId: string }) {
  const { language } = useLanguage();
  const { toast } = useToast();
  const request = useCockpitUi((state) => state.support);
  const closeSupport = useCockpitUi((state) => state.closeSupport);
  const news = useCockpitStore((state) => state.overview?.supportNews ?? null);

  const [handled, setHandled] = useState<SupportRequest | null>(null);
  const [type, setType] = useState<SupportType>("feedback");
  const [mine, setMine] = useState(false);
  /** The categories are all shown again, on a report opened with one of them. */
  const [choosing, setChoosing] = useState(false);
  const [draft, edit] = useDraft(userId);
  const picture = useShot();
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [sent, setSent] = useState<{ ticket: SupportTicketView; pictureLost: boolean } | null>(null);
  const [tickets, setTickets] = useState<SupportTicketView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [seen, setSeen] = useState(() => readSeen(userId));
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [dropping, setDropping] = useState(false);

  const busy = useRef(false);
  /** One key per message: tried again as it is, it stays one message. */
  const attempt = useRef<{ of: string; key: string } | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const keyboard = useKeyboardInset();
  const precise = useMediaQuery("(hover: hover) and (pointer: fine)");

  // Each opening starts on what it was asked for, without the thanks of the last message.
  if (request && request !== handled) {
    setHandled(request);
    setSent(null);
    setRefusal(null);
    setMine(request.view === "mine");
    if (request.view && request.view !== "mine") setType(request.view);
    setChoosing(false);
    // A new subject takes the place of the last one; the words already written stay.
    if (request.category) edit({ category: request.category, ...pointedAt(request.category === "medical" ? request : {}) });
  }
  useBackCloses(request !== null, closeSupport);

  const pointed = type === "issue" && (draft.about !== null || draft.place !== null);
  const known = { language, place: (type === "issue" && draft.place) || handled?.place, about: (type === "issue" && draft.about) || undefined, reference: handled?.reference };
  const message = type === "feedback" ? draft.feedback : draft.issue;
  const view = mine ? "mine" : sent ? "sent" : type;

  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [view]);

  const loadMine = useCallback(() => {
    setFailed(false);
    fetchHistory()
      .then(({ available, tickets: list }) => {
        if (!available) return setFailed(true);
        const before = readSeen(userId);
        setTickets(list);
        setFresh(newsIn(list, before));
        markSeen(userId, list);
        setSeen(readSeen(userId));
      })
      .catch(() => setFailed(true));
  }, [userId]);

  useEffect(() => {
    if (request && mine) loadMine();
  }, [request, mine, loadMine]);

  async function send() {
    if (busy.current) return;
    const { rating, topics, category, place, about } = draft;
    const problem = supportProblem({ type, rating, category, message });
    if (problem) {
      setRefusal({ reason: problem });
      if (problem === "message_short" || problem === "message_long") field.current?.focus();
      else body.current?.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    busy.current = true;
    setSending(true);
    setRefusal(null);
    const shot = type === "issue" ? picture.shot : null;
    const of = JSON.stringify([type, rating, category, topics, place, about, cleanText(message), shot?.url]);
    if (attempt.current?.of !== of) attempt.current = { of, key: generateId() };
    const form = new FormData();
    form.set("payload", JSON.stringify({ type, rating, category, message, clientKey: attempt.current.key, context: { ...currentContext(known), topics } }));
    if (shot) form.set("screenshot", shot.blob, "capture");

    const answer = await post(form);
    busy.current = false;
    setSending(false);
    /** Closed before the answer: it is said at the top of the page instead. */
    const away = useCockpitUi.getState().support === null;

    if ("success" in answer && answer.success) {
      attempt.current = null;
      haptic([12, 40, 18]);
      setSent({ ticket: answer.ticket, pictureLost: answer.screenshot === "failed" });
      setTickets((list) => list && [answer.ticket, ...list.filter(({ id }) => id !== answer.ticket.id)]);
      if (type === "feedback") edit({ rating: null, topics: [], feedback: "" });
      else {
        edit({ category: null, place: null, about: null, issue: "" });
        picture.clear();
      }
      if (away) toast({ variant: "success", title: tSupport(type === "feedback" ? "sentFeedback" : "sentIssue", language) });
      return;
    }
    const refused: Refusal = { reason: answer.reason, retryAfter: answer.retryAfter };
    setRefusal(refused);
    if (away) toast({ variant: "error", title: tSupport("entry", language), description: refusalText(refused.reason, language, refused.retryAfter) });
  }

  /** Changing what was refused takes the reproach away. */
  function change(next: Partial<Draft>) {
    setRefusal(null);
    edit(next);
  }

  const takesPicture = view === "issue" && !sending;

  function paste(event: ClipboardEvent) {
    const file = takesPicture ? pictureIn(event.clipboardData) : null;
    if (!file) return;
    event.preventDefault();
    picture.take(file);
  }

  /** A file never goes past the window: the browser would open it in place of the app. */
  function drag(event: DragEvent) {
    const { types, files } = event.dataTransfer;
    if (!types.includes("Files")) return;
    event.preventDefault();
    setDropping(takesPicture && event.type === "dragover");
    if (!takesPicture) event.dataTransfer.dropEffect = "none";
    else if (event.type === "drop" && files.length > 0) picture.take(pictureIn(event.dataTransfer) ?? files[0]);
  }

  const tip =
    type === "issue" && (draft.category === "audio" || draft.category === "billing" || (draft.category === "medical" && !pointed)) ? tSupport(`tip_${draft.category}`, language) : undefined;
  const announced = !mine && news !== null && Date.parse(news.at) > seen;

  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && closeSupport()}>
      <DialogContent
        // The student's own words: theirs to copy.
        data-own-text
        data-typing={keyboard > 0 || undefined}
        // Above the lesson read in full screen it can be opened from, below the toasts and the paywall (z-[9999]).
        className={cn(styles.window, "z-[9995] overflow-hidden p-0")}
        overlayClassName="z-[9995]"
        style={keyboard > 0 ? { bottom: keyboard, height: `calc(92dvh - ${keyboard}px)` } : undefined}
        onOpenAutoFocus={(event) => {
          // On the window itself: no keyboard springing up on a phone, no field lit before being chosen.
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus({ preventScroll: true });
        }}
        // Escape closes this window only, not the full-screen lesson under it.
        onEscapeKeyDown={(event) => event.stopPropagation()}
        onPaste={paste}
        onDragOver={drag}
        onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setDropping(false)}
        onDrop={drag}
      >
        <header className="flex shrink-0 items-center gap-2 pb-3 pl-4 pr-12 pt-6 sm:gap-3 sm:pl-6 sm:pr-14 sm:pt-5">
          {mine ? (
            <button
              type="button"
              aria-label={tSupport("back", language)}
              onClick={() => setMine(false)}
              className="press-feedback flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-border/60 text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden />
            </button>
          ) : (
            <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-sm min-[480px]:flex">
              <LifeBuoy className="h-5 w-5" aria-hidden />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-[15px] font-bold leading-tight sm:text-base">{tSupport(mine ? "mine" : "entry", language)}</DialogTitle>
            <DialogDescription className="mt-0.5 truncate text-xs">{tSupport(mine ? "mineSubtitle" : "subtitle", language)}</DialogDescription>
          </div>
          {!mine && (
            <button
              type="button"
              aria-label={announced ? `${tSupport("mine", language)} — ${tSupport("mineNew", language)}` : tSupport("mine", language)}
              onClick={() => setMine(true)}
              className="touch-target press-feedback relative flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-border/60 px-2.5 text-xs font-semibold text-foreground transition-colors sm:px-3 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Inbox className="h-3.5 w-3.5" aria-hidden />
              <span className="hidden min-[340px]:inline">{tSupport("mineButton", language)}</span>
              {announced && <span aria-hidden className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-rose-500 ring-2 ring-card" />}
            </button>
          )}
        </header>

        {view === "mine" ? (
          <div ref={body} className={styles.body}>
            <SupportHistory tickets={tickets} fresh={fresh} failed={failed} onRetry={loadMine} onWrite={() => setMine(false)} language={language} />
          </div>
        ) : view === "sent" && sent ? (
          <>
            <div ref={body} role="status" className={cn(styles.body, "items-center justify-center px-6 py-10 text-center")}>
              <svg viewBox="0 0 72 72" aria-hidden className={styles.done}>
                <circle cx="36" cy="36" r="33" />
                <path d="M22.5 37.5 32 47l18-21" />
              </svg>
              <p className={cn(styles.rise, "mt-6 text-xl font-bold tracking-tight text-foreground")}>{tSupport(sent.ticket.type === "feedback" ? "sentFeedback" : "sentIssue", language)}</p>
              <p className={cn(styles.rise, "mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground")}>{tSupport(sent.ticket.type === "feedback" ? "sentFeedbackBody" : "sentIssueBody", language)}</p>
              {sent.pictureLost && <p className="mt-4 rounded-xl bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200">{tSupport("sentNoShot", language)}</p>}
              <p className={cn(styles.rise, "mt-5 rounded-full bg-muted px-3 py-1.5 text-xs text-muted-foreground")}>
                {tSupport("sentReference", language)} <span className="font-semibold tabular-nums text-foreground">{ticketReference(sent.ticket.id)}</span>
              </p>
            </div>
            <footer className={cn(styles.footer, "flex gap-2")}>
              <Button type="button" variant="outline" className="h-12 flex-1 px-3" onClick={() => setMine(true)}>
                {tSupport("sentFollow", language)}
              </Button>
              <Button type="button" className="h-12 flex-1 px-3" onClick={closeSupport}>
                {tSupport("close", language)}
              </Button>
            </footer>
          </>
        ) : (
          <Tabs.Root
            value={type}
            onValueChange={(next) => {
              setRefusal(null);
              setType(next as SupportType);
            }}
            className="flex min-h-0 flex-1 flex-col"
          >
            <Tabs.List aria-label={tSupport("entry", language)} data-tab={type} className={styles.tabs}>
              <Tabs.Trigger value="feedback" disabled={sending} className={styles.tab}>
                <MessageCircleHeart className="hidden h-4 w-4 min-[375px]:block" aria-hidden />
                {tSupport("tabFeedback", language)}
              </Tabs.Trigger>
              <Tabs.Trigger value="issue" disabled={sending} className={styles.tab}>
                <TriangleAlert className="hidden h-4 w-4 min-[375px]:block" aria-hidden />
                {tSupport("tabIssue", language)}
              </Tabs.Trigger>
            </Tabs.List>

            <div ref={body} data-scroller className={styles.body}>
              <Tabs.Content key={type} value={type} tabIndex={-1} className={styles.panel}>
                <fieldset disabled={sending} className="min-w-0 space-y-5 transition-opacity disabled:opacity-60">
                  {type === "feedback" ? (
                    <RatingField value={draft.rating} onChange={(rating) => change({ rating })} missing={refusal?.reason === "rating"} language={language} />
                  ) : (
                    <>
                      {draft.category === "medical" && pointed && !choosing ? (
                        <CategoryLine category="medical" onChange={() => setChoosing(true)} language={language} />
                      ) : (
                        <CategoryField value={draft.category} onChange={(category) => change({ category })} missing={refusal?.reason === "category"} language={language} />
                      )}
                      {pointed && <AboutNote key={draft.about?.text} about={draft.about} place={draft.place} onRemove={() => change({ place: null, about: null })} language={language} />}
                    </>
                  )}
                  <MessageField
                    type={type}
                    category={draft.category}
                    value={message}
                    onChange={(text) => change({ [type]: text })}
                    placeholder={tSupport(placeholderOf(type, draft), language)}
                    tip={tip}
                    missing={refusal?.reason === "message_short" || refusal?.reason === "message_long"}
                    fieldRef={field}
                    onSubmit={() => void send()}
                    keyboard={keyboard}
                    language={language}
                  />
                  {type === "feedback" ? (
                    <TopicsField value={draft.topics} onChange={(topics) => change({ topics })} language={language} />
                  ) : (
                    <ShotField state={picture} precise={precise} language={language} />
                  )}
                  <ContextNote read={() => currentContext(known)} pointed={type === "issue" && draft.about !== null} language={language} />
                </fieldset>
              </Tabs.Content>
            </div>

            <footer className={styles.footer}>
              {refusal && (
                <p role="alert" key={refusal.reason} className={styles.refusal}>
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  {refusalText(refusal.reason, language, refusal.retryAfter)}
                </p>
              )}
              <Button type="button" className="h-12 w-full text-[15px] font-semibold" isLoading={sending} disabled={picture.preparing} onClick={() => void send()}>
                {!sending && <Send className="h-4 w-4" aria-hidden />}
                {tSupport(sending ? "sending" : type === "feedback" ? "sendFeedback" : "sendIssue", language)}
              </Button>
            </footer>
          </Tabs.Root>
        )}

        {dropping && (
          <div aria-hidden className={styles.drop}>
            {tSupport("shotDrop", language)}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
