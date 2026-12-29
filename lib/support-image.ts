import { SUPPORT_IMAGE_MAX_BYTES } from "@/lib/support";

/**
 * Browser side of the picture of a support message. A light PNG, JPEG or WebP
 * goes as it is; anything heavier, or an iPhone photo this browser can read,
 * is redrawn into a JPEG small enough for a phone connection. The server makes
 * its own copy in any case (lib/support-server.ts).
 */

const LIGHT_BYTES = 1.2 * 1024 * 1024;
/** Opening more than this can freeze a small phone. */
const HEAVY_BYTES = 40 * 1024 * 1024;
const MAX_WIDTH = 1600;
/** A long scrolling capture stays readable. */
const MAX_HEIGHT = 4800;

type Drawable = ImageBitmap | HTMLImageElement;

async function open(blob: Blob): Promise<{ image: Drawable; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const image = await createImageBitmap(blob);
      return { image, width: image.width, height: image.height, close: () => image.close() };
    } catch {
      // Some browsers refuse a format here and still show it in an <img>.
    }
  }
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  return { image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
}

function draw(source: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.imageSmoothingQuality = "high";
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

/** Throws when the file is not a picture this browser can read. */
export async function preparePicture(file: Blob): Promise<Blob> {
  // Some phones give their photos no type at all: those are tried.
  if (file.type && !file.type.startsWith("image/")) throw new Error("not_a_picture");
  if (file.size > HEAVY_BYTES) throw new Error("too_large");
  const { image, width, height, close } = await open(file);
  try {
    if (file.size <= LIGHT_BYTES && /^image\/(png|jpeg|webp)$/.test(file.type)) return file;
    const scale = Math.min(1, MAX_WIDTH / width, MAX_HEIGHT / height);
    const [w, h] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
    // Down by halves first: the small text of a large screen stays legible.
    const canvas = draw(scale < 0.5 ? draw(image, Math.round(width / 2), Math.round(height / 2)) : image, w, h);
    for (const quality of [0.86, 0.7, 0.5]) {
      const copy = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (copy && (copy.size <= LIGHT_BYTES || (quality === 0.5 && copy.size <= SUPPORT_IMAGE_MAX_BYTES))) return copy;
    }
    throw new Error("too_large");
  } finally {
    close();
  }
}
