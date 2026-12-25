/**
 * Why a generation was not delivered, in short fixed words, for « AI military
 * chat » (/admin, SLD-STUDIO). The note is kept beside the error object: its
 * message, its status and everything the generation does with it stay exactly
 * the same, and no message, reply or course text is ever read here.
 */
export type FailureCause =
  | "timeout" // our own limit, or the provider's
  | "network" // provider not reached, or its answer lost on the way
  | "rate_limited" // HTTP 429
  | "upstream_4xx" // call refused: key, credit, model, size
  | "upstream_5xx" // provider error
  | "empty_output" // answered without any text
  | "truncated" // cut by the output limit
  | "invalid_json" // unreadable, even repaired
  | "schema_rejected" // read, then refused by our own validation
  | "not_configured"; // no provider key on this server

export interface FailureFacts {
  /** One FailureCause, or those of the successive attempts in order: « timeout/schema_rejected ». */
  cause: string;
  /** For parts written side by side (QCM batches, Résumé parts): how many of them failed. */
  failed_parts?: number;
}

const noted = new WeakMap<object, FailureFacts>();

/** Notes why `error` happened and gives the same error back. */
export function withFailure<E>(error: E, facts: FailureFacts): E {
  if (typeof error === "object" && error !== null) noted.set(error, facts);
  return error;
}

/** What was noted about a failure, or `fallback` when nothing was. */
export function failureOf(error: unknown, fallback: FailureCause | "unclassified" = "unclassified"): FailureFacts {
  return (typeof error === "object" && error !== null && noted.get(error)) || { cause: fallback };
}

export function causeOfStatus(status: number): FailureCause | "unclassified" {
  if (status === 504 || status === 408) return "timeout";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_5xx";
  return status >= 400 ? "upstream_4xx" : "unclassified";
}

/** Runs `parse` as it is, only noting that what it throws is an unreadable reply. */
export function readingJson<T>(parse: () => T): T {
  try {
    return parse();
  } catch (error) {
    throw withFailure(error, { cause: "invalid_json" });
  }
}

/** Successive attempts, first to last; the same cause several times in a row is written once. */
export function causesInOrder(causes: string[]): string {
  return causes.filter((cause, index) => cause !== causes[index - 1]).join("/") || "unclassified";
}

/** Parts written side by side: the most frequent cause among the failed ones (the first met, if equal) and their number. */
export function failureOfParts(errors: unknown[]): FailureFacts {
  const causes = errors.map((error) => failureOf(error).cause);
  const times = (cause: string) => causes.filter((other) => other === cause).length;
  return { cause: causes.reduce((main, cause) => (times(cause) > times(main) ? cause : main), causes[0] ?? "unclassified"), failed_parts: errors.length };
}
