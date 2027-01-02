import type { FlashcardRating } from "@/components/study/FlipFlashcard";
import { ageOf, createOutbox, deliveryOf } from "@/lib/outbox";

interface RatedCard {
  cardId: string;
  courseId: number;
  rating: FlashcardRating;
}

/** They leave by ten, not one request per card; the rest within a minute (providers/OutboxSync.tsx). */
const SEND_BY = 10;

/** « Difficile », « Moyen », « Facile »: what decides which cards open the next session (app/api/flashcards/ratings). */
export const cardRatings = createOutbox<RatedCard>("card-ratings", 50, async (account, cards) => {
  try {
    const res = await fetch("/api/flashcards/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account, ratings: cards.map((card) => ({ cardId: card.cardId, courseId: card.courseId, rating: card.rating, ageMs: ageOf(card) })) }),
      keepalive: true,
    });
    return deliveryOf(res.status);
  } catch {
    return "stopped";
  }
});

export function rateCard(card: RatedCard): void {
  if (cardRatings.add(card) && cardRatings.waiting().length >= SEND_BY) void cardRatings.send();
}
