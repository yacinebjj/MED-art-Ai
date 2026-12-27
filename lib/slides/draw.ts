import { generateOpenRouterImageViaImagesApi, IMAGE_MODEL } from "@/lib/ai/openrouter";
import { ASSET_COUNT, SLIDE_BG } from "@/lib/slides/constants";
import { sheetPrompt } from "@/lib/slides/prompts";
import type { AssetSheet } from "@/lib/slides/schema";
import { placePictures, readSheet } from "@/lib/slides/sheet-check";
import { SheetError, sheetPreview, sliceSheet, type SlicedAsset } from "@/lib/slides/sheet";

/**
 * Studio « Slides » — the one image call of a deck, then the scissors
 * (lib/slides/sheet.ts). Whatever happens, `draw` is called once per sheet
 * (claimSheet, lib/slides/store.ts) and sends one single request: no retry
 * on a network error, a 4xx or a 5xx, no second model. A deck without its
 * sheet shows its HTML/SVG versions.
 */

/** The model's own time; slicing, checking and storing fit after it within the route's 300 s. */
const IMAGE_TIMEOUT_MS = 215_000;
/** Beyond this, a picture is visibly softer than its slide: reported. */
const UPSCALE_WARNING = 2.5;

export interface DrawnSheet {
  /** By asset_index - 1; null: the slide falls back. */
  pictures: (SlicedAsset | null)[];
  telemetry: Record<string, unknown>;
}

const round = (value: number, digits = 2) => Number(value.toFixed(digits));

/** Throws when the sheet as a whole could not be drawn or read. */
export async function draw(sheet: AssetSheet): Promise<DrawnSheet> {
  const startedAt = Date.now();
  // Muse Image takes a format and an aspect ratio, no resolution: its native 4:3 size is what it gives, recorded below.
  const { imageDataUrl, costUsd } = await generateOpenRouterImageViaImagesApi(sheetPrompt(sheet.items), {
    aspectRatio: "4:3",
    outputFormat: "png",
    timeoutMs: IMAGE_TIMEOUT_MS,
    singleAttempt: true,
  });
  const drawnMs = Date.now() - startedAt;
  const bytes = Buffer.from(imageDataUrl.slice(imageDataUrl.indexOf(",") + 1), "base64");
  const films = sheet.items.filter((item) => item.render === "imaging").map((item) => item.asset_index);
  const [sliced, readings] = await Promise.all([
    sliceSheet(bytes, films),
    sheetPreview(bytes)
      .then((preview) => readSheet(preview, sheet.items))
      .catch(() => null),
  ]);
  const places = placePictures(readings);
  const pictures = places.map((cell) => (cell === 0 ? null : sliced.cells[cell - 1]));
  const cut = sliced.cells.filter((cell): cell is SlicedAsset => cell !== null);
  const kept = pictures.filter(Boolean).length;
  const factors = cut.map((cell) => cell.upscale_factor);
  const telemetry = {
    model: IMAGE_MODEL,
    raw_sheet: `${sliced.width}x${sliced.height}`,
    format: sliced.format,
    raw_kb: Math.round(bytes.length / 1024),
    webp_kb: Math.round(cut.reduce((sum, cell) => sum + cell.webp.length, 0) / 1024),
    separators: `${sliced.separators}/5`,
    cut: `${cut.length}/${ASSET_COUNT}`,
    shown: `${kept}/${ASSET_COUNT}`,
    fallbacks: ASSET_COUNT - kept,
    checked: readings !== null,
    moved: places.filter((cell, i) => cell !== 0 && cell !== i + 1).length,
    upscale_avg: factors.length > 0 ? round(factors.reduce((sum, factor) => sum + factor, 0) / factors.length) : null,
    upscale_max: factors.length > 0 ? round(Math.max(...factors)) : null,
    image_ms: drawnMs,
    total_ms: Date.now() - startedAt,
    cost_usd: costUsd ?? null,
  };
  console.log(`[studio-slides] planche ${JSON.stringify(telemetry)}`);
  console.log(
    `[studio-slides] vignettes ${cut
      .map((c) => `${c.asset_index}:${c.trimmed_w}x${c.trimmed_h}>${c.final_w}x${c.final_h} x${c.upscale_factor}${c.sampled_bg_hex === SLIDE_BG ? "" : ` ${c.sampled_bg_hex}`}`)
      .join(" | ")}${sliced.failures.length > 0 ? ` | repli ${sliced.failures.map((f) => `${f.asset_index}:${f.reason}`).join(",")}` : ""}`
  );
  if (factors.some((factor) => factor > UPSCALE_WARNING)) console.warn(`[studio-slides] agrandissement élevé : jusqu'à x${telemetry.upscale_max} (planche native ${telemetry.raw_sheet}).`);
  if (kept === 0) throw new SheetError("Aucune illustration exploitable sur la planche.");
  return { pictures, telemetry: { ...telemetry, cells: cut.map(({ webp: _webp, ...cell }) => cell) } };
}
