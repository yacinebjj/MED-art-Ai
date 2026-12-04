/**
 * Padlock of the Pro badges (lucide's "lock" drawing, ISC licence), drawn
 * here rather than imported: a new lucide icon module in the atlas route
 * could make webpack regroup the chunks the rest of the app shares.
 */
export function LockGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}
