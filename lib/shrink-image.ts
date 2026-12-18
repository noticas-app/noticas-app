/** Longest side, in pixels, of a photo after shrinking. */
const MAX_SIDE = 1600;

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

/**
 * True for files that re-encoding would damage: animated WebP and APNG would
 * lose every frame but the first. Any GIF counts too, so the server keeps
 * seeing (and rejecting) the file it saw before.
 */
export function mustKeepOriginal(bytes: Uint8Array): boolean {
  if (ascii(bytes, 0, 4) === "GIF8") return true;
  // Animated WebP has an extended header (VP8X) with the animation bit set.
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return ascii(bytes, 12, 4) === "VP8X" && (bytes[20] & 0x02) !== 0;
  if (ascii(bytes, 1, 3) !== "PNG") return false;
  // APNG declares itself with an acTL chunk before the first image data.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 8; at + 8 <= bytes.length; at += 12 + view.getUint32(at)) {
    const type = ascii(bytes, at + 4, 4);
    if (type === "acTL") return true;
    if (type === "IDAT") break;
  }
  return false;
}

/**
 * Re-encodes a photo as a JPEG no larger than MAX_SIDE, in the browser, before
 * uploading it. Returns the file itself when it must be kept as it is. Rejects
 * if the file cannot be read, decoded or encoded.
 */
export async function shrinkImage(file: File): Promise<Blob> {
  if (mustKeepOriginal(new Uint8Array(await file.arrayBuffer()))) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d")!;
  // JPEG has no transparency: without this, transparent areas turn black.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("toBlob"))), "image/jpeg", 0.85));
}
