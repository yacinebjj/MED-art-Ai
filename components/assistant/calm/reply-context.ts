import { createContext, useContext } from "react";
import type { AssistantMode } from "@/lib/assistant-modes";
import type { ReplyLanguage } from "@/lib/reply-language";
import { CALM_WORDS } from "@/lib/translations/copilot-calm";

/** What the pieces inside a reply can do: ask the next question, keep a trap. */
export interface CalmReplyValue {
  language: ReplyLanguage;
  /** Every word is on the page. */
  settled: boolean;
  onAsk: (text: string, mode?: AssistantMode) => void;
  /** Saves a trap in the student's notes; resolves to whether it was saved. */
  onKeep: (text: string) => Promise<boolean>;
}

export const CalmReplyContext = createContext<CalmReplyValue>({
  language: "fr",
  settled: true,
  onAsk: () => undefined,
  onKeep: async () => false,
});

/**
 * A message can be sent now (nothing is being written): for the thread as a
 * whole, read by the buttons that ask one and nothing else. In each reply's
 * own context, every reply of the conversation was rendered again when a
 * question left, and again when its answer was whole.
 */
export const CanAskContext = createContext(false);

export const useCalmReply = () => {
  const reply = useContext(CalmReplyContext);
  return { ...reply, words: CALM_WORDS[reply.language] };
};
