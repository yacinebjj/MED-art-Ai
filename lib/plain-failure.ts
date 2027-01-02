/**
 * What a student reads when the server could not do something: plain words,
 * and what to do next. The technical reason goes to the server's log only.
 */

const SENTENCES = {
  /** The database did not give what was asked. */
  read: "Tes données n'ont pas pu être chargées. Elles ne sont pas perdues : réessaie dans un instant.",
  save: "L'enregistrement n'a pas abouti. Réessaie dans un instant.",
  remove: "La suppression n'a pas abouti. Réessaie dans un instant.",
  /** What the page sent could not be read: cut on the way, most often. */
  request: "La demande est arrivée incomplète. Vérifie ta connexion, puis réessaie.",
  /** A file whose text could not be read. */
  file: "Ce fichier n'a pas pu être lu. Vérifie qu'il s'ouvre bien sur ton appareil, puis réessaie.",
} as const;

const AI_FALLBACK = "MedArt Neural Engine n'a pas pu terminer. Réessaie dans un instant.";

function technical(reason: unknown): string {
  if (reason && typeof reason === "object" && "message" in reason) return String((reason as { message: unknown }).message);
  return String(reason);
}

export function plainFailure(kind: keyof typeof SENTENCES, reason: unknown): string {
  console.error(`[api] ${kind}:`, technical(reason));
  return SENTENCES[kind];
}

/** Anything a program says to another: codes, names of variables, addresses, JSON, English. */
const TECHNICAL = /[{}<>`=[\]\\]|https?:|\bHTTP\b|\bJSON\b|[a-z]_[a-z]|[A-Z]{3,}_[A-Z]|\b(?:error|failed|undefined|null|unexpected|token|schema|relation|column|function|fetch|socket|timeout|timed|invalid|cannot|could not|does not|unable|not found|lots?|bucket|chunks?|embedding|schéma|champ|clé|Supabase|Gemini|script|Smart Summary|incomplet|flux|raisonnement|sections complètes)\b/i;
const FRENCH = /\b(?:le|la|les|l'\S+|de|du|des|d'\S+|un|une|ce|cet|cette|ton|ta|tes|trop|pas|est|ou|et|non|aucune?)\b/i;

/**
 * What was thrown while the AI was working (or a file was read), as a student
 * can read it: one of our own sentences goes through as written, anything
 * else becomes « réessaie ».
 */
export function studentErrorMessage(error: unknown, otherwise?: keyof typeof SENTENCES): string {
  const message = error instanceof Error ? error.message.trim() : "";
  if (message.length >= 15 && message.length <= 300 && /[.!?»)]$/.test(message) && FRENCH.test(message) && !TECHNICAL.test(message)) return message;
  console.error("[api] message:", technical(error));
  return otherwise ? SENTENCES[otherwise] : AI_FALLBACK;
}
