"use client";

import { DueReviewSkeleton } from "@/components/study/DueReviewSkeleton";
import { warmComponent } from "@/lib/warm-component";

const BLOCK = "animate-pulse rounded-3xl border border-white/[0.06] bg-white/[0.03]";

/** The deck's own two panels (header, card, rating buttons beside the live tracker), at the height they will have. */
function DeckSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className={`h-[calc(clamp(260px,46dvh,440px)+366px)] sm:h-[calc(clamp(260px,46dvh,440px)+325px)] ${BLOCK}`} />
      <div className={`h-[340px] lg:h-auto ${BLOCK}`} />
    </div>
  );
}

function CockpitSkeleton() {
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <div className={`h-[760px] ${BLOCK}`} />
      <div className={`h-[420px] lg:h-auto ${BLOCK}`} />
    </div>
  );
}

// The tabs of the study page, each in its own chunk: only the one on screen
// is needed.
export const ActiveFlashcardsDeck = warmComponent(() => import("./ActiveFlashcardsDeck").then((m) => m.ActiveFlashcardsDeck), DeckSkeleton);
export const DueReview = warmComponent(() => import("./DueReview").then((m) => m.DueReview), DueReviewSkeleton);
export const StudyDashboard = warmComponent(() => import("./StudyDashboard").then((m) => m.StudyDashboard), CockpitSkeleton);
