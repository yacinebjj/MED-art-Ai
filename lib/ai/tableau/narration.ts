/**
 * Mode Tableau — the plain-text record of a lesson, kept in the chat once it
 * ends: the title, then each step's name followed by what was said. Never the
 * drawing ops or any JSON. Shared by the server (Workspace history) and the
 * client (Dashboard conversation).
 */
import { markupToPlain } from "./text";

export type NarrationLesson = {
  title: string;
  outline: readonly string[];
  beats: readonly { step: number; say: string }[];
};

export type NarrationQA = { q: string; say: string };

export function buildNarrationMarkdown(lesson: NarrationLesson, qa: readonly NarrationQA[] = [], language: "fr" | "en" = "fr"): string {
  const blocks: string[] = [`### ${lesson.title.trim()}`];
  for (let step = 0; step < 4; step++) {
    const said = lesson.beats.filter((beat) => beat.step === step).map((beat) => beat.say.trim()).filter(Boolean);
    if (said.length === 0) continue;
    const name = (lesson.outline[step] ?? "").trim();
    blocks.push(`**${step + 1}. ${name}**\n\n${said.join(" ")}`);
  }
  if (qa.length > 0) {
    blocks.push(`**${language === "en" ? "Your questions" : "Tes questions"}**`);
    for (const item of qa) blocks.push(`**Q : ${markupToPlain(item.q).trim()}**\n\n${item.say.trim()}`);
  }
  return blocks.join("\n\n");
}
