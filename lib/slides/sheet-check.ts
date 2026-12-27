import { callOpenRouterResilient } from "@/lib/ai/call-resilient";
import { CHAT_MODEL, type ChatMessageInput } from "@/lib/ai/openrouter";
import { STUDIO_BYPASS_MOCK } from "@/lib/ai/studio-prompts";
import { parseJsonResponse } from "@/lib/course-generation-shared";
import { ASSET_COUNT } from "@/lib/slides/constants";
import { sheetCheckPrompt } from "@/lib/slides/prompts";
import type { AssetItem } from "@/lib/slides/schema";

/**
 * Studio « Slides » — a second look at the sheet before it is cut: does each
 * cell show the subject it was ordered for, without any writing nor signal? An image
 * model can swap two cells; the text of one structure must never surround
 * the picture of another. One call of the app's small vision model (far
 * under a tenth of a cent). When it does not answer, the order asked for is
 * trusted.
 */

const CHECK_TIMEOUT_MS = 40_000;
/** More "shows none of them" than this says more about the reader than about the sheet. */
const MAX_UNKNOWN = 5;

export interface CellReading {
  /** asset_index of the ordered subject this cell shows, 0 for none. */
  subject: number;
  /** Legible signs, or an ECG-like trace: invented, so never shown. */
  writing: boolean;
}

/** The twelve readings in order, or null when the answer cannot be used as a whole. */
export function parseReadings(value: Record<string, unknown>): CellReading[] | null {
  const cells = Array.isArray(value.cells) ? (value.cells as Record<string, unknown>[]) : [];
  const readings = Array.from({ length: ASSET_COUNT }, (_, i): CellReading | null => {
    const cell = cells.find((item) => Number(item?.cell) === i + 1);
    const subject = Number(cell?.subject);
    if (!cell || !Number.isInteger(subject) || subject < 0 || subject > ASSET_COUNT) return null;
    return { subject, writing: cell.writing === true };
  });
  return readings.every((reading): reading is CellReading => reading !== null) ? readings : null;
}

/**
 * Which cell gives each asset its picture (0 = none, the slide keeps its
 * HTML/SVG version). A picture only moves when its own place shows something
 * else; two cells read as the same subject keep the order asked for.
 */
export function placePictures(readings: readonly CellReading[] | null): number[] {
  const order = Array.from({ length: ASSET_COUNT }, (_, i) => i + 1);
  if (!readings) return order;
  const trusted = readings.filter((reading) => reading.subject === 0).length <= MAX_UNKNOWN;
  const subjectOf = (cell: number) => readings[cell - 1].subject;
  const usable = (cell: number) => !readings[cell - 1].writing && !(trusted && subjectOf(cell) === 0);
  return order.map((asset) => {
    if (subjectOf(asset) === asset) return usable(asset) ? asset : 0;
    const claims = order.filter((cell) => cell !== asset && subjectOf(cell) === asset);
    if (claims.length === 1) return usable(claims[0]) ? claims[0] : 0;
    // Its own cell was read as a subject that has its picture elsewhere: too close a call to throw it away.
    const shown = subjectOf(asset);
    if (shown > 0 && subjectOf(shown) !== shown && order.filter((cell) => subjectOf(cell) === shown).length === 1) return 0;
    return usable(asset) ? asset : 0;
  });
}

/** Null when the check could not be made. */
export async function readSheet(previewDataUrl: string, assets: readonly AssetItem[]): Promise<CellReading[] | null> {
  try {
    const content = [
      { type: "text", text: sheetCheckPrompt(assets) },
      { type: "image_url", image_url: { url: previewDataUrl } },
    ] as unknown as ChatMessageInput["content"];
    const raw = await callOpenRouterResilient([{ role: "user", content }], {
      model: CHAT_MODEL,
      maxTokens: 900,
      temperature: 0,
      timeoutMs: CHECK_TIMEOUT_MS,
      reasoning: { enabled: false },
      responseFormat: { type: "json_object" },
      bypassMock: STUDIO_BYPASS_MOCK,
    });
    return parseReadings(parseJsonResponse(raw));
  } catch (error) {
    console.warn("[studio-slides] contrôle de la planche ignoré :", error instanceof Error ? error.message : error);
    return null;
  }
}
