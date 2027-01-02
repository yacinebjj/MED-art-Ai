"use client";

import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowDownAZ,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileText,
  Highlighter,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  NotebookPen,
  Plus,
  Search,
  Sparkles,
  Timer,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/Dialog";
import { FullscreenViewerModal } from "@/components/ui/FullscreenViewerModal";
import { useToast } from "@/components/ui/Toast";
import { ErrorState } from "@/components/ui/ErrorState";
import { GlassArt } from "@/components/ui/GlassArt";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useKeyboardInset } from "@/hooks/useKeyboardInset";
import { useRetryWhenOnline } from "@/hooks/useRetryWhenOnline";
import { useStableCallback } from "@/hooks/useStableCallback";
import { cn } from "@/lib/utils";
import { stripHtmlToText } from "@/lib/highlight";
import { useLanguage } from "@/providers/LanguageProvider";
import { tNotes } from "@/lib/translations/notes";
import { NoteCard } from "@/components/notes/NoteCard";
import { NoteEditor } from "@/components/notes/NoteEditor";
import { NoteEditorSkeleton, NoteListSkeleton, NotesPageSkeleton } from "@/components/notes/NotesSkeleton";
import { NoteSummaryButton } from "@/components/notes/NoteSummaryButton";
import { notebook } from "@/lib/notes/notebook";
import {
  dropNoteDraft,
  dropTextBeforeAi,
  keepNoteDraft,
  keepTextBeforeAi,
  notesWithDraft,
  readNoteDraft,
  readTextBeforeAi,
  storedNoteTitle,
} from "@/lib/notes/note-drafts";
import { sanitizeNoteHtml } from "@/lib/notes/sanitize-note-html";
import { useTabMemory } from "@/lib/tab-memory";
import { CyberHeader, CyberPanel, CyberStage, SegmentedControl } from "@/components/cyber/primitives";
import { useStoredPreference } from "@/components/cyber/hooks";
import { useTourBlocker } from "@/lib/onboarding/onboarding-context";
import type { UserNote } from "@/types/user-notes";

const SIDEBAR_WIDTH = 320;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const NO_NOTES: UserNote[] = [];
/** The note is kept on this device this long after the last keystroke, and sent to the account a little later. */
const KEEP_DRAFT_AFTER_MS = 400;
const AUTOSAVE_AFTER_MS = 2_500;
/** A draft left by another visit is sent by itself only once it is this old: a younger one may belong to another tab still writing it. */
const LEFT_DRAFT_MIN_AGE_MS = 60_000;

const NOTE_FILTERS = ["all", "recent", "module"] as const;
type NoteFilter = (typeof NOTE_FILTERS)[number];
const NOTE_SORTS = ["updated", "alpha", "length"] as const;
type NoteSort = (typeof NOTE_SORTS)[number];

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function NotesPageContent() {
  const { toast } = useToast();
  const { language } = useLanguage();
  const fr = language === "fr";
  const searchParams = useSearchParams();
  const deepLinkedNoteId = searchParams.get("noteId");
  // On mobile the list and the editor share one view: no auto-open of the first note there.
  const isDesktopOrTablet = useMediaQuery("(min-width: 768px)");
  const noteToOpen = (list: UserNote[]) => list.find((n) => n.id === deepLinkedNoteId) ?? (isDesktopOrTablet ? list[0] : undefined);
  // The notes are held in memory (lib/notes/notebook.ts): the tab opens on them
  // at once, then checks them with the server.
  const { account, signedOut, value: heldNotes } = useTabMemory(notebook);
  const [unreachable, setUnreachable] = useState(false);
  const notes = heldNotes ?? NO_NOTES;
  const loading = heldNotes === null && !unreachable;
  // The server could not answer and nothing is held: said as such, never « Ton carnet est vide ».
  const loadFailed = heldNotes === null && unreachable;
  const [loadAttempt, setLoadAttempt] = useState(0);
  const reload = useStableCallback(() => {
    setUnreachable(false);
    setLoadAttempt((n) => n + 1);
  });
  useRetryWhenOnline(unreachable, reload);
  const setNotes = (next: UserNote[] | ((current: UserNote[]) => UserNote[])) => notebook.update(account, next);
  const [openedOn] = useState(() => (heldNotes ? noteToOpen(heldNotes) : undefined));
  // A link to a note this device does not know yet: its answer is waited for.
  const [awaitsLinked, setAwaitsLinked] = useState(deepLinkedNoteId !== null && openedOn?.id !== deepLinkedNoteId);
  const [selectedId, setSelectedId] = useState<string | null>(awaitsLinked ? null : (openedOn?.id ?? null));
  const [draftTitle, setDraftTitle] = useState(awaitsLinked ? "" : (openedOn?.title ?? ""));
  const [draftContent, setDraftContent] = useState(awaitsLinked ? "" : (openedOn?.content ?? "")); // rich HTML (colors/tables) kept as-is
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useStoredPreference<NoteFilter>("medart:notes-filter", "all", NOTE_FILTERS);
  const [sort, setSort] = useStoredPreference<NoteSort>("medart:notes-sort", "updated", NOTE_SORTS);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  // Notes being saved right now: the open one, or one just left.
  const [savingIds, setSavingIds] = useState<readonly string[]>([]);
  const isSaving = selectedId !== null && savingIds.includes(selectedId);
  // A save found the note changed elsewhere: the editor is locked while that is sorted out.
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const isResolvingConflict = resolvingId !== null && resolvingId === selectedId;
  // Notes whose last words are not on the account yet (save-status pill, badge on the card).
  const [unsavedIds, setUnsavedIds] = useState<readonly string[]>([]);
  const saveError = selectedId !== null && unsavedIds.includes(selectedId);
  const [draftIsKept, setDraftIsKept] = useState(true);
  // The open note's text from before « Organiser avec l'IA », as long as it can be taken back.
  const [beforeAi, setBeforeAi] = useState<string | null>(null);
  // The note « Organiser avec l'IA » is working on: only that one is locked, the others can be written in.
  const [organizingId, setOrganizingId] = useState<string | null>(null);
  const isOrganizing = organizingId !== null && organizingId === selectedId;
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [renamingNote, setRenamingNote] = useState<UserNote | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [isRenaming, setIsRenaming] = useState(false);
  const [confirmDeleteNote, setConfirmDeleteNote] = useState<UserNote | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // The editor's latest text and note, for a save that has to merge after a 409
  // (typing — or opening another note — goes on while a save is in flight).
  const draftContentRef = useRef(draftContent);
  draftContentRef.current = draftContent;
  const draftTitleRef = useRef(draftTitle);
  draftTitleRef.current = draftTitle;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  // iOS Safari: keep the save bar above the virtual keyboard.
  const keyboardInset = useKeyboardInset();

  const selectedNote = notes.find((n) => n.id === selectedId) ?? null;
  const selectedOriginalContent = selectedNote ? selectedNote.content : "";
  const isDirty = selectedNote ? storedNoteTitle(draftTitle) !== storedNoteTitle(selectedNote.title) || draftContent !== selectedOriginalContent : false;
  useTourBlocker(loading || isDirty || isSaving || organizingId !== null || isCreating || isFullscreen || deletingId !== null);
  const isBeingEditedRef = useRef(false);
  isBeingEditedRef.current = isDirty || isOrganizing;
  const noteToOpenRef = useRef(noteToOpen);
  noteToOpenRef.current = noteToOpen;

  /**
   * The server's list takes the place of the one in memory; the open note
   * follows. Being edited, it keeps the version its draft started from: its
   * save then finds what changed elsewhere and merges it (handleSave).
   */
  function takeAnswer(current: UserNote[], answer: UserNote[]): UserNote[] {
    const open = current.find((n) => n.id === selectedIdRef.current);
    if (!open) return answer;
    const now = answer.find((n) => n.id === open.id);
    if (isBeingEditedRef.current) return now ? answer.map((n) => (n === now ? open : n)) : [open, ...answer];
    if (!now) {
      const instead = noteToOpenRef.current(answer);
      if (instead) selectNote(instead);
      else setSelectedId(null);
    } else if (now.title !== open.title || now.content !== open.content) {
      setDraftTitle(now.title);
      setDraftContent(now.content);
    }
    return answer;
  }

  useEffect(() => {
    if (account === null && !signedOut) return;
    let cancelled = false;
    void (account === null ? Promise.resolve(false) : notebook.refresh(account, (current, answer) => (cancelled ? answer : takeAnswer(current, answer)))).then((answered) => {
      if (cancelled) return;
      setUnreachable(!answered);
      setAwaitsLinked(false);
      const initial = selectedIdRef.current === null ? noteToOpenRef.current(notebook.read(account) ?? NO_NOTES) : undefined;
      if (initial) selectNote(initial);
      if (answered) void sendLeftDrafts();
    });
    return () => {
      cancelled = true;
    };
    // Runs once per visit to resume/deep-link into a note (and again when a failed load is retried).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, signedOut, loadAttempt]);

  // The page opened on a note held in memory: what had been written in it and never saved comes back before it is seen.
  useLayoutEffect(() => {
    if (!openedOn || !account || selectedIdRef.current !== openedOn.id) return;
    if (readNoteDraft(account, openedOn.id)) selectNote(openedOn);
    else setBeforeAi(readTextBeforeAi(account, openedOn.id));
    // Once, on the note the page opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Plain text of every note, computed once per notes change (search, previews, badges, stats).
  const plainById = useMemo(() => {
    const map = new Map<string, string>();
    for (const note of notes) map.set(note.id, stripHtmlToText(note.content));
    return map;
  }, [notes]);

  const totalWords = useMemo(() => {
    let sum = 0;
    plainById.forEach((text) => {
      sum += countWords(text);
    });
    return sum;
  }, [plainById]);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = Date.now();
    const list = notes.filter((n) => {
      if (filter === "recent" && !(now - new Date(n.updatedAt).getTime() < WEEK_MS)) return false;
      if (filter === "module" && n.moduleId === null) return false;
      if (!q) return true;
      return n.title.toLowerCase().includes(q) || (plainById.get(n.id) ?? "").toLowerCase().includes(q);
    });
    if (sort === "alpha") list.sort((a, b) => a.title.localeCompare(b.title, language));
    else if (sort === "length") list.sort((a, b) => countWords(plainById.get(b.id) ?? "") - countWords(plainById.get(a.id) ?? ""));
    else list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    return list;
  }, [notes, searchQuery, filter, sort, plainById, language]);

  const recentCount = useMemo(() => notes.filter((n) => Date.now() - new Date(n.updatedAt).getTime() < WEEK_MS).length, [notes]);
  const moduleCount = useMemo(() => notes.filter((n) => n.moduleId !== null).length, [notes]);

  // Live counters for the note being edited.
  const draftPlain = useMemo(() => stripHtmlToText(draftContent), [draftContent]);
  const draftWords = countWords(draftPlain);
  const draftChars = draftPlain.replace(/\s/g, "").length;
  const draftReadMinutes = Math.max(1, Math.round(draftWords / 200));

  // Notes written in during this visit: coming back to one of them is no news.
  const writtenHereRef = useRef(new Set<string>());

  /** What is being written, kept on this device right now. */
  const keepDraftNow = useStableCallback(() => {
    if (!account || !selectedNote || !isDirty) return;
    writtenHereRef.current.add(selectedNote.id);
    const { title, content, updatedAt } = selectedNote;
    setDraftIsKept(keepNoteDraft(account, selectedNote.id, { title: draftTitle, content: draftContent, base: { title, content, updatedAt } }));
  });

  /** Before the editor shows something else, or the page is left: what was being written is kept here and sent to the account. */
  const leaveNote = useStableCallback(() => {
    if (!selectedNote || !isDirty) return;
    keepDraftNow();
    void saveNote(selectedNote, draftTitle, draftContent, { quiet: true });
  });

  function selectNote(note: UserNote, { leaving = true }: { leaving?: boolean } = {}) {
    if (leaving && note.id !== selectedIdRef.current) leaveNote();
    const kept = account ? readNoteDraft(account, note.id) : null;
    const draft = kept && (storedNoteTitle(kept.title) !== storedNoteTitle(note.title) || kept.content !== note.content) ? kept : null;
    if (account && kept && !draft) dropNoteDraft(account, note.id);
    if (draft) {
      // The note goes back to the version this draft was started from: its save then finds what changed elsewhere since, and merges it.
      if (draft.base.updatedAt !== note.updatedAt) setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, ...draft.base } : n)));
      if (!writtenHereRef.current.has(note.id)) {
        writtenHereRef.current.add(note.id);
        toast({ variant: "info", title: tNotes("toastDraftRestoredTitle", language), description: tNotes("toastDraftRestoredBody", language) });
      }
    }
    setSelectedId(note.id);
    setDraftTitle(draft?.title ?? note.title);
    setDraftContent(draft?.content ?? note.content);
    setBeforeAi(account ? readTextBeforeAi(account, note.id) : null);
    setIsFullscreen(false);
  }

  function closeNote() {
    leaveNote();
    setSelectedId(null);
  }

  async function handleCreate() {
    const settled = notebook.hold();
    setIsCreating(true);
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Nouvelle note", content: "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data?.error ?? "La création de la note a échoué.");

      const created: UserNote = data.note;
      setNotes((prev) => [created, ...prev.filter((n) => n.id !== created.id)]);
      selectNote(created);
      // The others could not be read earlier: asked for again, or this one would look like the only note.
      if (loadFailed) reload();
    } catch (error) {
      toast({ variant: "error", title: tNotes("toastErrorTitle", language), description: error instanceof Error ? error.message : tNotes("toastErrorUnknown", language) });
    } finally {
      settled();
      setIsCreating(false);
    }
  }

  /** PUT /api/notes/[id]; returns the response with its parsed body. */
  async function putNote(id: string, body: { title: string; content?: string; expectedUpdatedAt?: string }) {
    const res = await fetch(`/api/notes/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  }

  /**
   * The save hit a note changed elsewhere (another tab or device) since it was
   * opened, and the change can't be merged: nothing is overwritten. The
   * student's version becomes a new note — opened in place, editor
   * untouched, if the student is still on that note — and the original
   * keeps the other version.
   */
  async function keepBothVersions(original: UserNote, current: { title: string; content: string; updatedAt: string }, title: string, draft: string) {
    const res = await fetch("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: `${title.trim() || "Note sans titre"} (${tNotes("conflictCopySuffix", language)})`, content: draft }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data?.error ?? "L'enregistrement a échoué.");
    const created: UserNote = data.note;
    setNotes((prev) => [created, ...prev.map((n) => (n.id === original.id ? { ...n, title: current.title, content: current.content, updatedAt: current.updatedAt } : n))]);
    if (selectedIdRef.current === original.id) {
      setSelectedId(created.id);
      setDraftTitle(created.title);
    }
    toast({ variant: "warning", title: tNotes("toastNoteConflictTitle", language), description: tNotes("toastNoteConflictBody", language) });
  }

  // The page was left: a save that ends after that sends what was written meanwhile itself.
  const leftRef = useRef(false);
  // Never two saves of one note at the same time: the second would take the first for a change made elsewhere.
  const savingRef = useRef(new Set<string>());
  // The text last sent for a note, until the server's answer is in: an answer lost on the way is then recognized.
  const sentRef = useRef(new Map<string, string>());
  // The save that failed last: not tried again by itself until something changes or the network is back.
  const failedSaveRef = useRef<{ id: string; title: string; content: string } | null>(null);

  /**
   * Saves `draft` as the new version of `note`, the one it was started from.
   * `quiet`: by itself while the student writes or when they leave the note.
   * The status pill tells how it goes, without a toast, and the title being
   * typed is left alone.
   */
  async function saveNote(note: UserNote, sentTitle: string, sentDraft: string, { quiet = false }: { quiet?: boolean } = {}): Promise<void> {
    if (savingRef.current.has(note.id)) return;
    savingRef.current.add(note.id);
    let title = sentTitle;
    let draft = sentDraft;
    /** Written while this save was on its way, in a note left since: sent next. */
    let next: { note: UserNote; title: string; content: string } | null = null;
    // Whether the editor still shows this note when the answer comes back.
    const stillOpen = () => !leftRef.current && selectedIdRef.current === note.id;
    const lostSave = sentRef.current.get(note.id);
    sentRef.current.set(note.id, draft);
    const settled = notebook.hold();
    setSavingIds((ids) => [...ids, note.id]);
    setUnsavedIds((ids) => ids.filter((id) => id !== note.id));
    try {
      // Saved only if the note is still the version this draft started from.
      let saved = draft;
      let refreshed = false;
      let { res, data } = await putNote(note.id, { title, content: draft, expectedUpdatedAt: note.updatedAt });
      const isConflict = () => res.status === 409 && data?.conflict === true && typeof data.note?.content === "string";

      if (isConflict()) {
        // Changed elsewhere since it was opened. The editor is locked until
        // this is sorted out, and what was typed during the save is included.
        if (stillOpen()) setResolvingId(note.id);
        draft = stillOpen() ? draftContentRef.current : ((account ? readNoteDraft(account, note.id)?.content : null) ?? draft);
        const current = data.note as { title: string; content: string; updatedAt: string };
        const editedHere = draft !== note.content;
        // A title left untouched here keeps the one it has now (renamed elsewhere).
        if (title === note.title) title = current.title;
        let mergeable = true;
        if (current.content === lostSave || draft.startsWith(current.content)) {
          // What the server holds is an earlier state of this very text (a save whose answer never arrived): nothing to merge.
          saved = draft;
        } else if (!editedHere) {
          // Nothing edited here (a title change at most): the other version's text is kept.
          saved = current.content;
          refreshed = saved !== draft;
        } else if (current.content.startsWith(note.content)) {
          // Only appended to elsewhere — a selection added from a module, or nothing
          // at all when just its title changed: kept after the draft.
          saved = draft + current.content.slice(note.content.length);
        } else {
          mergeable = false;
        }
        if (mergeable) {
          ({ res, data } = await putNote(note.id, { title, content: saved, expectedUpdatedAt: current.updatedAt }));
        }
        if (isConflict()) {
          const latest = data.note as { title: string; content: string; updatedAt: string };
          if (!editedHere) {
            // Changed yet again, and nothing here to keep but a title: show the latest version.
            setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, title: latest.title, content: latest.content, updatedAt: latest.updatedAt } : n)));
            if (stillOpen()) setDraftContent(latest.content);
            sentRef.current.delete(note.id);
            if (account) dropNoteDraft(account, note.id);
            toast({ variant: "warning", title: tNotes("toastNoteConflictTitle", language), description: tNotes("toastNoteRefreshedBody", language) });
            return;
          }
          // A real concurrent edit: keep both versions.
          await keepBothVersions(note, latest, title, draft);
          sentRef.current.delete(note.id);
          if (account) dropNoteDraft(account, note.id);
          return;
        }
      }
      if (!res.ok || !data.success) throw new Error(data?.error ?? "L'enregistrement a échoué.");

      sentRef.current.delete(note.id);
      if (failedSaveRef.current?.id === note.id) failedSaveRef.current = null;
      const finalTitle = storedNoteTitle(title);
      const updatedAt: string = data.updatedAt ?? new Date().toISOString();
      const version = { title: finalTitle, content: saved, updatedAt };
      setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, ...version } : n)));
      if (stillOpen()) {
        // Never over a title being typed: only the student's own click on « Sauvegarder » tidies it, or a rename made elsewhere.
        if (draftTitleRef.current === sentTitle && (!quiet || title !== sentTitle)) setDraftTitle(finalTitle);
        // The editor shows the merged text too, or the next save would erase the additions again.
        if (saved !== draft) setDraftContent(saved);
      }
      if (account) {
        // What was written meanwhile is kept with the version it now builds on; nothing more: the account has it all.
        const written = stillOpen() ? { title: draftTitleRef.current, content: saved !== draft ? saved : draftContentRef.current } : readNoteDraft(account, note.id);
        if (written && (written.content !== (stillOpen() ? saved : draft) || storedNoteTitle(written.title) !== storedNoteTitle(sentTitle))) {
          keepNoteDraft(account, note.id, { title: written.title, content: written.content, base: version });
          if (!stillOpen()) next = { note: { ...note, ...version }, title: written.title, content: written.content };
        } else {
          dropNoteDraft(account, note.id);
        }
      }
      if (refreshed) {
        toast({ variant: "success", title: tNotes("toastNoteSaved", language), description: tNotes("toastNoteRefreshedBody", language) });
      } else if (saved !== draft) {
        toast({ variant: "success", title: tNotes("toastNoteMergedTitle", language), description: tNotes("toastNoteMergedBody", language) });
      } else if (!quiet) {
        toast({ variant: "success", title: tNotes("toastNoteSaved", language) });
      }
    } catch (error) {
      failedSaveRef.current = { id: note.id, title: sentTitle, content: sentDraft };
      setUnsavedIds((ids) => (ids.includes(note.id) ? ids : [...ids, note.id]));
      if (!quiet) toast({ variant: "error", title: tNotes("toastErrorTitle", language), description: error instanceof Error ? error.message : tNotes("toastErrorUnknown", language) });
    } finally {
      settled();
      savingRef.current.delete(note.id);
      setSavingIds((ids) => ids.filter((id) => id !== note.id));
      setResolvingId((id) => (id === note.id ? null : id));
    }
    if (next) await saveNote(next.note, next.title, next.content, { quiet: true });
  }

  async function handleSave() {
    if (selectedNote) await saveNote(selectedNote, draftTitle, draftContent);
  }

  /** Words left on this device by an earlier visit (no network, closed app), in notes that are not open: sent now, one note at a time. */
  async function sendLeftDrafts() {
    if (!account) return;
    for (const id of notesWithDraft(account)) {
      const draft = readNoteDraft(account, id);
      const note = (notebook.read(account) ?? NO_NOTES).find((n) => n.id === id);
      if (!draft || !note || id === selectedIdRef.current) continue;
      if (Date.now() - draft.savedAt < LEFT_DRAFT_MIN_AGE_MS) continue;
      await saveNote({ ...note, ...draft.base }, draft.title, draft.content, { quiet: true });
    }
  }

  // The note being written: kept on this device a moment after the last keystroke…
  const keptForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!account || !selectedId) return;
    if (!isDirty) {
      // Back to what the account has: nothing is left to keep.
      if (keptForRef.current === selectedId) dropNoteDraft(account, selectedId);
      keptForRef.current = null;
      return;
    }
    keptForRef.current = selectedId;
    const timer = window.setTimeout(keepDraftNow, KEEP_DRAFT_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [account, selectedId, isDirty, draftTitle, draftContent, keepDraftNow]);

  // …then sent to the account by itself. A save that failed waits for a new word, the network or « Sauvegarder ».
  const autosave = useStableCallback(() => {
    if (selectedNote && isDirty) void saveNote(selectedNote, draftTitle, draftContent, { quiet: true });
  });
  useEffect(() => {
    if (!isDirty || isSaving) return;
    const failed = failedSaveRef.current;
    if (failed && failed.id === selectedId && failed.title === draftTitle && failed.content === draftContent) return;
    const timer = window.setTimeout(autosave, AUTOSAVE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [isDirty, isSaving, selectedId, draftTitle, draftContent, autosave]);

  const whenBackOnline = useStableCallback(() => {
    failedSaveRef.current = null;
    autosave();
    void sendLeftDrafts();
  });
  const whenHidden = useStableCallback(() => {
    if (document.visibilityState === "hidden") leaveNote();
  });
  useEffect(() => {
    leftRef.current = false;
    window.addEventListener("online", whenBackOnline);
    window.addEventListener("pagehide", keepDraftNow);
    document.addEventListener("visibilitychange", whenHidden);
    return () => {
      window.removeEventListener("online", whenBackOnline);
      window.removeEventListener("pagehide", keepDraftNow);
      document.removeEventListener("visibilitychange", whenHidden);
      // Another page of MedArt is opened: the note is left like any other.
      leaveNote();
      leftRef.current = true;
    };
  }, [whenBackOnline, whenHidden, keepDraftNow, leaveNote]);

  // Ctrl/Cmd + S saves the open note.
  const saveRef = useRef(handleSave);
  saveRef.current = handleSave;
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveRef.current();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  async function handleOrganizeByAI() {
    const rawText = stripHtmlToText(draftContent).trim();
    if (!rawText || !selectedNote) return;
    const note = selectedNote;
    const textBefore = draftContent;

    setOrganizingId(note.id);
    try {
      const res = await fetch("/api/notes/organize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: rawText }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error ?? "L'organisation par l'IA a échoué.");

      const organized = sanitizeNoteHtml(String(data.organizedContent ?? ""));
      if (!organized.trim()) throw new Error("L'organisation par l'IA a échoué.");
      if (account) keepTextBeforeAi(account, note.id, textBefore);
      if (!leftRef.current && selectedIdRef.current === note.id) {
        setBeforeAi(textBefore);
        setDraftContent(organized);
      } else {
        // The student went on to another note or page meanwhile: the result goes to the note it was asked for, never into the open one.
        const now = (notebook.read(account) ?? NO_NOTES).find((n) => n.id === note.id);
        if (now && account) {
          const title = readNoteDraft(account, now.id)?.title ?? now.title;
          keepNoteDraft(account, now.id, { title, content: organized, base: { title: now.title, content: now.content, updatedAt: now.updatedAt } });
          await saveNote(now, title, organized, { quiet: true });
        }
      }
      toast({ variant: "success", title: `✨ ${tNotes("organizeSuccessToast", language)}` });
    } catch (error) {
      toast({ variant: "error", title: tNotes("toastErrorTitle", language), description: error instanceof Error ? error.message : tNotes("toastErrorUnknown", language) });
    } finally {
      setOrganizingId(null);
    }
  }

  function handleRestoreBeforeAi() {
    if (beforeAi === null || !selectedNote) return;
    const id = selectedNote.id;
    const organized = draftContent;
    setDraftContent(beforeAi);
    setBeforeAi(null);
    if (account) dropTextBeforeAi(account, id);
    toast({
      variant: "success",
      title: tNotes("toastBeforeAiRestored", language),
      // What was written since the AI's pass is not lost to a wrong tap either.
      action: {
        label: tNotes("undo", language),
        onClick: () => {
          if (leftRef.current || selectedIdRef.current !== id) return;
          setDraftContent(organized);
          setBeforeAi(beforeAi);
          if (account) keepTextBeforeAi(account, id, beforeAi);
        },
      },
    });
  }

  async function handleDeleteNoteById(id: string) {
    const settled = notebook.hold();
    setDeletingId(id);
    try {
      const res = await fetch(`/api/notes/${id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data?.error ?? "La suppression a échoué.");

      const remaining = notes.filter((n) => n.id !== id);
      setNotes((prev) => prev.filter((n) => n.id !== id));
      if (account) {
        dropNoteDraft(account, id);
        dropTextBeforeAi(account, id);
      }
      setUnsavedIds((ids) => ids.filter((other) => other !== id));
      if (selectedIdRef.current === id) {
        if (remaining.length > 0) {
          selectNote(remaining[0], { leaving: false });
        } else {
          setSelectedId(null);
          setDraftTitle("");
          setDraftContent("");
          setIsFullscreen(false);
        }
      }
      toast({ variant: "success", title: tNotes("toastNoteDeleted", language) });
    } catch (error) {
      toast({ variant: "error", title: tNotes("toastErrorTitle", language), description: error instanceof Error ? error.message : tNotes("toastErrorUnknown", language) });
    } finally {
      settled();
      setDeletingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDeleteNote) return;
    const id = confirmDeleteNote.id;
    setConfirmDeleteNote(null);
    await handleDeleteNoteById(id);
  }

  function openRenameDialog(note: UserNote) {
    setRenamingNote(note);
    setRenameValue(note.title);
  }

  async function handleRenameSubmit() {
    if (!renamingNote || renameValue.trim().length === 0) return;
    const note = renamingNote;
    const nextTitle = renameValue.trim();
    const settled = notebook.hold();
    setIsRenaming(true);
    try {
      // The title alone is sent: this used to send the page's copy of the text
      // too, which erased anything added to the note elsewhere since it loaded.
      let { res, data } = await putNote(note.id, { title: nextTitle, expectedUpdatedAt: note.updatedAt });
      // Changed elsewhere meanwhile: renamed all the same, but this page's copy
      // keeps the version its text comes from, so its next save merges instead
      // of overwriting what was added.
      const changedElsewhere = res.status === 409 && data?.conflict === true;
      if (changedElsewhere) ({ res, data } = await putNote(note.id, { title: nextTitle }));
      if (!res.ok || !data.success) throw new Error(data?.error ?? "Le renommage a échoué.");

      const updatedAt: string = data.updatedAt ?? new Date().toISOString();
      setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, title: nextTitle, ...(changedElsewhere ? {} : { updatedAt }) } : n)));
      if (selectedIdRef.current === note.id) setDraftTitle(nextTitle);
      setRenamingNote(null);
      toast({ variant: "success", title: tNotes("toastNoteRenamed", language) });
    } catch (error) {
      toast({ variant: "error", title: tNotes("toastErrorTitle", language), description: error instanceof Error ? error.message : tNotes("toastErrorUnknown", language) });
    } finally {
      settled();
      setIsRenaming(false);
    }
  }

  const iconButton =
    "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40 md:h-9 md:w-9";

  // A note opened by the student settles in; the one the page opens on is simply there.
  const pageIsDrawn = useRef(false);
  useEffect(() => {
    pageIsDrawn.current = true;
  }, []);

  // Shared between the inline panel AND the fullscreen portal below — one implementation, two mounts.
  const editorContent = selectedNote && (
    <motion.div
      key={selectedNote.id}
      initial={pageIsDrawn.current ? { opacity: 0, y: 6 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex items-center gap-1.5">
        <button type="button" aria-label={tNotes("backToListAriaLabel", language)} onClick={closeNote} className={cn(iconButton, "md:hidden")}>
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <input
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            placeholder={tNotes("titlePlaceholder", language)}
            className="w-full bg-transparent text-xl font-black tracking-tight text-white outline-none placeholder:text-slate-600 sm:text-2xl"
          />
        </div>
        <button
          type="button"
          aria-label={isFullscreen ? tNotes("exitFullscreenAriaLabel", language) : tNotes("fullscreenAriaLabel", language)}
          onClick={() => setIsFullscreen((v) => !v)}
          className={iconButton}
        >
          {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>
        <button
          type="button"
          aria-label={tNotes("deleteNoteAriaLabel", language)}
          onClick={() => setConfirmDeleteNote(selectedNote)}
          disabled={deletingId === selectedNote.id}
          className={cn(iconButton, "hover:bg-rose-500/15 hover:text-rose-300")}
        >
          {deletingId === selectedNote.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
        </button>
      </div>

      {/* Persistent status badges — the save state is always on screen, never only a toast. */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-bold" aria-live="polite" role="status">
        {isSaving ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-2.5 py-1 text-cyan-200">
            <Loader2 className="h-3 w-3 animate-spin" />
            {tNotes("savingLabel", language)}
          </span>
        ) : saveError ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/40 bg-rose-500/10 px-2.5 py-1 text-rose-200">
            <AlertCircle className="h-3 w-3" />
            {tNotes(draftIsKept ? "saveErrorKeptLabel" : "saveErrorLabel", language)}
          </span>
        ) : isDirty ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-amber-200">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
            {tNotes("unsavedChanges", language)}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 text-emerald-200">
            <CheckCircle2 className="h-3 w-3" />
            {tNotes("savedLabel", language)}
          </span>
        )}
        {selectedNote.moduleTitle && (
          <span className="inline-flex items-center gap-1 rounded-full border border-violet-400/30 bg-violet-400/10 px-2.5 py-1 text-violet-200">
            <Layers className="h-3 w-3" />
            {selectedNote.moduleTitle}
          </span>
        )}
        {isOrganizing && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-fuchsia-400/30 bg-fuchsia-400/10 px-2.5 py-1 text-fuchsia-200">
            <Sparkles className="h-3 w-3 animate-pulse" />
            {tNotes("organizingLabel", language)}
          </span>
        )}
        {beforeAi !== null && !isOrganizing && (
          <button
            type="button"
            onClick={handleRestoreBeforeAi}
            className="touch-target relative inline-flex min-h-7 items-center gap-1.5 rounded-full border border-fuchsia-400/40 bg-fuchsia-500/10 px-2.5 py-1 text-fuchsia-100 transition-colors hover:bg-fuchsia-500/20"
          >
            <Undo2 className="h-3 w-3" />
            {tNotes("restoreBeforeAi", language)}
          </button>
        )}
      </div>

      <NoteEditor value={draftContent} onChange={setDraftContent} disabled={isOrganizing || isResolvingConflict} />

      {/* The shell already ends this page above the floating bottom nav (--dock-clearance). */}
      <div className="mt-4 flex shrink-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-500">
          <span className="flex items-center gap-1">
            <Type className="h-3 w-3 text-cyan-300/70" />
            {draftWords} {fr ? "mots" : "words"}
          </span>
          <span className="flex items-center gap-1">
            <FileText className="h-3 w-3 text-cyan-300/70" />
            {draftChars} {fr ? "caractères" : "characters"}
          </span>
          <span className="flex items-center gap-1">
            <Timer className="h-3 w-3 text-cyan-300/70" />~{draftReadMinutes} min {fr ? "de lecture" : "read"}
          </span>
          <span className="hidden items-center gap-1 sm:flex">
            <kbd className="rounded border border-white/15 px-1 font-mono text-[10px]">Ctrl</kbd>+<kbd className="rounded border border-white/15 px-1 font-mono text-[10px]">S</kbd>
            {fr ? "pour sauvegarder" : "to save"}
          </span>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              data-tour="notes-ai"
              onClick={handleOrganizeByAI}
              disabled={organizingId !== null || draftPlain.trim().length === 0}
              className="group relative flex h-10 w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-fuchsia-400/40 bg-fuchsia-500/10 px-3.5 text-xs font-bold text-fuchsia-100 transition-[background-color,box-shadow] hover:bg-fuchsia-500/20 hover:shadow-[0_0_22px_rgba(217,70,239,0.3)] disabled:cursor-not-allowed disabled:opacity-50 sm:h-9 sm:w-auto"
            >
              <span aria-hidden className="cyber-sheen" />
              {isOrganizing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {isOrganizing ? tNotes("organizingLabel", language) : tNotes("organizeButton", language)}
            </button>
            <NoteSummaryButton getPlainText={() => draftPlain} />
          </div>

          <button
            type="button"
            data-tour="notes-save"
            onClick={handleSave}
            disabled={isSaving || !isDirty}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-300 to-sky-400 px-5 text-sm font-black text-slate-950 shadow-[0_0_22px_rgba(34,211,238,0.35)] transition-[transform,opacity] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none sm:h-9 sm:w-auto"
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            {tNotes("saveButton", language)}
          </button>
        </div>
      </div>
    </motion.div>
  );

  return (
    <CyberStage
      accent="violet"
      className="mx-auto flex h-full max-w-7xl flex-col overflow-hidden"
      style={keyboardInset > 0 ? { paddingBottom: keyboardInset } : undefined}
    >
      <CyberHeader
        className="shrink-0"
        icon={NotebookPen}
        kicker={fr ? "Carnet de bord" : "Logbook"}
        title={tNotes("pageTitle", language)}
        subtitle={tNotes("pageSubtitle", language)}
        actions={
          <>
            {!loading && notes.length > 0 && (
              <div className="hidden items-center gap-2 sm:flex">
                <span className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-bold text-slate-300">
                  <b className="text-white">{notes.length}</b> notes
                </span>
                <span className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-bold text-slate-300">
                  <b className="text-white">{totalWords.toLocaleString(language)}</b> {fr ? "mots" : "words"}
                </span>
              </div>
            )}
            <Link
              href="/dashboard/notes/highlights"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-violet-400/40 bg-violet-500/15 px-3 text-xs font-bold text-violet-100 transition-colors hover:bg-violet-500/25"
            >
              <Highlighter className="h-3.5 w-3.5" />
              {tNotes("highlightsTitle", language)}
            </Link>
          </>
        }
      />

      {/*
        Master-detail: below md exactly one pane shows (list, or the editor
        with its own back button); from md up both sit side by side and the
        sidebar's width animates when collapsed.
      */}
      <div className="mt-4 flex min-h-0 flex-1 flex-col gap-3 md:flex-row sm:mt-5">
        <motion.div
          initial={false}
          animate={isDesktopOrTablet ? { width: isSidebarCollapsed ? 0 : SIDEBAR_WIDTH } : { width: "100%" }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          // max-md:flex-1: on phones this pane needs a real height for its list to scroll.
          className={cn("min-h-0 w-full overflow-hidden max-md:flex-1 md:shrink-0", selectedId ? "hidden md:block" : "block")}
        >
          <CyberPanel data-tour="notes-list" className="flex h-full min-h-0 w-full flex-col p-3" style={isDesktopOrTablet ? { width: SIDEBAR_WIDTH } : undefined}>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-tour="notes-new"
                onClick={handleCreate}
                disabled={isCreating}
                className="group relative flex h-11 flex-1 items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-cyan-300 via-sky-400 to-violet-500 text-sm font-black text-slate-950 shadow-[0_0_24px_rgba(34,211,238,0.35)] transition-transform active:scale-95 disabled:opacity-60"
              >
                <span aria-hidden className="cyber-sheen" />
                {isCreating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                {tNotes("newNote", language)}
              </button>
              <button
                type="button"
                onClick={() => setIsSidebarCollapsed(true)}
                aria-label={tNotes("collapseSidebarAriaLabel", language)}
                className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-white/10 hover:text-white md:flex"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>

            <div data-tour="notes-search" className="relative mt-3 shrink-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={tNotes("searchPlaceholder", language)}
                className="h-10 w-full rounded-xl border border-white/10 bg-slate-950/60 pl-9 pr-8 text-sm text-white outline-none transition-colors placeholder:text-slate-500 focus:border-cyan-400/50"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label={tNotes("cancel", language)}
                  className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-white/10"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="mt-2.5 flex shrink-0 items-center gap-1.5">
              <SegmentedControl<NoteFilter>
                size="sm"
                className="min-w-0 flex-1"
                ariaLabel={fr ? "Filtrer les notes" : "Filter notes"}
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all", label: fr ? "Toutes" : "All", count: notes.length },
                  { value: "recent", label: fr ? "7 j" : "7 d", count: recentCount },
                  { value: "module", label: "Modules", count: moduleCount },
                ]}
              />
              <button
                type="button"
                onClick={() => setSort(sort === "updated" ? "alpha" : sort === "alpha" ? "length" : "updated")}
                title={sort === "updated" ? (fr ? "Tri : récentes" : "Sort: recent") : sort === "alpha" ? (fr ? "Tri : A → Z" : "Sort: A → Z") : fr ? "Tri : les plus longues" : "Sort: longest"}
                aria-label={fr ? "Changer le tri" : "Change sort"}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 text-slate-300 transition-colors hover:border-cyan-400/40 hover:text-cyan-200"
              >
                {sort === "updated" ? <Clock3 className="h-4 w-4" /> : sort === "alpha" ? <ArrowDownAZ className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
              </button>
            </div>

            <div className="cyber-scrollbar mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
              {/* Each state settles in (motion-swap, app/globals.css). The list's
                  AnimatePresence mounts with it, so it doesn't animate the
                  first cards itself: the whole list rises in instead. */}
              {loading ? (
                <div role="status">
                  <span className="sr-only">{tNotes("loading", language)}</span>
                  <NoteListSkeleton />
                </div>
              ) : loadFailed ? (
                <ErrorState message={tNotes("loadFailed", language)} onRetry={reload} />
              ) : notes.length === 0 ? (
                <div className="motion-swap flex flex-col items-center gap-3 px-3 py-10 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-400/10 text-cyan-200 ring-1 ring-inset ring-cyan-400/30">
                    <NotebookPen className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-white">{tNotes("notebookEmpty", language)}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">{tNotes("emptySelectionBodyNoNotes", language)}</p>
                  </div>
                </div>
              ) : filteredNotes.length === 0 ? (
                <p className="motion-swap px-3 py-10 text-center text-xs text-slate-500">{tNotes("noSearchResults", language)}</p>
              ) : (
                <div className="motion-swap space-y-2">
                <AnimatePresence initial={false}>
                  {filteredNotes.map((note) => {
                    const plain = plainById.get(note.id) ?? "";
                    return (
                      <NoteCard
                        key={note.id}
                        note={note}
                        preview={plain.trim().slice(0, 90)}
                        wordCount={countWords(plain)}
                        isSelected={note.id === selectedId}
                        hasUnsavedEdits={(note.id === selectedId && isDirty) || unsavedIds.includes(note.id)}
                        isDeleting={deletingId === note.id}
                        onSelect={() => {
                          if (note.id !== selectedId) selectNote(note);
                        }}
                        onRename={() => openRenameDialog(note)}
                        onDeleteRequest={() => setConfirmDeleteNote(note)}
                      />
                    );
                  })}
                </AnimatePresence>
                </div>
              )}
            </div>
          </CyberPanel>
        </motion.div>

        {isSidebarCollapsed && isDesktopOrTablet && (
          <button
            type="button"
            onClick={() => setIsSidebarCollapsed(false)}
            aria-label={tNotes("expandSidebarAriaLabel", language)}
            className="flex h-11 w-11 shrink-0 items-center justify-center self-start rounded-xl border border-white/10 bg-slate-950/70 text-slate-300 transition-colors hover:border-cyan-400/40 hover:text-white"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        )}

        <CyberPanel
          className={cn("h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto p-4 sm:p-6", !selectedId && "hidden md:flex", selectedId && "flex")}
        >
          {loading || awaitsLinked ? (
            <NoteEditorSkeleton />
          ) : loadFailed ? (
            <div className="flex flex-1 items-center justify-center">
              <ErrorState message={tNotes("loadFailed", language)} onRetry={reload} />
            </div>
          ) : !selectedNote ? (
            <div className="motion-swap flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
              <div className="relative flex items-center justify-center">
                <span aria-hidden className="cyber-breathe absolute inset-2 rounded-full bg-[radial-gradient(closest-side,rgba(34,211,238,0.22),transparent)]" />
                <GlassArt name="notes" size={128} className="relative h-28 w-28 animate-float motion-reduce:animate-none" />
              </div>
              <div className="max-w-xs">
                <p className="text-sm font-bold text-white">{notes.length === 0 ? tNotes("notebookEmpty", language) : tNotes("emptySelectionTitleWithNotes", language)}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  {notes.length === 0 ? tNotes("emptySelectionBodyNoNotes", language) : tNotes("emptySelectionBodyWithNotes", language)}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCreate}
                disabled={isCreating}
                className="flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-300 to-sky-400 px-5 text-sm font-black text-slate-950 shadow-[0_0_22px_rgba(34,211,238,0.35)] active:scale-95 disabled:opacity-60"
              >
                {isCreating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                {notes.length === 0 ? tNotes("createFirstNote", language) : tNotes("newNote", language)}
              </button>
            </div>
          ) : (
            editorContent
          )}
        </CyberPanel>
      </div>

      {/* True fullscreen — a portal to document.body (PageTransition's transform would otherwise contain `fixed`). */}
      <FullscreenViewerModal open={isFullscreen && !!selectedNote} onClose={() => setIsFullscreen(false)} title={draftTitle || tNotes("titlePlaceholder", language)}>
        <div className="cyber-stage cyber-stage-bare min-h-full p-4 sm:p-6" style={keyboardInset > 0 ? { paddingBottom: keyboardInset } : undefined}>
          {editorContent}
        </div>
      </FullscreenViewerModal>

      <Dialog open={renamingNote !== null} onOpenChange={(open) => !open && setRenamingNote(null)}>
        <DialogContent onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>{tNotes("renameDialogTitle", language)}</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleRenameSubmit();
            }}
            placeholder={tNotes("titlePlaceholder", language)}
          />
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setRenamingNote(null)}>
              {tNotes("cancel", language)}
            </Button>
            <Button size="sm" onClick={handleRenameSubmit} disabled={isRenaming || renameValue.trim().length === 0}>
              {isRenaming && <Loader2 className="h-4 w-4 animate-spin" />}
              {tNotes("rename", language)}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDeleteNote !== null} onOpenChange={(open) => !open && setConfirmDeleteNote(null)}>
        <DialogContent className="max-w-sm" onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>{tNotes("deleteDialogTitle", language)}</DialogTitle>
            <DialogDescription>
              « {confirmDeleteNote?.title} » {tNotes("deleteDialogBodySuffix", language)}
              {confirmDeleteNote && selectedId === confirmDeleteNote.id && isDirty ? tNotes("deleteDialogBodyUnsavedSuffix", language) : ""}
              {tNotes("deleteDialogBodyEnd", language)}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmDeleteNote(null)}>
              {tNotes("cancel", language)}
            </Button>
            <Button type="button" variant="danger" onClick={handleConfirmDelete}>
              <Trash2 className="h-3.5 w-3.5" />
              {tNotes("delete", language)}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </CyberStage>
  );
}

export default function NotesPage() {
  return (
    <Suspense fallback={<NotesPageSkeleton label="Chargement..." />}>
      <NotesPageContent />
    </Suspense>
  );
}
