/** Where a highlight was made, as its reading surface names it (lib/reading/keys.ts). */
export type HighlightPlace =
  /** A lesson of a course (« explication ») or one of its Lab tools (« lab-matrix »); null when it is not known which. */
  | { kind: "course"; courseId: number; part: string | null }
  /** The Copilot of a course, or of a whole module. */
  | { kind: "chat"; courseId: number }
  | { kind: "chat"; moduleId: number }
  | { kind: "synthesis" | "exam"; moduleId: number };

/** Null: a surface that is nobody's own lesson (the public demo), or one this version does not know. */
export function highlightPlace(surface: string): HighlightPlace | null {
  const course = /^(?:course-|slug:studio-course-)(\d+)(?::(.+))?$/.exec(surface);
  if (course) return { kind: "course", courseId: Number(course[1]), part: course[2] ?? null };
  const chat = /^chat:(studio-course|module)-(\d+)$/.exec(surface);
  if (chat) return chat[1] === "module" ? { kind: "chat", moduleId: Number(chat[2]) } : { kind: "chat", courseId: Number(chat[2]) };
  const whole = /^module-(\d+):(synthesis|exam):/.exec(surface);
  return whole ? { kind: whole[2] as "synthesis" | "exam", moduleId: Number(whole[1]) } : null;
}
