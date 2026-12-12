// Safe local image intake (Çağlar spec V0): magic-byte sniffing, header dimensions checked before decoding
// (decompression-bomb guard), EXIF orientation applied by the decoder, bounded preview, metadata not kept.
export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const MAX_IMAGE_PIXELS = 16_000_000
export const IMAGE_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp'])
const HEADER_BYTES = 256 * 1024

export function sniffMime(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return IMAGE_TYPES[0]
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => byte === bytes[index])) return IMAGE_TYPES[1]
  const ascii = String.fromCharCode(...bytes.subarray(0, 12))
  if (ascii.slice(0, 4) === 'RIFF' && ascii.slice(8, 12) === 'WEBP') return IMAGE_TYPES[2]
  return null
}

/** Reads width/height from PNG IHDR, JPEG SOFn or WebP VP8/VP8L/VP8X headers; null if not found. */
export function readImageDimensions(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const mime = sniffMime(bytes)
  if (mime === 'image/png' && bytes.length >= 24) return { width: view.getUint32(16), height: view.getUint32(20) }
  if (mime === 'image/jpeg') {
    let offset = 2
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) return null
      const marker = bytes[offset + 1]
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { offset += 2; continue }
      const length = view.getUint16(offset + 2)
      if ((marker >= 0xc0 && marker <= 0xcf) && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { width: view.getUint16(offset + 7), height: view.getUint16(offset + 5) }
      }
      offset += 2 + length
    }
    return null
  }
  if (mime === 'image/webp' && bytes.length >= 30) {
    const chunk = String.fromCharCode(...bytes.subarray(12, 16))
    if (chunk === 'VP8X') return { width: 1 + (bytes[24] | bytes[25] << 8 | bytes[26] << 16), height: 1 + (bytes[27] | bytes[28] << 8 | bytes[29] << 16) }
    if (chunk === 'VP8L') {
      const bits = view.getUint32(21, true)
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
    }
    if (chunk === 'VP8 ') return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff }
  }
  return null
}

/** Validates a File/Blob without decoding it; returns {mime, width, height}. */
export async function inspectImageFile(file) {
  if (!file || file.size < 24 || file.size > MAX_FILE_BYTES) throw new RangeError('Choose an image up to 10 MB.')
  const bytes = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer())
  const mime = sniffMime(bytes)
  if (!mime || (file.type && file.type !== mime)) throw new TypeError('Choose a valid PNG, JPEG or WebP image (SVG is not accepted).')
  const size = readImageDimensions(bytes)
  if (!size || !(size.width > 0) || !(size.height > 0)) throw new TypeError('The image header is unreadable or corrupt.')
  if (size.width * size.height > MAX_IMAGE_PIXELS) throw new RangeError('Image exceeds 16 megapixels.')
  return { mime, ...size }
}

async function sha256(file) {
  if (!globalThis.crypto?.subtle) return null
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Opens a local image: returns a bounded preview canvas, the original (orientation-corrected) size, the
 * preview → original scale and the source SHA-256. Pixels and EXIF metadata are not stored anywhere.
 */
export async function openImage(file, maxSide = 1024) {
  const header = await inspectImageFile(file)
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const { width: originalWidth, height: originalHeight } = bitmap
    if (originalWidth * originalHeight > MAX_IMAGE_PIXELS) throw new RangeError('Image exceeds 16 megapixels.')
    const ratio = Math.min(1, maxSide / Math.max(originalWidth, originalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(originalWidth * ratio))
    canvas.height = Math.max(1, Math.round(originalHeight * ratio))
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return { canvas, originalWidth, originalHeight, mime: header.mime, sha256: await sha256(file),
      scaleX: originalWidth / canvas.width, scaleY: originalHeight / canvas.height }
  } finally {
    bitmap.close()
  }
}

/**
 * Crops a preview canvas. For OCR, `monochrome` applies Rec.709 luma with a contrast stretch; `threshold`
 * (0–255) binarizes; `rotate` (0, 90, 180, 270 degrees clockwise) straightens a sideways label.
 */
export function cropCanvas(canvas, rect, monochrome = false, { rotate = 0, threshold = null } = {}) {
  if (![0, 90, 180, 270].includes(rotate)) throw new RangeError('Rotate by 0, 90, 180 or 270 degrees.')
  const turned = rotate % 180 !== 0
  const crop = document.createElement('canvas')
  crop.width = turned ? rect.h : rect.w
  crop.height = turned ? rect.w : rect.h
  const context = crop.getContext('2d', { willReadFrequently: monochrome })
  context.fillStyle = '#fff'
  context.fillRect(0, 0, crop.width, crop.height)
  if (!monochrome) context.clearRect(0, 0, crop.width, crop.height)
  context.translate(crop.width / 2, crop.height / 2)
  context.rotate(rotate * Math.PI / 180)
  context.drawImage(canvas, rect.x, rect.y, rect.w, rect.h, -rect.w / 2, -rect.h / 2, rect.w, rect.h)
  context.setTransform(1, 0, 0, 1, 0, 0)
  if (monochrome) {
    const pixels = context.getImageData(0, 0, crop.width, crop.height)
    for (let i = 0; i < pixels.data.length; i += 4) {
      const luminance = 0.2126 * pixels.data[i] + 0.7152 * pixels.data[i + 1] + 0.0722 * pixels.data[i + 2]
      const stretched = (luminance - 128) * 1.35 + 128
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = threshold === null ? stretched : stretched >= threshold ? 255 : 0
    }
    context.putImageData(pixels, 0, 0)
  }
  return crop
}
