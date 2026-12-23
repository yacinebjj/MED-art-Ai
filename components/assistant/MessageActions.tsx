"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Copy, FileDown, Loader2, MoreHorizontal, NotebookPen, RefreshCw, Square, Trash2, Volume2 } from "@/components/assistant/CopilotIcons";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { exportReplyToPdf } from "@/lib/assistant-export";
import { cleanAssistantMarkdown } from "@/lib/assistant-markdown";
import { withVerifiedImages } from "@/lib/medical-image-client";
import { speak, stopSpeaking, useSpeakingId, type SpeechProblem } from "@/hooks/useSpeechSynthesis";
import { speechProblemToast } from "@/lib/voice/speech-engine";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useLanguage } from "@/providers/LanguageProvider";
import { tAssistant } from "@/lib/translations/assistant";
import { useToast } from "@/components/ui/Toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip";
import { BottomSheetHandle, useBottomSheetMotion } from "@/components/ui/BottomSheet";
import type { ReplyLanguage } from "@/lib/reply-language";
import { CALM_WORDS } from "@/lib/translations/copilot-calm";

// Quiet 40 px buttons, 44 px under a finger, all one grey (.calm-act, app/copilot-calm.css).
const ICON_BUTTON = "calm-act";

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function MenuItem({ icon, label, onClick, danger = false }: { icon: ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className="calm-pop-row" data-danger={danger ? "" : undefined}>
      {icon}
      <span className="flex-1">{label}</span>
    </button>
  );
}

export function MessageActions({
  messageId,
  content,
  contentRef,
  questionText,
  onRefresh,
  onDelete,
  brief,
}: {
  messageId: string;
  /** The reply as Markdown — what Copy puts on the clipboard and read-aloud speaks. */
  content: string;
  /** The rendered reply element; its HTML is what "Save to Notes" and "Export PDF" use. */
  contentRef: RefObject<HTMLDivElement>;
  /** The student's question this reply answers — only used to name the saved note. */
  questionText: string | null;
  onRefresh: (id: string) => void;
  onDelete: (id: string) => void;
  /** « Relire en 30 s », for a reply with several sections. */
  brief: { active: boolean; onToggle: () => void; language: ReplyLanguage } | null;
}) {
  const { language } = useLanguage();
  const { toast } = useToast();
  const router = useRouter();
  const isPhone = useMediaQuery("(max-width: 639px)");
  const speakingId = useSpeakingId();
  const isSpeaking = speakingId === messageId;

  const [copied, setCopied] = useState(false);
  const [noteState, setNoteState] = useState<"idle" | "saving" | "saved">("idle");
  const [isExporting, setIsExporting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // Opens upward unless the button sits near the top: below the last reply is the composer's fade.
  const [menuUp, setMenuUp] = useState(true);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const { sheetProps, startDrag } = useBottomSheetMotion(() => setMenuOpen(false));

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  // Desktop popover only — the phone sheet has its own backdrop.
  useEffect(() => {
    if (!menuOpen || isPhone) return;
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || menuButtonRef.current?.contains(target)) return;
      setMenuOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen, isPhone]);

  function later(fn: () => void, ms: number) {
    timers.current.push(setTimeout(fn, ms));
  }

  /**
   * The rendered reply as clean HTML, for a note or the PDF: its text only.
   * Buttons go (data-ui), a hidden value is written in full, a formula becomes
   * its readable line, and the page's own class and style attributes stay out.
   */
  function replyHtml(): string {
    const page = contentRef.current?.cloneNode(true) as HTMLElement | undefined;
    if (!page?.textContent?.trim()) return `<p>${escapeHtml(content).replace(/\n/g, "<br>")}</p>`;
    // A picture never runs past the margin of the paper (read on the page itself: a copy has no size yet).
    const shown = contentRef.current?.querySelectorAll("img") ?? [];
    page.querySelectorAll("img").forEach((node, index) => {
      if ((shown[index]?.naturalWidth ?? 0) <= 600) return;
      node.setAttribute("width", "100%");
      node.removeAttribute("height");
    });
    page.querySelectorAll("[data-ui]").forEach((node) => node.remove());
    // The correction of a quiz not answered yet (CalmMarkdown).
    page.querySelectorAll("[data-note]").forEach((node) => node.replaceWith(...Array.from(node.childNodes)));
    page.querySelectorAll(".calm-figure-cap b").forEach((node) => node.after(document.createElement("br")));
    page.querySelectorAll("[data-cover], .calm-w").forEach((node) => node.replaceWith(...Array.from(node.childNodes)));
    page.querySelectorAll("[data-text]").forEach((node) => node.replaceWith(document.createTextNode(node.getAttribute("data-text") ?? "")));
    page.querySelectorAll(".calm-option").forEach((node) => {
      const line = document.createElement("p");
      line.textContent = `${node.querySelector("b")?.textContent ?? ""}. ${node.querySelector("span")?.textContent ?? ""}`;
      node.replaceWith(line);
    });
    // A callout's title is its sign and its bold name again, as the assistant wrote it: its icon needs the page's own styles.
    page.querySelectorAll(".calm-call-t").forEach((node) => {
      const tone = node.closest<HTMLElement>(".calm-call")?.dataset.tone;
      const name = document.createElement("strong");
      name.textContent = `${tone === "urgent" ? "🚨 " : tone === "trap" ? "💡 " : tone === "answer" ? "✅ " : ""}${(node.textContent ?? "").trim()}`;
      const line = document.createElement("p");
      line.append(name);
      node.replaceWith(line);
    });
    // What only a finger can use on a drawing or a picture (enlarge, download) has no place on paper.
    page.querySelectorAll("button").forEach((node) => (node.querySelector("img") ? node.replaceWith(...Array.from(node.childNodes)) : node.remove()));
    return page.innerHTML.replace(/\s(?:class|style|data-[a-z-]+)="[^"]*"/g, "");
  }

  /** The reply as readable Markdown: LaTeX turned into plain symbols, formulas on lines of their own, each image as the verified Wikimedia file shown (lib/medical-image-client.ts). */
  function readableReply(): string {
    return withVerifiedImages(cleanAssistantMarkdown(content, { formulaBlocks: false, typography: false }));
  }

  async function handleCopy() {
    haptic();
    try {
      await navigator.clipboard.writeText(readableReply());
      setCopied(true);
      later(() => setCopied(false), 1500);
    } catch {
      toast({ variant: "error", title: "Copie impossible", description: "Ton navigateur a refusé l'accès au presse-papiers." });
    }
  }

  function handleSpeak() {
    haptic();
    if (isSpeaking) {
      stopSpeaking();
      return;
    }
    // Each failure with what to do on this device (lib/voice/speech-engine.ts), never a button that pretends to read.
    const report = (problem: SpeechProblem, lang?: string) => toast(speechProblemToast(problem, language, lang, handleSpeak));
    const result = speak(messageId, readableReply(), language, report);
    if (!result.ok && result.reason !== "empty") report(result.reason, result.lang);
  }

  async function handleSaveToNotes() {
    if (noteState !== "idle") return;
    haptic();
    setNoteState("saving");
    try {
      const subject = (questionText ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: subject ? `MedArt — ${subject}` : "MedArt Copilot", content: replyHtml() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data?.error ?? "L'enregistrement de la note a échoué.");
      setNoteState("saved");
      later(() => setNoteState("idle"), 2500);
      toast({
        variant: "success",
        title: tAssistant("noteSavedTitle", language),
        description: tAssistant("noteSavedDescription", language),
        action: { label: tAssistant("noteSavedOpen", language), onClick: () => router.push("/dashboard/notes") },
      });
    } catch (error) {
      setNoteState("idle");
      toast({
        variant: "error",
        title: tAssistant("noteSaveFailed", language),
        description: error instanceof Error ? error.message : undefined,
      });
    }
  }

  async function handleExport() {
    setMenuOpen(false);
    if (isExporting) return;
    setIsExporting(true);
    try {
      await exportReplyToPdf({ title: "MedArt Copilot", html: replyHtml(), locale: language === "en" ? "en-US" : "fr-FR" });
    } catch (error) {
      toast({
        variant: "error",
        title: tAssistant("exportFailed", language),
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setIsExporting(false);
    }
  }

  const menuItems = (
    <>
      <MenuItem icon={isExporting ? <Loader2 className="animate-spin" /> : <FileDown />} label={tAssistant("exportPdf", language)} onClick={handleExport} />
      <MenuItem
        icon={<Trash2 />}
        label={tAssistant("deleteResponse", language)}
        danger
        onClick={() => {
          setMenuOpen(false);
          onDelete(messageId);
        }}
      />
    </>
  );

  return (
    <div className="calm-tools">
      <div className="calm-acts">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={handleSpeak}
              aria-label={isSpeaking ? tAssistant("stopSpeaking", language) : tAssistant("speak", language)}
              aria-pressed={isSpeaking}
              className={ICON_BUTTON}
            >
              {isSpeaking ? <Square /> : <Volume2 />}
            </button>
          </TooltipTrigger>
          <TooltipContent>{isSpeaking ? tAssistant("stopSpeaking", language) : tAssistant("speak", language)}</TooltipContent>
        </Tooltip>

        <Tooltip open={copied ? true : undefined}>
          <TooltipTrigger asChild>
            <button type="button" onClick={handleCopy} aria-label={tAssistant("copyMarkdown", language)} className={ICON_BUTTON}>
              {copied ? <Check /> : <Copy />}
            </button>
          </TooltipTrigger>
          <TooltipContent>{copied ? tAssistant("copied", language) : tAssistant("copyMarkdown", language)}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={handleSaveToNotes}
              disabled={noteState === "saving"}
              aria-label={noteState === "saved" ? tAssistant("savedToNotes", language) : tAssistant("saveToNotes", language)}
              className={ICON_BUTTON}
            >
              {noteState === "saving" ? <Loader2 className="animate-spin" /> : noteState === "saved" ? <Check /> : <NotebookPen />}
            </button>
          </TooltipTrigger>
          <TooltipContent>{noteState === "saved" ? tAssistant("savedToNotes", language) : tAssistant("saveToNotes", language)}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => {
                haptic();
                onRefresh(messageId);
              }}
              aria-label={tAssistant("regenerateResponse", language)}
              className={ICON_BUTTON}
            >
              <RefreshCw />
            </button>
          </TooltipTrigger>
          <TooltipContent>{tAssistant("regenerateResponse", language)}</TooltipContent>
        </Tooltip>

        <div className="relative">
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => {
              const top = menuButtonRef.current?.getBoundingClientRect().top;
              setMenuUp(top === undefined || top > 300);
              setMenuOpen((prev) => !prev);
            }}
            aria-label={tAssistant("moreOptions", language)}
            aria-expanded={menuOpen}
            className={ICON_BUTTON}
          >
            <MoreHorizontal />
          </button>

          {/* Computer: beside its button. */}
          <AnimatePresence>
            {menuOpen && !isPhone && (
              <motion.div
                ref={menuRef}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.1 }}
                className={cn("calm-pop absolute left-0 z-50 w-max min-w-60 rounded-[20px] p-1.5", menuUp ? "bottom-full mb-1.5" : "top-full mt-1.5")}
              >
                {menuItems}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {brief && (
        <button type="button" className="calm-chip" aria-pressed={brief.active} onClick={brief.onToggle}>
          {brief.active ? CALM_WORDS[brief.language].briefOff : CALM_WORDS[brief.language].brief}
        </button>
      )}

      {/* Phone: bottom sheet, portaled to <body> so it can never be clipped by (or positioned against) the scrolling thread. */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {menuOpen && isPhone && (
              <>
                <motion.div
                  key="backdrop"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="fixed inset-0 z-[70] bg-black/40 dark:bg-black/60"
                  onClick={() => setMenuOpen(false)}
                />
                <motion.div key="sheet" {...sheetProps} className="calm-pop fixed inset-x-0 bottom-0 z-[71] rounded-t-[28px] px-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                  <BottomSheetHandle onPointerDown={startDrag} className="mt-1" />
                  {menuItems}
                </motion.div>
              </>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
