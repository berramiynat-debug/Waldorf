const MAX_FILE_BYTES = 12 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 30_000_000;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function sniffMime(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return TYPES[0];
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => byte === bytes[index])) return TYPES[1];
  const ascii = new TextDecoder().decode(bytes);
  if (ascii.slice(0, 4) === 'RIFF' && ascii.slice(8, 12) === 'WEBP') return TYPES[2];
  return null;
}

export async function openImage(file, maxSide = 1024) {
  if (!file || file.size < 12 || file.size > MAX_FILE_BYTES) throw new RangeError('Choose an image up to 12 MB.');
  const mime = sniffMime(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (!mime || (file.type && file.type !== mime)) throw new TypeError('Choose a valid PNG, JPEG or WebP image.');
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const { width: originalWidth, height: originalHeight } = bitmap;
    if (originalWidth * originalHeight > MAX_IMAGE_PIXELS) throw new RangeError('Image exceeds 30 megapixels.');
    const ratio = Math.min(1, maxSide / Math.max(originalWidth, originalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(originalWidth * ratio));
    canvas.height = Math.max(1, Math.round(originalHeight * ratio));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { canvas, originalWidth, originalHeight, scaleX: originalWidth / canvas.width, scaleY: originalHeight / canvas.height };
  } finally {
    bitmap.close();
  }
}

export function cropCanvas(canvas, rect, monochrome = false) {
  const crop = document.createElement('canvas');
  crop.width = rect.w;
  crop.height = rect.h;
  const context = crop.getContext('2d', { willReadFrequently: monochrome });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, rect.w, rect.h);
  if (!monochrome) context.clearRect(0, 0, rect.w, rect.h);
  context.drawImage(canvas, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
  if (monochrome) {
    const pixels = context.getImageData(0, 0, rect.w, rect.h);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const luminance = 0.2126 * pixels.data[i] + 0.7152 * pixels.data[i + 1] + 0.0722 * pixels.data[i + 2];
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = (luminance - 128) * 1.35 + 128;
    }
    context.putImageData(pixels, 0, 0);
  }
  return crop;
}
