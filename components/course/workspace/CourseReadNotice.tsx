"use client";

import { Info } from "lucide-react";
import { CASE_SIMULATOR_CHARS, MATRIX_CHARS, MIND_MAP_CHARS, WHOLE_COURSE_CHARS } from "@/lib/course-excerpt";

/** What each tool can read of a course; the tools not listed read it whole or make their own choice of it. */
const READS: Record<string, { chars: number; from: "course" | "explication" }> = {
  resume: { chars: WHOLE_COURSE_CHARS, from: "course" },
  cas_clinique: { chars: WHOLE_COURSE_CHARS, from: "course" },
  qcm: { chars: WHOLE_COURSE_CHARS, from: "course" },
  exemples_analogies: { chars: WHOLE_COURSE_CHARS, from: "course" },
  mindmap: { chars: MIND_MAP_CHARS, from: "explication" },
  matrix: { chars: MATRIX_CHARS, from: "explication" },
  "case-simulator": { chars: CASE_SIMULATOR_CHARS, from: "course" },
};

/** Above a section written from a part of the course only: says so, and where the whole course is. */
export function CourseReadNotice({ tool, rawText, explication, language }: { tool: string; rawText: string; explication: string | null; language: "fr" | "en" }) {
  const reads = READS[tool];
  if (!reads) return null;
  const length = ((reads.from === "explication" && explication?.trim()) || (rawText ?? "").trim()).length;
  if (length <= reads.chars) return null;
  const thousands = (value: number) => (Math.round(value / 1000) * 1000).toLocaleString(language === "fr" ? "fr-FR" : "en-US");
  return (
    <p className="mb-3 flex items-start gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
      <Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0">
        {language === "fr"
          ? `Cours long : cet outil s'appuie sur environ ${thousands(reads.chars)} caractères sur ${thousands(length)}. L'Explication, elle, couvre tout le cours.`
          : `Long course: this tool draws on about ${thousands(reads.chars)} of ${thousands(length)} characters. The Explanation covers the whole course.`}
      </span>
    </p>
  );
}
