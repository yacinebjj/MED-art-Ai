function Block({ className }: { className: string }) {
  return <div className={`animate-pulse border border-white/[0.06] bg-white/[0.03] ${className}`} />;
}

/** The notes list while it is being fetched. */
export function NoteListSkeleton() {
  return (
    <div className="space-y-2">
      {[0, 1, 2, 3].map((i) => (
        <Block key={i} className="h-[98px] rounded-2xl" />
      ))}
    </div>
  );
}

/** The editor beside it: a title, its toolbar, the page. */
export function NoteEditorSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Block className="h-9 w-1/2 rounded-xl" />
      <Block className="h-6 w-28 rounded-full" />
      <Block className="h-11 shrink-0 rounded-2xl" />
      <Block className="min-h-[300px] flex-1 rounded-2xl" />
    </div>
  );
}

/** The whole page, before its code has run (a page opened by its address). */
export function NotesPageSkeleton({ label }: { label: string }) {
  return (
    <div role="status" className="mx-auto flex h-full max-w-7xl flex-col overflow-hidden">
      <span className="sr-only">{label}</span>
      <Block className="h-12 w-64 shrink-0 rounded-2xl max-md:hidden" />
      <div className="mt-4 flex min-h-0 flex-1 gap-3 sm:mt-5">
        <div className="w-full shrink-0 md:w-80">
          <NoteListSkeleton />
        </div>
        <div className="hidden min-w-0 flex-1 md:flex">
          <NoteEditorSkeleton />
        </div>
      </div>
    </div>
  );
}
