import { tabMemory } from "@/lib/tab-memory";
import type { UserNote } from "@/types/user-notes";

/** « Mes notes », held in memory between two visits. */
export const notebook = tabMemory<UserNote[]>({
  load: async () => {
    const res = await fetch("/api/notes");
    const data = await res.json();
    return data?.success ? ((data.notes ?? []) as UserNote[]) : null;
  },
  empty: [],
  same: (a, b) => a.length === b.length && a.every((note, i) => isSameNote(note, b[i])),
});

function isSameNote(a: UserNote, b: UserNote): boolean {
  return (
    a.id === b.id &&
    a.updatedAt === b.updatedAt &&
    a.title === b.title &&
    a.content === b.content &&
    a.createdAt === b.createdAt &&
    a.moduleId === b.moduleId &&
    a.moduleTitle === b.moduleTitle
  );
}
