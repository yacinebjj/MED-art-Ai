/**
 * The language a student wrote their question in, for the few words MedArt
 * itself adds around a reply (the waiting line, « Comment c'est préparé »,
 * « Réviser »…): they read in the conversation's language, not only in the
 * interface's. Arabic script counts for Arabic and Darija alike.
 */
import { dominantDirection } from "@/lib/text-direction";

export type ReplyLanguage = "fr" | "en" | "ar";

const ENGLISH = /\b(the|is|are|of|what|why|how|which|when|explain|does|do|with|and|between|give|show|me|for|to|a patient|compare|summari[sz]e|treatment|disease)\b/gi;
const FRENCH = /\b(le|la|les|un|une|des|du|de|est|sont|quoi|pourquoi|comment|quel|quelle|quand|explique|avec|et|entre|donne|montre|moi|pour|c'est|qu'est|sur|dans|fais|compare|résume|traitement|maladie)\b/gi;

export function replyLanguage(question: string | null | undefined, fallback: "fr" | "en" = "fr"): ReplyLanguage {
  const text = question ?? "";
  if (dominantDirection(text) === "rtl") return "ar";
  const english = text.match(ENGLISH)?.length ?? 0;
  const french = (text.match(FRENCH)?.length ?? 0) + (/[àâçéèêëîïôûùœ]/i.test(text) ? 1 : 0);
  if (english === french) return fallback;
  return english > french ? "en" : "fr";
}
