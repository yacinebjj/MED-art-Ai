/** A note saved from a page of the app (« Mes notes »). */
export interface NoteToSave {
  title: string;
  /** HTML: « Mes notes » shows it cleaned (lib/notes/sanitize-note-html.ts). */
  content: string;
  /** Files it in this module's own note, under the name of `courseTitle` (app/api/notes); a note of its own otherwise. */
  moduleId?: string | number;
  courseTitle?: string;
}

/** What the student wrote or read, as the text of a note. */
export function asNoteText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** The question a note comes from, short enough for its title. */
export function noteSubject(question: string | null): string {
  return (question ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
}

/** Saves a note, or throws with the server's own words. */
export async function postNote(note: NoteToSave): Promise<void> {
  const response = await fetch("/api/notes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(note),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) throw new Error(data?.error ?? "L'enregistrement de la note a échoué.");
}
