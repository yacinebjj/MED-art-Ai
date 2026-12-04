/**
 * Observation médicale — the generation stream is plain UTF-8 text (the
 * observation's Markdown, as it is written) closed by one control
 * character, so the page can tell a finished observation from a cut one:
 *
 *   …text + DONE          complete
 *   …text + ERROR + msg   the model failed mid-way (msg is shown as is)
 *   …text (no marker)     the connection dropped: treated as interrupted
 *
 * Neither character can come from the model: the route strips both from
 * every delta. Client-safe, zero imports.
 */

export const OBS_STREAM_DONE = "\u0003";
export const OBS_STREAM_ERROR = "\u0015";

/**
 * Response header present when the request used a free account's one free
 * observation (lib/subscription.ts reserveObservation): the page refreshes
 * the account's usage so the generate buttons show the new state. The unit
 * may have been given back if the generation failed before its first word.
 */
export const OBS_TRIAL_HEADER = "x-medart-observation-trial";

export type ObsStreamState = "streaming" | "done" | "error";

export interface ParsedObsStream {
  text: string;
  state: ObsStreamState;
  error?: string;
}

/** Splits what has arrived so far into the text and its end state. */
export function parseObsStream(raw: string, finished: boolean): ParsedObsStream {
  const errorAt = raw.indexOf(OBS_STREAM_ERROR);
  if (errorAt !== -1) {
    return { text: raw.slice(0, errorAt), state: "error", error: raw.slice(errorAt + 1).trim() || undefined };
  }
  if (raw.endsWith(OBS_STREAM_DONE)) return { text: raw.slice(0, -1), state: "done" };
  return { text: raw, state: finished ? "error" : "streaming" };
}
