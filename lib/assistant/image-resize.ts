/**
 * Downsizes a picked/captured image client-side before it is sent to the
 * assistant: ~1568 px on the long edge (the sweet spot for vision models —
 * more pixels add cost, not accuracy) as a JPEG data URL. Keeps a phone
 * photo (often 4-12 MB) far under the API's request-size ceiling.
 */
const MAX_EDGE = 1568;
const JPEG_QUALITY = 0.85;

export async function resizeImageToDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error("Cette image n'a pas pu être lue. Essaie une photo JPEG ou PNG.");
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Ton navigateur ne peut pas préparer cette image.");
  // White background so transparent PNGs (schemas) stay legible once in JPEG.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}

/** A Copilot attachment image: long edge and quality, then the fallbacks for a very detailed photo. */
const ATTACH_EDGE = 1280;
const ATTACH_QUALITY = 0.82;
/** One image's base64 budget: five of them still fit the request body (lib/copilot-attachments.ts). */
const ATTACH_MAX_CHARS = 700_000;
/** The small copy kept in a saved conversation and shown in the composer. */
const THUMB_EDGE = 480;
const THUMB_QUALITY = 0.72;

function encodeJpeg(bitmap: ImageBitmap, edge: number, quality: number): string {
  const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Ton navigateur ne peut pas préparer cette image.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  // Frees the pixels at once (iOS keeps canvas memory until the element is collected).
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}

/**
 * A picked or captured photo → what a Copilot message sends (a ~1280 px JPEG,
 * re-encoded smaller if a very detailed photo would weigh too much: five must
 * fit one request) and a small copy for the composer and the saved
 * conversation. One decode per photo; call it for one file at a time (a
 * phone photo decodes to ~50 MB of pixels).
 */
export async function prepareCopilotImage(file: File): Promise<{ dataUrl: string; thumbUrl: string; fileName: string }> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error("Cette image n'a pas pu être lue. Essaie une photo JPEG ou PNG.");
  try {
    let dataUrl = encodeJpeg(bitmap, ATTACH_EDGE, ATTACH_QUALITY);
    if (dataUrl.length > ATTACH_MAX_CHARS) dataUrl = encodeJpeg(bitmap, ATTACH_EDGE, 0.66);
    if (dataUrl.length > ATTACH_MAX_CHARS) dataUrl = encodeJpeg(bitmap, 1024, 0.62);
    const thumbUrl = encodeJpeg(bitmap, THUMB_EDGE, THUMB_QUALITY);
    return { dataUrl, thumbUrl, fileName: file.name || "image.jpg" };
  } finally {
    bitmap.close();
  }
}
