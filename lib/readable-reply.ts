import { cleanAssistantMarkdown } from "@/lib/assistant-markdown";
import { stripCitationMarkers } from "@/lib/chat-citations";
import { withVerifiedImages } from "@/lib/medical-image-client";

/** A reply as plain, readable Markdown, for the clipboard, read-aloud and the exported conversation: formulas as symbols, each picture as the verified file shown. */
export function readableReply(content: string): string {
  return withVerifiedImages(cleanAssistantMarkdown(stripCitationMarkers(content), { formulaBlocks: false, typography: false }));
}
