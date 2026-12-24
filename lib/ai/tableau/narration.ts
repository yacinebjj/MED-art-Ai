/**
 * Mode Tableau — the plain-text record of a lesson, kept in the chat once it
 * ends: the title, then what was said, under the headings written on the
 * board. Never a step number, a drawing op or any JSON. Shared by the server
 * (Workspace history) and the client (Dashboard conversation).
 */
import { markupToPlain } from "./text";
import type { TableauBeat } from "./types";

export type NarrationLesson = {
  title: string;
  /** Lessons of the older format only: the name of each part (TableauBeat.step). */
  outline?: readonly string[];
  beats: readonly Pick<TableauBeat, "say" | "ops" | "step">[];
};

export type NarrationQA = { q: string; say: string };

export function buildNarrationMarkdown(lesson: NarrationLesson, qa: readonly NarrationQA[] = [], language: "fr" | "en" = "fr"): string {
  const blocks: string[] = [`### ${lesson.title.trim()}`];
  let heading = "";
  let said: string[] = [];
  let step: number | undefined;
  const close = () => {
    if (said.length) blocks.push(heading ? `**${heading}**\n\n${said.join(" ")}` : said.join(" "));
    said = [];
  };
  for (const beat of lesson.beats) {
    const section = beat.ops.find((op) => op.op === "section");
    const next = section?.op === "section" ? section.text : beat.step !== undefined && beat.step !== step ? (lesson.outline?.[beat.step] ?? "") : null;
    step = beat.step;
    if (next !== null) {
      close();
      heading = markupToPlain(next).replace(/\*/g, "").trim();
    }
    if (beat.say.trim()) said.push(beat.say.trim());
  }
  close();
  if (qa.length > 0) {
    blocks.push(`**${language === "en" ? "Your questions" : "Tes questions"}**`);
    for (const item of qa) blocks.push(`**Q : ${markupToPlain(item.q).trim()}**\n\n${item.say.trim()}`);
  }
  return blocks.join("\n\n");
}
