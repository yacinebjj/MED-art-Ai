/**
 * What browsers say by themselves, in English and in their own words, when a
 * request is cut or an answer cannot be read (« Failed to fetch », « Load
 * failed », « Unexpected token < »…), turned into a sentence a student
 * understands, in the language of the interface. Any other text is returned
 * as it is.
 */

const CUT = /failed to fetch|load failed|networkerror when|network request failed|fetch failed|network error|network connection was lost|internet connection appears to be offline|loading (?:css )?chunk|dynamically imported module|importing a module script failed/i;
const STOPPED = /signal is aborted|operation was aborted|aborted a request|fetch is aborted|signal timed out|operation timed out/i;
const UNREADABLE = /unexpected (?:token|end of)|is not valid json|json\.parse|json parse error|did not match the expected pattern|cannot read propert|is not a function|is not an object|is not defined/i;

const SAID: readonly (readonly [RegExp, string, string])[] = [
  [CUT, "Connexion interrompue. Vérifie ton réseau, puis réessaie.", "Connection interrupted. Check your network, then try again."],
  [STOPPED, "La réponse a mis trop de temps à arriver. Réessaie dans un instant.", "The answer took too long to arrive. Try again in a moment."],
  [UNREADABLE, "La réponse est arrivée incomplète. Réessaie dans un instant.", "The answer arrived incomplete. Try again in a moment."],
];

function isEnglish(): boolean {
  try {
    return window.localStorage.getItem("medart-language") === "en";
  } catch {
    return false;
  }
}

/** The network, or a request given up: nothing the app did wrong. */
export const isNetworkTrouble = (text: string): boolean => CUT.test(text) || STOPPED.test(text);

export function plainBrowserMessage(text: string): string;
export function plainBrowserMessage(text: string | undefined): string | undefined;
export function plainBrowserMessage(text: string | undefined): string | undefined {
  const found = text ? SAID.find(([pattern]) => pattern.test(text)) : undefined;
  if (!found) return text;
  return isEnglish() ? found[2] : found[1];
}

/** The text of a caught error for a screen; `otherwise` when what was caught says nothing. */
export function shownError(error: unknown, otherwise: string): string {
  return error instanceof Error && error.message ? plainBrowserMessage(error.message) : otherwise;
}
