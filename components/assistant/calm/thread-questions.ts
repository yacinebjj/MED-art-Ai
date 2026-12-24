import { useMemo, useRef } from "react";
import { replyLanguage, type ReplyLanguage } from "@/lib/reply-language";

/** The same array for as long as it holds the same objects: a reply being written changes none of the questions. */
export function useSameList<T>(list: T[]): T[] {
  const kept = useRef(list);
  if (kept.current.length !== list.length || kept.current.some((item, index) => item !== list[index])) kept.current = list;
  return kept.current;
}

/** The language a conversation is held in, read from all its questions as the server reads it: « Plus de détail » never changes it. */
export function useThreadLanguage<M extends { role: "user" | "assistant" }>(messages: readonly M[], questionText: (message: M) => string, fallback: "fr" | "en"): ReplyLanguage {
  const questions = useSameList(messages.filter((message) => message.role === "user"));
  return useMemo(() => (questions.length > 0 ? replyLanguage(questions.map(questionText), fallback) : fallback), [questions, questionText, fallback]);
}
