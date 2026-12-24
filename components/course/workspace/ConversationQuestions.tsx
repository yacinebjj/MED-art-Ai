"use client";

import { useMemo, useState } from "react";
import { Download, Search, SquarePen, X } from "@/components/assistant/CopilotIcons";
import { CopilotDrawer } from "@/components/assistant/CopilotSheet";
import { foldText } from "@/lib/fold-text";
import type { ChatMessage } from "@/lib/types";
import { useLanguage } from "@/providers/LanguageProvider";

const COPY = {
  fr: {
    title: "Questions de la conversation",
    search: "Rechercher",
    clear: "Effacer la recherche",
    fresh: "Nouvelle conversation",
    asked: "Tes questions",
    noResult: (query: string) => `Rien pour «\u202f${query}\u202f».`,
    save: "Exporter la conversation",
  },
  en: {
    title: "This conversation’s questions",
    search: "Search",
    clear: "Clear the search",
    fresh: "New conversation",
    asked: "Your questions",
    noResult: (query: string) => `Nothing for “${query}”.`,
    save: "Export the conversation",
  },
};

interface ConversationQuestionsProps {
  messages: ChatMessage[];
  /** What the student asked, in words. */
  questionText: (message: ChatMessage) => string;
  onPick: (id: string) => void;
  onNew: () => void;
  onExport: () => void;
  onClose: () => void;
}

/**
 * ≡ in the Workspace: a course has one conversation, so the drawer lists its
 * questions, the latest first — the same drawer as the Dashboard Copilot's
 * conversations. A tap glides the page to one.
 */
export function ConversationQuestions({ open, ...props }: ConversationQuestionsProps & { open: boolean }) {
  const { language } = useLanguage();
  return (
    <CopilotDrawer open={open} onOpenChange={props.onClose} label={COPY[language].title}>
      <Questions {...props} />
    </CopilotDrawer>
  );
}

function Questions({ messages, questionText, onPick, onNew, onExport, onClose }: ConversationQuestionsProps) {
  const { language } = useLanguage();
  const copy = COPY[language];
  const [query, setQuery] = useState("");
  const questions = useMemo(
    () =>
      messages
        .filter((message) => message.role === "user")
        .map((message) => ({ id: message.id, text: questionText(message).replace(/\s+/g, " ").trim().slice(0, 160) }))
        .filter((question) => question.text)
        .reverse(),
    [messages, questionText]
  );
  const wanted = foldText(query.trim());
  const found = wanted ? questions.filter((question) => foldText(question.text).includes(wanted)) : questions;
  /** The drawer has done its job once something is chosen in it. */
  const then = (action: () => void) => () => {
    onClose();
    action();
  };
  return (
    <>
      <div className="calm-drawer-head">
        <div className="calm-search">
          <Search />
          <input type="text" enterKeyHint="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={copy.search} aria-label={copy.search} />
          {query && (
            <button type="button" className="calm-ib" onClick={() => setQuery("")} aria-label={copy.clear}>
              <X />
            </button>
          )}
        </div>
        <button type="button" className="calm-row" style={{ marginTop: 10 }} onClick={then(onNew)}>
          <SquarePen />
          <span>{copy.fresh}</span>
        </button>
        <button type="button" className="calm-row" onClick={then(onExport)}>
          <Download />
          <span>{copy.save}</span>
        </button>
      </div>
      <div className="calm-list">
        {found.length === 0 ? (
          <p className="calm-list-empty">{copy.noResult(query.trim())}</p>
        ) : (
          <section>
            <h2>{copy.asked}</h2>
            {found.map((question) => (
              <div key={question.id} className="calm-list-item">
                <button type="button" className="calm-row" onClick={then(() => onPick(question.id))}>
                  <span dir="auto">{question.text}</span>
                </button>
              </div>
            ))}
          </section>
        )}
      </div>
    </>
  );
}
