import { ageOf, createOutbox, deliveryOf, type Delivery, type Outcome } from "@/lib/outbox";

/**
 * The answers a student gives to the questions (QCM, QROC): what decides when
 * each question comes back (app/api/srs/attempt). Kept on this device until
 * the server has recorded them (lib/outbox.ts): only the course, the number of
 * the question, right or wrong, and when.
 */
export interface QuizAnswer {
  courseSlug: string;
  /** « qcm-3 », « qroc-1 ». */
  qcmId: string;
  isCorrect: boolean;
}

async function record(account: string | null, { courseSlug, qcmId, isCorrect, at }: QuizAnswer & { at: number }): Promise<Delivery> {
  try {
    const res = await fetch("/api/srs/attempt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseSlug, qcmId, isCorrect, ageMs: ageOf({ at }), ...(account ? { account } : {}) }),
      keepalive: true,
    });
    return deliveryOf(res.status);
  } catch {
    return "stopped";
  }
}

export const quizAnswers = createOutbox<QuizAnswer>("quiz-answers", 1, (account, [answer]) => record(account, answer));

/**
 * Records one answer. « waiting »: it could not leave, it is kept here and
 * will leave by itself. « refused »: it will not count.
 */
export async function recordQuizAnswer(answer: QuizAnswer): Promise<Outcome> {
  const id = quizAnswers.add(answer);
  // Nowhere to keep it: it leaves now, or not at all.
  if (!id) return (await record(null, { ...answer, at: Date.now() })) === "taken" ? "taken" : "refused";
  await quizAnswers.send();
  return quizAnswers.outcome(id);
}

/** The questions whose answer has not reached the server yet: it still believes them due. */
export function questionsAnsweredHere(): Set<string> {
  return new Set(quizAnswers.waiting().map((answer) => `${answer.courseSlug}|${answer.qcmId}`));
}
