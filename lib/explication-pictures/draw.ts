import { callOpenRouterResilient } from "@/lib/ai/call-resilient";
import { CHAT_MODEL, IMAGE_MODEL, generateOpenRouterImageViaImagesApi, type ChatMessageInput } from "@/lib/ai/openrouter";
import { STUDIO_BYPASS_MOCK } from "@/lib/ai/studio-prompts";
import { parseJsonResponse } from "@/lib/course-generation-shared";
import { PICTURE_COLS, PICTURE_COUNT, PICTURE_ROWS } from "@/lib/explication-pictures/markers";
import { sheetOrder, type PictureOrder } from "@/lib/explication-pictures/plan";
import { contactSheet, cutSheet, type CutPicture } from "@/lib/explication-pictures/sheet";
import { SheetError } from "@/lib/slides/sheet";

/**
 * The twenty illustrations of an Explication — the one image call of a
 * lesson, then the scissors, then a look at each picture. `drawPictures`
 * sends one single request to Muse Image whatever happens: no retry on a
 * network error, a 4xx or a 5xx, no second model. Without its sheet, the
 * lesson stays text.
 *
 * Picture N comes from cell N and from no other: when the check says that a
 * cell shows something else than what was ordered for it, that place of the
 * lesson has no picture. None is ever moved.
 */

const IMAGE_TIMEOUT_MS = 190_000;
const IMAGE_MIN_MS = 45_000;
/** Kept after the image call: cutting, checking, storing. */
const AFTER_IMAGE_MS = 45_000;
const CHECK_TIMEOUT_MS = 28_000;
/** More "shows none of them" than this says more about the reader than about the sheet. */
const MAX_UNKNOWN = 5;
/** A sheet with less than half of its pictures right is not trusted for the others either. */
const MIN_SHOWN = PICTURE_COUNT / 2;

// ─── the check ─────────────────────────────────────────────────────────────

export interface CellReading {
  /** The order this cell shows, 0 for none. */
  subject: number;
  /** Legible signs, or an ECG-like trace: invented, so never shown. */
  writing: boolean;
}

const checkPrompt = (orders: readonly PictureOrder[]) => `The image shows the ${PICTURE_COUNT} drawings of a medical lesson, in ${PICTURE_COLS} columns × ${PICTURE_ROWS} rows. Its cells are numbered 1 to ${PICTURE_COUNT} in reading order (row 1 = cells 1 to 4, row 2 = 5 to 8, row 3 = 9 to 12, row 4 = 13 to 16, row 5 = 17 to 20).
The twenty drawings that were ordered:
${orders.map(({ n, description }) => `${n}. ${description}`).join("\n")}

For each cell, look at what is really drawn. Return ONE JSON object: {"cells":[{"cell":1,"subject":the number of the ordered drawing that this cell shows, or 0 only when it clearly shows none of the twenty,"writing":true only when letters or words are legible in the drawing, or when it shows an ECG-like signal line or a graph}, … ${PICTURE_COUNT} entries]}. A lone small number in the corner of a cell is not writing.`;

/** The twenty readings in order, or null when the answer cannot be used as a whole. */
export function parseReadings(value: Record<string, unknown>): CellReading[] | null {
  const cells = Array.isArray(value.cells) ? (value.cells as Record<string, unknown>[]) : [];
  const readings = Array.from({ length: PICTURE_COUNT }, (_, i): CellReading | null => {
    const cell = cells.find((item) => Number(item?.cell) === i + 1);
    const subject = Number(cell?.subject);
    return cell && Number.isInteger(subject) && subject >= 0 && subject <= PICTURE_COUNT ? { subject, writing: cell.writing === true } : null;
  });
  return readings.every((reading): reading is CellReading => reading !== null) ? readings : null;
}

/** The cells to show, among those that hold a drawing. Without a reading, the order asked for is trusted. */
export function trustCells(drawn: readonly boolean[], readings: readonly CellReading[] | null): boolean[] {
  if (!readings) return [...drawn];
  const unknown = readings.filter(({ subject }, i) => drawn[i] && subject === 0).length;
  return readings.map(({ subject, writing }, i) => {
    if (!drawn[i] || writing) return false;
    if (subject === 0) return unknown > MAX_UNKNOWN;
    // Read as another order: wrong when that order's own cell shows something else too (the model mixed them up), a mere likeness otherwise.
    return subject === i + 1 || readings[subject - 1].subject === subject;
  });
}

async function readCells(cells: readonly (CutPicture | null)[], orders: readonly PictureOrder[]): Promise<CellReading[] | null> {
  try {
    const content = [
      { type: "text", text: checkPrompt(orders) },
      { type: "image_url", image_url: { url: await contactSheet(cells) } },
    ] as unknown as ChatMessageInput["content"];
    const raw = await callOpenRouterResilient([{ role: "user", content }], {
      model: CHAT_MODEL,
      maxTokens: 1_400,
      temperature: 0,
      timeoutMs: CHECK_TIMEOUT_MS,
      reasoning: { enabled: false },
      responseFormat: { type: "json_object" },
      bypassMock: STUDIO_BYPASS_MOCK,
    });
    return parseReadings(parseJsonResponse(raw));
  } catch (error) {
    console.warn("[explication-images] contrôle de la planche ignoré :", error instanceof Error ? error.message : error);
    return null;
  }
}

// ─── the sheet ─────────────────────────────────────────────────────────────

/** The pictures of the lesson, `[n - 1]` for [IMG_n]; null where there is none to show. Throws when the sheet as a whole gave nothing. */
export async function drawPictures(orders: readonly PictureOrder[], deadlineAt: number): Promise<(CutPicture | null)[]> {
  const startedAt = Date.now();
  const timeoutMs = Math.min(IMAGE_TIMEOUT_MS, deadlineAt - startedAt - AFTER_IMAGE_MS);
  if (timeoutMs < IMAGE_MIN_MS) throw new Error("Plus assez de temps pour dessiner la planche.");
  // 4:5 is the shape of four columns and five rows of square cells. The model has no setting for the size: its own is logged below.
  const { imageDataUrl, costUsd } = await generateOpenRouterImageViaImagesApi(sheetOrder(orders.map(({ description }) => description)), {
    aspectRatio: `${PICTURE_COLS}:${PICTURE_ROWS}`,
    outputFormat: "png",
    timeoutMs,
    singleAttempt: true,
  });
  const imageMs = Date.now() - startedAt;
  const bytes = Buffer.from(imageDataUrl.slice(imageDataUrl.indexOf(",") + 1), "base64");
  const sheet = await cutSheet(bytes);
  const readings = await readCells(sheet.cells, orders);
  const shown = trustCells(sheet.cells.map(Boolean), readings);
  const pictures = sheet.cells.map((cell, i) => (shown[i] ? cell : null));
  const count = shown.filter(Boolean).length;
  console.log(
    `[explication-images] planche ${JSON.stringify({
      model: IMAGE_MODEL,
      raw_sheet: `${sheet.width}x${sheet.height}`,
      format: sheet.format,
      raw_kb: Math.round(bytes.length / 1024),
      webp_kb: Math.round(pictures.reduce((sum, picture) => sum + (picture?.webp.length ?? 0), 0) / 1024),
      separators: `${sheet.separators}/${PICTURE_COLS + PICTURE_ROWS - 2}`,
      cut: sheet.cells.filter(Boolean).length,
      checked: readings !== null,
      shown: count,
      image_ms: imageMs,
      total_ms: Date.now() - startedAt,
      cost_usd: costUsd ?? null,
    })}`
  );
  if (count < MIN_SHOWN) throw new SheetError(`Seulement ${count} illustrations exploitables sur ${PICTURE_COUNT}.`);
  return pictures;
}
