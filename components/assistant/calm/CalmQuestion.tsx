"use client";

import { CopilotSentFiles } from "@/components/assistant/CopilotAttachmentTray";
import { Presentation } from "@/components/assistant/CopilotIcons";
import { QUICK_ACTIONS } from "@/components/assistant/QuickActionBar";
import { UserMessageBubble } from "@/components/assistant/UserMessageBubble";
import type { CalmThreadMessage } from "@/components/assistant/calm/CalmThread";
import { quotedParts } from "@/lib/quoted-message";
import { dominantDirection } from "@/lib/text-direction";
import { tAssistant } from "@/lib/translations/assistant";
import { tTableau } from "@/lib/translations/tableau";
import { useLanguage } from "@/providers/LanguageProvider";

export interface CalmQuestionFiles {
  images: { src: string; fileName?: string }[];
  file?: { kind: "pdf" | "audio"; name: string };
}

/** The student's own message, in both Copilots: what it asked for, its files, its words in one neutral bubble. */
export function CalmQuestion({
  message,
  text,
  files,
  rise,
  onEdit,
}: {
  message: Pick<CalmThreadMessage, "id" | "content" | "mode" | "tableau">;
  /** Its words, without what the host wrote in the message for itself. */
  text: string;
  files: CalmQuestionFiles | null;
  /** Sent while the conversation was open: it rises in. A saved one is simply there. */
  rise: boolean;
  /** « Modifier » in its menu: its text back in the composer. */
  onEdit: (text: string) => void;
}) {
  const { language } = useLanguage();
  const action = message.mode && QUICK_ACTIONS.find((candidate) => candidate.mode === message.mode);
  const Icon = action ? action.icon : Presentation;
  return (
    <div data-message-id={message.id} data-ask="" data-rise={rise ? "" : undefined} className="calm-ask">
      {(action || message.tableau) && (
        <span className="calm-tag">
          <Icon />
          {action ? tAssistant(action.label, language) : tTableau("entry", language)}
        </span>
      )}
      {files && <CopilotSentFiles images={files.images} file={files.file} />}
      {text && (
        // A message in Arabic or Darija reads right to left (dominantDirection); a tap opens its menu: copy, edit.
        <UserMessageBubble text={text} quoted={quotedParts(message.content)} dir={dominantDirection(text) ?? "auto"} onEdit={onEdit} />
      )}
    </div>
  );
}
