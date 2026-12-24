"use client";

import { useToast } from "@/components/ui/Toast";
import { useStableCallback } from "@/hooks/useStableCallback";
import { asNoteText, noteSubject, postNote } from "@/lib/notes/post-note";
import { tAssistant } from "@/lib/translations/assistant";
import { CALM_WORDS } from "@/lib/translations/copilot-calm";
import { useLanguage } from "@/providers/LanguageProvider";

/**
 * « Garder » beside a reply's exam trap, in both Copilots: it goes to the
 * student's notes, filed with the others by its title (« Mes pièges · … »).
 * Resolves to whether it was kept.
 */
export function useKeepTrap(onKept?: () => void): (text: string, question: string | null) => Promise<boolean> {
  const { language } = useLanguage();
  const { toast } = useToast();
  return useStableCallback(async (text: string, question: string | null) => {
    const words = CALM_WORDS[language];
    const subject = noteSubject(question);
    try {
      await postNote({ title: subject ? `${words.trapsTitle} · ${subject}` : words.trapsTitle, content: `<p>${asNoteText(text)}</p>` });
      toast({ variant: "success", title: words.trapKept, description: words.trapKeptWhere });
      onKept?.();
      return true;
    } catch (error) {
      toast({ variant: "error", title: tAssistant("noteSaveFailed", language), description: error instanceof Error && error.message ? error.message : undefined });
      return false;
    }
  });
}
