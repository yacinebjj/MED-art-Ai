const BLOCK = "animate-pulse rounded-3xl border border-white/[0.06] bg-white/[0.03]";

/** The heading and the question of the « À revoir » tab, at about the height they will have. */
export function DueReviewSkeleton() {
  return (
    <div className="space-y-4">
      <div className={`h-[92px] ${BLOCK}`} />
      <div className={`h-[420px] ${BLOCK}`} />
    </div>
  );
}
