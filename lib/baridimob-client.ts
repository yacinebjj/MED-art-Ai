"use client";

import { BARIDIMOB_MAX_BYTES, BARIDIMOB_MIMES } from "@/lib/baridimob";

/**
 * Browser side of the BaridiMob receipt upload. A PNG / JPEG / WebP under
 * 4 MB travels untouched — the server checks the original bytes. Anything
 * else (a heavy photo, an iPhone HEIC the browser can read) is redrawn once
 * into a JPEG small enough for the upload; the server is told, since the
 * original metadata is then gone.
 */

const ATTEMPTS: Array<[maxSide: number, quality: number]> = [
  [2400, 0.88],
  [2400, 0.75],
  [1800, 0.72],
];

type Drawable = ImageBitmap | HTMLImageElement;

async function decode(blob: Blob): Promise<{ image: Drawable; width: number; height: number; release: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      return { image: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Some browsers refuse a format in createImageBitmap but still show it in <img>: try that.
    }
  }
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.decoding = "async";
  image.src = url;
  try {
    await image.decode();
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  return { image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) };
}

/** Halves the picture until one last step fits, so every browser averages pixels instead of skipping them. */
function drawScaled(image: Drawable, width: number, height: number, maxSide: number): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));
  let source: CanvasImageSource = image;
  let w = width;
  let h = height;
  const step = (nextW: number, nextH: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = nextW;
    canvas.height = nextH;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, nextW, nextH);
    context.drawImage(source, 0, 0, nextW, nextH);
    source = canvas;
    w = nextW;
    h = nextH;
    return canvas;
  };
  while (w > targetW * 2 || h > targetH * 2) step(Math.max(targetW, Math.round(w / 2)), Math.max(targetH, Math.round(h / 2)));
  return step(targetW, targetH);
}

export interface PreparedReceipt {
  blob: Blob;
  /** The browser made a JPEG copy (over 4 MB, or a format the server does not take). */
  recompressed: boolean;
}

/** Throws when the browser cannot read the picture (not an image, or a format it does not know). */
export async function prepareReceipt(file: Blob): Promise<PreparedReceipt> {
  const sendable = (BARIDIMOB_MIMES as readonly string[]).includes(file.type) && file.size > 0 && file.size <= BARIDIMOB_MAX_BYTES;
  if (sendable) return { blob: file, recompressed: false };
  const decoded = await decode(file);
  try {
    for (let i = 0; i < ATTEMPTS.length; i += 1) {
      const canvas = drawScaled(decoded.image, decoded.width, decoded.height, ATTEMPTS[i][0]);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", ATTEMPTS[i][1]));
      if (blob && blob.size <= BARIDIMOB_MAX_BYTES) return { blob, recompressed: true };
    }
    throw new Error("too_large");
  } finally {
    decoded.release();
  }
}
